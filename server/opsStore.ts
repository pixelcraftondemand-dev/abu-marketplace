import { supabaseAdmin } from './supabase.js';
import type { OpsAlert, OpsBlock, OpsAction, OpsStore, SignalKind } from './ops.js';

const SEVERITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;

function fail(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`[ops] ${what}: ${error.message}`);
}

/** The operations watch's records in Supabase (tables from the operations_watch migration). */
export function supabaseOpsStore(): OpsStore {
  return {
    async addSignal(kind, ip, path) {
      const { error } = await supabaseAdmin.from('ops_signals').insert({ kind, ip, path });
      fail('could not record a signal', error);
    },
    async countSignals(kind, ip, sinceIso) {
      const { count, error } = await supabaseAdmin
        .from('ops_signals')
        .select('id', { count: 'exact', head: true })
        .eq('kind', kind)
        .eq('ip', ip)
        .gte('created_at', sinceIso);
      fail('could not count signals', error);
      return count || 0;
    },
    async signalKindsSince(sinceIso) {
      const { data, error } = await supabaseAdmin
        .from('ops_signals')
        .select('kind')
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .limit(5000);
      fail('could not read activity', error);
      return ((data || []) as Array<{ kind: SignalKind }>).map((row) => row.kind);
    },
    async raiseAlert(input, nowIso) {
      const findOpen = async () => {
        const { data, error } = await supabaseAdmin
          .from('ops_alerts')
          .select('*')
          .eq('rule', input.rule)
          .eq('subject', input.subject)
          .eq('status', 'open')
          .maybeSingle();
        fail('could not read alerts', error);
        return data as OpsAlert | null;
      };
      const bump = async (open: OpsAlert) => {
        const severity =
          SEVERITY_RANK[input.severity] > SEVERITY_RANK[open.severity] ? input.severity : open.severity;
        const { data, error } = await supabaseAdmin
          .from('ops_alerts')
          .update({ hits: open.hits + 1, last_at: nowIso, detail: input.detail, severity })
          .eq('id', open.id)
          .select('*')
          .single();
        fail('could not update an alert', error);
        return { alert: data as OpsAlert, isNew: false };
      };

      const open = await findOpen();
      if (open) return bump(open);
      const { data, error } = await supabaseAdmin
        .from('ops_alerts')
        .insert({ ...input, first_at: nowIso, last_at: nowIso })
        .select('*')
        .single();
      if (error) {
        // Another request opened the same alert a moment ago.
        const raced = await findOpen();
        if (raced) return bump(raced);
        fail('could not open an alert', error);
      }
      return { alert: data as OpsAlert, isNew: true };
    },
    async listAlerts() {
      const [open, closed] = await Promise.all([
        supabaseAdmin.from('ops_alerts').select('*').eq('status', 'open').order('last_at', { ascending: false }).limit(200),
        supabaseAdmin.from('ops_alerts').select('*').eq('status', 'closed').order('closed_at', { ascending: false }).limit(15),
      ]);
      fail('could not read alerts', open.error || closed.error);
      return [...((open.data || []) as OpsAlert[]), ...((closed.data || []) as OpsAlert[])];
    },
    async closeAlert(id, by, note, nowIso) {
      const { data, error } = await supabaseAdmin
        .from('ops_alerts')
        .update({ status: 'closed', closed_by: by, note: note || null, closed_at: nowIso })
        .eq('id', id)
        .eq('status', 'open')
        .select('*')
        .maybeSingle();
      fail('could not resolve an alert', error);
      return (data as OpsAlert | null) || null;
    },
    async activeBlocks(nowIso) {
      const { data, error } = await supabaseAdmin
        .from('ops_blocks')
        .select('*')
        .gt('until', nowIso)
        .order('created_at', { ascending: false });
      fail('could not read shut-out addresses', error);
      return (data || []) as OpsBlock[];
    },
    async block(ip, untilIso, reason, by, nowIso) {
      const { error } = await supabaseAdmin
        .from('ops_blocks')
        .upsert({ ip, until: untilIso, reason, created_by: by, created_at: nowIso }, { onConflict: 'ip' });
      fail('could not shut out an address', error);
    },
    async unblock(ip, nowIso) {
      const { data, error } = await supabaseAdmin
        .from('ops_blocks')
        .update({ until: nowIso })
        .eq('ip', ip)
        .gt('until', nowIso)
        .select('ip');
      fail('could not let an address back in', error);
      return Boolean(data?.length);
    },
    async logAction(admin, action, target, detail) {
      const { error } = await supabaseAdmin.from('ops_actions').insert({ admin, action, target, detail });
      fail('could not log an admin action', error);
    },
    async listActions(limit) {
      const { data, error } = await supabaseAdmin
        .from('ops_actions')
        .select('admin, action, target, detail, created_at')
        .order('created_at', { ascending: false })
        .limit(limit);
      fail('could not read the action log', error);
      return (data || []) as OpsAction[];
    },
    async getState(key) {
      const { data, error } = await supabaseAdmin.from('ops_state').select('value').eq('key', key).maybeSingle();
      fail('could not read state', error);
      return (data as { value: string } | null)?.value ?? null;
    },
    async setState(key, value) {
      const { error } = await supabaseAdmin.from('ops_state').upsert({ key, value }, { onConflict: 'key' });
      fail('could not save state', error);
    },
    async stuckPayments(beforeIso) {
      const { count, error } = await supabaseAdmin
        .from('order_payments')
        .select('checkout_id', { count: 'exact', head: true })
        .eq('status', 'processing')
        .lt('updated_at', beforeIso);
      fail('could not check payments', error);
      return count || 0;
    },
    async failedPayments(sinceIso) {
      const { count, error } = await supabaseAdmin
        .from('order_payments')
        .select('checkout_id', { count: 'exact', head: true })
        .eq('status', 'failed')
        .gte('updated_at', sinceIso);
      fail('could not check payments', error);
      return count || 0;
    },
    async forget(beforeIso) {
      const signals = await supabaseAdmin.from('ops_signals').delete().lt('created_at', beforeIso);
      fail('could not clear old signals', signals.error);
      const blocks = await supabaseAdmin.from('ops_blocks').delete().lt('until', beforeIso);
      fail('could not clear old blocks', blocks.error);
    },
  };
}
