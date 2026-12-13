export type SaveKind = 'sample' | 'redesign';
export interface SaveReceipt {
  kind: SaveKind;
  code: string;
  path: string;
  status: 'saving' | 'saved' | 'unknown' | 'failed';
  recordId?: string;
}

const STORAGE_KEY = 'huili-customer.samples.save-receipt.v1';
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<string>>();
let receipt: SaveReceipt | null | undefined;

export function getSaveReceipt(): SaveReceipt | null {
  if (receipt !== undefined) return receipt;
  receipt = null;
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
    if (stored && typeof stored === 'object') {
      const value = stored as Partial<SaveReceipt>;
      if ((value.kind === 'sample' || value.kind === 'redesign') && typeof value.code === 'string' &&
          typeof value.path === 'string' && ['saving', 'saved', 'unknown', 'failed'].includes(value.status || '') &&
          (value.status !== 'saved' || typeof value.recordId === 'string')) {
        receipt = { ...value, status: value.status === 'saving' ? 'unknown' : value.status } as SaveReceipt;
      }
    }
  } catch { /* Private browsing/storage denial must not prevent saving. */ }
  return receipt;
}

export function subscribeSaveReceipt(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish(value: SaveReceipt) {
  receipt = value;
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* Keep the in-memory receipt. */ }
  for (const listener of listeners) listener();
}

export class SaveResultUnknownError extends Error {
  constructor(code: string) {
    super(`编号 ${code} 的保存结果暂未确认。请先核对保存结果，避免重复新增。`);
    this.name = 'SaveResultUnknownError';
  }
}

interface SaveOptions<T> {
  lookup: () => Promise<string | undefined>;
  prepare: () => Promise<T>;
  write: (prepared: T) => Promise<string>;
}

/** Never repeat a submitted write after a lost response; retries only reconcile its business code. */
export function runTrackedSave<T>(kind: SaveKind, code: string, options: SaveOptions<T>): Promise<string> {
  const key = `${kind}:${code}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const task = performSave(kind, code, options).finally(() => { inFlight.delete(key); });
  inFlight.set(key, task);
  return task;
}

async function performSave<T>(kind: SaveKind, code: string, { lookup, prepare, write }: SaveOptions<T>): Promise<string> {
  const previous = getSaveReceipt();
  const same = previous?.kind === kind && previous.code === code;
  if (previous && !same && (previous.status === 'unknown' || previous.status === 'saving')) {
    // A remounted form must not replace the unresolved receipt with a fresh business code.
    throw new SaveResultUnknownError(previous.code);
  }
  if (same && previous.status === 'saved' && previous.recordId) return previous.recordId;
  const base = { kind, code, path: window.location.pathname };
  const uncertain = same && (previous.status === 'unknown' || previous.status === 'saving');
  let submitted = false;
  publish({ ...base, status: 'saving' });
  try {
    const existing = await lookup();
    if (existing) {
      publish({ ...base, status: 'saved', recordId: existing });
      return existing;
    }
    if (uncertain) throw new SaveResultUnknownError(code);
    const prepared = await prepare();
    submitted = true;
    const recordId = await write(prepared);
    if (!recordId) throw new SaveResultUnknownError(code);
    publish({ ...base, status: 'saved', recordId });
    return recordId;
  } catch (error) {
    if (submitted) {
      try {
        const existing = await lookup();
        if (existing) {
          publish({ ...base, status: 'saved', recordId: existing });
          return existing;
        }
      } catch { /* A failed read is not evidence that the write failed. */ }
    }
    const unknown = submitted || uncertain;
    publish({ ...base, status: unknown ? 'unknown' : 'failed' });
    if (unknown) throw new SaveResultUnknownError(code);
    throw error;
  }
}

export async function reconcileSave(lookup: (kind: SaveKind, code: string) => Promise<string | undefined>): Promise<SaveReceipt | null> {
  const current = getSaveReceipt();
  if (!current || current.status === 'saved') return current;
  const pending = inFlight.get(`${current.kind}:${current.code}`);
  if (pending) {
    try { await pending; } catch { /* Show the receipt, including unknown results. */ }
    return getSaveReceipt();
  }
  const recordId = await lookup(current.kind, current.code);
  publish({ ...current, status: recordId ? 'saved' : 'unknown', recordId });
  return getSaveReceipt();
}

/** Only the user may release an unresolved write after checking the real table. */
export function allowSaveRetry(code: string): void {
  const current = getSaveReceipt();
  if (current?.code === code && current.status === 'unknown' && !inFlight.has(`${current.kind}:${code}`)) {
    publish({ ...current, status: 'failed' });
  }
}
