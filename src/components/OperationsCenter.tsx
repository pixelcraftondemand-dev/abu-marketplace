import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleAlert,
  Info,
  Loader2,
  RefreshCw,
  Siren,
  Unlock,
} from 'lucide-react';
import { api, type OpsOverview } from '../services/api';

type Alert = OpsOverview['alerts'][number];

/** Severity always shows an icon and a word, never colour alone. */
const SEVERITY: Record<Alert['severity'], { label: string; icon: typeof Siren; className: string }> = {
  critical: { label: 'Urgent', icon: Siren, className: 'bg-[#ba1a1a] text-white' },
  high: { label: 'High', icon: AlertTriangle, className: 'bg-[#ffdad6] text-[#93000a] dark:bg-[#5c1a16] dark:text-[#ffdad6]' },
  medium: { label: 'Medium', icon: CircleAlert, className: 'bg-[#FFF4E5] text-[#8a4b00] dark:bg-[#482d00] dark:text-[#ffd8a8]' },
  low: { label: 'Low', icon: Info, className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
};

const card = 'rounded-lg border border-[#E7ECF0] bg-white p-3 sm:p-4 dark:border-[#1E2E3D] dark:bg-[#0E1720]';
const input =
  'h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-[#1E2E3D] dark:bg-[#091118] dark:text-white';

function ago(iso: string | null): string {
  if (!iso) return 'not yet';
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(minutes)) return 'not yet';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * The operations center inside the admin dashboard. It draws whatever the server sends;
 * the units, what they look for and their advice live only on the server.
 */
export const OperationsCenter: React.FC<{ onShowToast: (message: string) => void }> = ({ onShowToast }) => {
  const [data, setData] = useState<OpsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [resolving, setResolving] = useState<{ id: string; note: string } | null>(null);
  const [blockForm, setBlockForm] = useState({ ip: '', hours: 24, reason: '' });
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.opsCenter());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this. Please try again.');
    }
  }, []);

  useEffect(() => {
    void load();
    // Keeps the screen current while an admin has it open.
    const timer = window.setInterval(() => void load(), 60 * 1000);
    return () => window.clearInterval(timer);
  }, [load]);

  const act = async (key: string, action: Parameters<typeof api.opsCenter>[0], done: string) => {
    setBusy(key);
    try {
      const fresh = await api.opsCenter(action);
      if (fresh) setData(fresh);
      else await load();
      onShowToast(done);
      return true;
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'That did not work. Please try again.');
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
        {error ? (
          <>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0B3B60] px-3.5 text-xs font-bold text-white hover:bg-[#002541] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          </>
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-[#0B3B60] dark:text-[#38BDF8]" aria-label="Loading" />
        )}
      </div>
    );
  }

  const open = data.alerts.filter((alert) => alert.status === 'open');
  const closed = data.alerts.filter((alert) => alert.status === 'closed');
  const tiles = [
    { label: 'Open alerts', value: data.totals.openAlerts },
    { label: 'Need attention now', value: data.totals.urgent },
    { label: 'Addresses shut out', value: data.totals.blockedNow },
    { label: 'Refused in 24 hours', value: data.totals.refused24h },
  ];

  return (
    <div className="space-y-5">
      {/* Status line */}
      <div className={`${card} flex flex-wrap items-center gap-3`}>
        <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00875A] opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-[#00875A]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 dark:text-white">On watch around the clock</p>
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
            {data.schedule} Last full check: {ago(data.lastCheckAt)}.
          </p>
        </div>
        <button
          type="button"
          disabled={busy === 'check'}
          onClick={() => void act('check', { type: 'check' }, 'Check finished')}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#0B3B60] px-3.5 text-xs font-bold text-white hover:bg-[#002541] disabled:opacity-60 cursor-pointer dark:bg-[#00875A] dark:hover:bg-[#00704A]"
        >
          {busy === 'check' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Check now
        </button>
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className={card}>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{tile.label}</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">{tile.value}</p>
          </div>
        ))}
      </div>

      {/* The units */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {data.units.map((unit) => (
          <div key={unit.id} className={card}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white">{unit.name}</p>
              {unit.openAlerts > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[10px] font-bold text-[#8a4b00] dark:bg-[#482d00] dark:text-[#ffd8a8]">
                  <CircleAlert className="h-3 w-3" aria-hidden="true" />
                  {unit.openAlerts} open
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F1FBF5] px-2 py-0.5 text-[10px] font-bold text-[#00704A] dark:bg-[#122A1E] dark:text-[#8df7c1]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  All clear
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">{unit.watches}</p>
            <p className="mt-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              {unit.seen24h} noticed in the last 24 hours
            </p>
          </div>
        ))}
      </div>

      {/* Alerts */}
      <section aria-labelledby="ops-alerts" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="ops-alerts" className="text-sm font-extrabold text-slate-900 dark:text-white">
            Alerts {open.length > 0 && <span className="text-slate-500">({open.length})</span>}
          </h3>
          {closed.length > 0 && (
            <button
              type="button"
              onClick={() => setShowClosed((value) => !value)}
              className="text-[11px] font-bold text-[#0B3B60] underline dark:text-[#38BDF8] cursor-pointer"
            >
              {showClosed ? 'Hide resolved' : `Show resolved (${closed.length})`}
            </button>
          )}
        </div>
        {open.length === 0 && (
          <p className={`${card} text-xs text-slate-600 dark:text-slate-400`}>Nothing needs you right now.</p>
        )}
        {[...open, ...(showClosed ? closed : [])].map((alert) => {
          const severity = SEVERITY[alert.severity] || SEVERITY.low;
          const Icon = severity.icon;
          return (
            <article key={alert.id} className={`${card} ${alert.status === 'closed' ? 'opacity-70' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${severity.className}`}>
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  {severity.label}
                </span>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{alert.unitName}</span>
                <span className="ml-auto text-[10px] text-slate-500 dark:text-slate-400">{when(alert.last_at)}</span>
              </div>
              <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">{alert.title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                {alert.detail}
                {alert.hits > 1 && ` Seen ${alert.hits} times.`}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-200">What to do:</strong> {alert.advice}
              </p>
              {alert.status === 'closed' ? (
                <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  Resolved by {alert.closed_by} {when(alert.closed_at)}
                  {alert.note ? ` — ${alert.note}` : ''}
                </p>
              ) : resolving?.id === alert.id ? (
                <form
                  className="mt-2 flex flex-col gap-2 sm:flex-row"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (await act(`resolve-${alert.id}`, { type: 'resolve', id: alert.id, note: resolving.note }, 'Alert resolved')) {
                      setResolving(null);
                    }
                  }}
                >
                  <input
                    value={resolving.note}
                    onChange={(event) => setResolving({ id: alert.id, note: event.target.value })}
                    maxLength={500}
                    aria-label="What was done"
                    placeholder="What was done (optional)"
                    className={input}
                  />
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="submit"
                      disabled={busy === `resolve-${alert.id}`}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#00875A] px-3.5 text-xs font-bold text-white hover:bg-[#00704A] disabled:opacity-60 cursor-pointer"
                    >
                      {busy === `resolve-${alert.id}` && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      Mark resolved
                    </button>
                    <button
                      type="button"
                      onClick={() => setResolving(null)}
                      className="h-10 rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setResolving({ id: alert.id, note: '' })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-[#1E2E3D] dark:text-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Resolve
                  </button>
                  {alert.subject.match(/^[0-9a-f.:]+$/i) && !data.blocks.some((b) => b.ip === alert.subject) && (
                    <button
                      type="button"
                      onClick={() => setBlockForm({ ip: alert.subject, hours: 24, reason: alert.title })}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-[#1E2E3D] dark:text-slate-100 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      Shut out {alert.subject}
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Shut-out addresses */}
      <section aria-labelledby="ops-blocks" className="space-y-2">
        <h3 id="ops-blocks" className="text-sm font-extrabold text-slate-900 dark:text-white">
          Shut-out addresses
        </h3>
        <div className={`${card} space-y-3`}>
          {data.blocks.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">No address is shut out right now.</p>
          ) : (
            <ul className="divide-y divide-[#E7ECF0] dark:divide-[#1E2E3D]">
              {data.blocks.map((block) => (
                <li key={block.ip} className="flex flex-wrap items-center gap-2 py-2 first:pt-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono slashed-zero text-xs font-bold text-slate-900 dark:text-white">{block.ip}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {block.reason} · until {when(block.until)} · by {block.created_by}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === `unblock-${block.ip}`}
                    onClick={() => void act(`unblock-${block.ip}`, { type: 'unblock', ip: block.ip }, `${block.ip} let back in`)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-[#1E2E3D] dark:text-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    Let back in
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="grid grid-cols-1 gap-2 border-t border-[#E7ECF0] pt-3 sm:grid-cols-[1fr_auto_1fr_auto] dark:border-[#1E2E3D]"
            onSubmit={async (event) => {
              event.preventDefault();
              const ok = await act(
                'block',
                { type: 'block', ip: blockForm.ip.trim(), hours: blockForm.hours, reason: blockForm.reason.trim() },
                `${blockForm.ip.trim()} shut out`,
              );
              if (ok) setBlockForm({ ip: '', hours: 24, reason: '' });
            }}
          >
            <input
              value={blockForm.ip}
              onChange={(event) => setBlockForm({ ...blockForm, ip: event.target.value })}
              maxLength={45}
              aria-label="Address to shut out"
              placeholder="Address, e.g. 203.0.113.7"
              className={`${input} font-mono slashed-zero`}
            />
            <select
              value={blockForm.hours}
              onChange={(event) => setBlockForm({ ...blockForm, hours: Number(event.target.value) })}
              aria-label="For how long"
              className={input}
            >
              <option value={1}>1 hour</option>
              <option value={24}>1 day</option>
              <option value={168}>1 week</option>
            </select>
            <input
              value={blockForm.reason}
              onChange={(event) => setBlockForm({ ...blockForm, reason: event.target.value })}
              maxLength={200}
              aria-label="Reason"
              placeholder="Reason"
              className={input}
            />
            <button
              type="submit"
              disabled={busy === 'block' || !blockForm.ip.trim()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#ba1a1a] px-3.5 text-xs font-bold text-white hover:bg-[#93000a] disabled:opacity-50 cursor-pointer"
            >
              {busy === 'block' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
              Shut out
            </button>
          </form>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Activity */}
        <section aria-labelledby="ops-activity" className={card}>
          <h3 id="ops-activity" className="text-sm font-extrabold text-slate-900 dark:text-white">
            Last 24 hours
          </h3>
          {data.activity.length === 0 ? (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Quiet. Nothing unusual.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {data.activity.map((row) => (
                <li key={row.label} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">{row.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* What admins did */}
        <section aria-labelledby="ops-log" className={card}>
          <h3 id="ops-log" className="text-sm font-extrabold text-slate-900 dark:text-white">
            Admin actions
          </h3>
          {data.actions.length === 0 ? (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">No actions yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.actions.map((row, index) => (
                <li key={`${row.created_at}-${index}`} className="text-[11px] leading-relaxed">
                  <span className="font-bold text-slate-900 dark:text-white">{row.action}</span>
                  {row.target && <span className="font-mono slashed-zero text-slate-700 dark:text-slate-300"> {row.target}</span>}
                  {row.detail && <span className="text-slate-600 dark:text-slate-400"> · {row.detail}</span>}
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    {row.admin} · {when(row.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
