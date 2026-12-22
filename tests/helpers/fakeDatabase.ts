/**
 * An in-memory stand-in for the shop's Supabase tables, for tests that run the real server code.
 * It answers the query-builder calls the server makes. The steps that run inside the database
 * (supabase/migrations) are given to `steps`, by name, as plain functions.
 */
export type Row = Record<string, any>;
type Step = (args: Row) => unknown;

interface Options {
  /** The columns that make a row unique, for `upsert` and for refusing a duplicate `insert`. */
  unique?: Record<string, string[]>;
  /** The columns a table refuses to set to null. */
  required?: Record<string, string[]>;
  steps?: Record<string, Step>;
}

/** What a step throws to refuse, as `raise exception` does in the database. */
export class StepRefused extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
/** A column, or one of the joined order's: `orders.escrow_status`. */
const read = (row: Row, column: string) => column.split('.').reduce<any>((at, key) => at?.[key], row);
const compare = (a: any, b: any) => (same(a, b) ? 0 : (a ?? '') < (b ?? '') ? -1 : 1);

export function fakeDatabase(tables: Record<string, Row[]>, { unique = {}, required = {}, steps = {} }: Options = {}) {
  const calls: Array<{ step: string; args: Row }> = [];
  let ids = 0;
  /** Tables (or steps) that answer with an error, as a database that is down would. */
  const broken = new Set<string>();

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];
    let kind: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    let values: Row[] = [];
    let first = 0;
    let last = Infinity;
    let headOnly = false;
    let parent = '';

    const run = (): { data: any; error: { message: string; code?: string } | null; count: number | null } => {
      if (broken.has(table)) return { data: null, error: { message: `${table} is not answering` }, count: null };
      const rows = (tables[table] ??= []);
      const empty = required[table]?.find((column) => values.some((value) => value[column] === null));
      if (empty) return { data: null, error: { message: `null value in column "${empty}" violates not-null constraint`, code: '23502' }, count: null };
      const keys = unique[table];
      const twin = (value: Row) => keys && rows.find((row) => keys.every((key) => same(row[key], value[key])));
      let hit: Row[];
      if (kind === 'insert' || kind === 'upsert') {
        if (kind === 'insert' && values.some(twin)) {
          return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' }, count: null };
        }
        hit = values.map((value) => {
          const old = kind === 'upsert' ? twin(value) : undefined;
          if (old) return Object.assign(old, value);
          const row = { id: `${table}-${(ids += 1)}`, created_at: new Date().toISOString(), ...value };
          rows.push(row);
          return row;
        });
      } else {
        const joined = parent
          ? rows.map((row) => ({ ...row, [parent]: tables[parent].find((other) => other.id === row.order_id) })).filter((row) => row[parent])
          : rows;
        hit = joined.filter((row) => filters.every((keep) => keep(row)));
        if (kind === 'update') for (const row of hit) Object.assign(row, values[0]);
        if (kind === 'delete') tables[table] = rows.filter((row) => !hit.includes(row));
      }
      const count = hit.length;
      for (const { column, ascending } of [...orders].reverse()) {
        hit = [...hit].sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
      }
      return { data: headOnly ? null : hit.slice(first, last).map((row) => ({ ...row })), error: null, count };
    };

    const one = async (required: boolean) => {
      const { data, error } = run();
      if (error) return { data: null, error };
      if (!data.length && required) return { data: null, error: { message: 'no rows', code: 'PGRST116' } };
      return { data: data[0] ?? null, error: null };
    };
    const where = (test: (row: Row) => boolean) => (filters.push(test), builder);
    const write = (next: typeof kind, given: Row | Row[] = {}) => {
      kind = next;
      values = Array.isArray(given) ? given : [given];
      return builder;
    };
    const builder: any = {
      /** `orders!inner(…)` adds the order of each line, the one join the server asks for. */
      select: (columns = '', options?: { head?: boolean }) => {
        headOnly = Boolean(options?.head);
        parent = /(\w+)!inner\(/.exec(columns)?.[1] ?? '';
        return builder;
      },
      insert: (given: Row | Row[]) => write('insert', given),
      upsert: (given: Row | Row[]) => write('upsert', given),
      update: (given: Row) => write('update', given),
      delete: () => write('delete'),
      eq: (column: string, value: unknown) => where((row) => read(row, column) === value),
      neq: (column: string, value: unknown) => where((row) => !same(row[column], value)),
      is: (column: string, value: unknown) => where((row) => same(row[column], value)),
      in: (column: string, list: unknown[]) => where((row) => list.includes(row[column])),
      lt: (column: string, value: any) => where((row) => row[column] != null && row[column] < value),
      lte: (column: string, value: any) => where((row) => row[column] != null && row[column] <= value),
      gt: (column: string, value: any) => where((row) => row[column] != null && row[column] > value),
      gte: (column: string, value: any) => where((row) => row[column] != null && row[column] >= value),
      /** Only the `column.eq.value,…` form the server uses. */
      or: (text: string) => {
        const parts = text.split(',').map((part) => part.split('.'));
        return where((row) => parts.some(([column, , ...value]) => String(row[column]) === value.join('.')));
      },
      order: (column: string, options?: { ascending?: boolean }) =>
        (orders.push({ column, ascending: options?.ascending !== false }), builder),
      limit: (count: number) => ((last = first + count), builder),
      range: (start: number, end: number) => ((first = start), (last = end + 1), builder),
      single: () => one(true),
      maybeSingle: () => one(false),
      then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
    };
    return builder;
  }

  async function rpc(step: string, args: Row = {}) {
    calls.push({ step, args });
    if (broken.has(step)) return { data: null, error: { message: `${step} is not answering` } };
    const work = steps[step];
    if (!work) throw new Error(`the test gives no step called ${step}`);
    try {
      return { data: work(args) ?? null, error: null };
    } catch (error) {
      if (error instanceof StepRefused) return { data: null, error: { message: error.message, code: error.code } };
      throw error;
    }
  }

  return { client: { from, rpc }, tables, calls, broken };
}

/** What to give `mock.module` for server/supabase.ts. */
export const supabaseExports = (client: unknown) => ({ isSupabaseConfigured: () => true, supabaseAdmin: client });
