import { vi } from "vitest";

export interface SupabaseCall {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  payload?: unknown;
  selectCols?: string;
  selectOptions?: Record<string, unknown>;
  filters: Array<{ method: string; args: unknown[] }>;
}

export interface SupabaseResult<T = unknown> {
  data: T;
  error: unknown;
  count?: number | null;
}

type TableHandler = (
  call: SupabaseCall,
) => SupabaseResult | Promise<SupabaseResult>;

export function createSupabaseMock() {
  const queues = new Map<string, Array<SupabaseResult | TableHandler>>();
  const defaults = new Map<string, TableHandler>();
  const calls: SupabaseCall[] = [];

  function queueResult(table: string, ...results: Array<SupabaseResult | TableHandler>) {
    const existing = queues.get(table) ?? [];
    existing.push(...results);
    queues.set(table, existing);
  }

  function setTableHandler(table: string, handler: TableHandler) {
    defaults.set(table, handler);
  }

  function reset() {
    queues.clear();
    defaults.clear();
    calls.length = 0;
  }

  function resolveCall(call: SupabaseCall): Promise<SupabaseResult> {
    calls.push(call);
    const q = queues.get(call.table);
    if (q && q.length > 0) {
      const next = q.shift()!;
      const res = typeof next === "function" ? next(call) : next;
      return Promise.resolve(res);
    }
    const def = defaults.get(call.table);
    if (def) {
      return Promise.resolve(def(call));
    }
    return Promise.resolve({ data: null, error: null, count: 0 });
  }

  function createBuilder(table: string) {
    const call: SupabaseCall = {
      table,
      op: "select",
      filters: [],
    };

    const builder: Record<string, unknown> = {
      select(cols?: string, options?: Record<string, unknown>) {
        call.selectCols = cols;
        call.selectOptions = options;
        return builder;
      },
      insert(payload: unknown) {
        call.op = "insert";
        call.payload = payload;
        return builder;
      },
      update(payload: unknown) {
        call.op = "update";
        call.payload = payload;
        return builder;
      },
      upsert(payload: unknown, options?: Record<string, unknown>) {
        call.op = "upsert";
        call.payload = payload;
        call.filters.push({ method: "upsertOptions", args: [options] });
        return builder;
      },
      delete() {
        call.op = "delete";
        return builder;
      },
      single() {
        return resolveCall(call);
      },
      maybeSingle() {
        return resolveCall(call);
      },
      then(
        onFulfilled?: (value: SupabaseResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) {
        return resolveCall(call).then(onFulfilled, onRejected);
      },
    };

    const filterMethods = [
      "eq",
      "neq",
      "gt",
      "gte",
      "lt",
      "lte",
      "is",
      "not",
      "in",
      "contains",
      "overlaps",
      "or",
      "order",
      "limit",
      "range",
    ];

    for (const method of filterMethods) {
      builder[method] = (...args: unknown[]) => {
        call.filters.push({ method, args });
        return builder;
      };
    }

    return builder;
  }

  const supabaseAdmin = {
    from: vi.fn((table: string) => createBuilder(table)),
  };

  const pgQuery = vi.fn();
  const withPgTransaction = vi.fn(
    async <T>(fn: (client: { query: typeof pgQuery }) => Promise<T>) => {
      return fn({ query: pgQuery });
    },
  );

  return {
    supabaseAdmin,
    pgQuery,
    withPgTransaction,
    queueResult,
    setTableHandler,
    calls,
    reset,
  };
}
