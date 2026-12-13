export { copyToClipboard } from './utils/copyToClipboard';

export const logger = {
  info: (...args: unknown[]) => console.info('[workbench]', ...args),
  warn: (...args: unknown[]) => console.warn('[workbench]', ...args),
  error: (...args: unknown[]) => console.error('[workbench]', ...args),
  debug: (...args: unknown[]) => console.debug('[workbench]', ...args),
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(blob);
  });
}

async function serializePayload(value: unknown): Promise<unknown> {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    const name = value instanceof File ? value.name : `upload_${Date.now()}.png`;
    return {
      __localFile: true,
      name,
      type: value.type || 'application/octet-stream',
      size: value.size,
      dataUrl: await blobToDataUrl(value),
    };
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => serializePayload(item)));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = await serializePayload(v);
    }
    return out;
  }
  return value;
}

async function* readSseStream(response: Response): AsyncGenerator<Record<string, unknown>> {
  if (!response.body) throw new Error('响应流为空');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      const parsed = JSON.parse(payload) as Record<string, unknown>;
      if (typeof parsed.error === 'string') {
        throw new Error(parsed.error);
      }
      yield parsed;
    }
  }
}

export const capabilityClient = {
  load(capabilityId: string) {
    const callFn = async <T = any>(
      actionOrInput: string | Record<string, unknown> = {},
      maybeInput?: Record<string, unknown>,
    ): Promise<T> => {
      const bodyObj: Record<string, unknown> =
        typeof actionOrInput === 'string'
          ? { __action: actionOrInput, ...(maybeInput || {}) }
          : { ...(actionOrInput || {}) };
      const serialized = await serializePayload(bodyObj);

      const res = await fetch(`/api/local-capabilities/${encodeURIComponent(capabilityId)}/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serialized),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
        throw new Error(err.message || err.error || `能力调用失败 (HTTP ${res.status})`);
      }
      if (ct.includes('text/event-stream')) {
        return readSseStream(res) as unknown as T;
      }
      return (await res.json()) as T;
    };

    return {
      call: callFn,
      callStream: callFn,
    };
  },
};
