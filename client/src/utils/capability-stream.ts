import { logger } from '@lark-apaas/client-toolkit/logger';

function streamOf(value: unknown): AsyncIterable<unknown> {
  if (typeof value === 'object' && value !== null && Symbol.asyncIterator in value
    && typeof value[Symbol.asyncIterator] === 'function') return value as AsyncIterable<unknown>;
  if (typeof value === 'object' && value !== null && 'output' in value) return streamOf(value.output);
  throw new Error('AI 返回格式异常，请重试');
}

function bounded<T>(promise: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('已收到更新，停止旧版本处理'));
  return new Promise<T>((resolve, reject) => {
    const aborted = (): void => { cleanup(); reject(new Error('已收到更新，停止旧版本处理')); };
    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      cleanup(); reject(new Error('AI 响应超时，可重试本步骤，新消息仍可继续同步'));
    }, ms);
    const cleanup = (): void => { clearTimeout(timer); signal.removeEventListener('abort', aborted); };
    signal.addEventListener('abort', aborted, { once: true });
    promise.then((value: T) => { cleanup(); resolve(value); }, (error: unknown) => { cleanup(); reject(error); });
  });
}

export async function collectCapabilityText(
  value: unknown, field: 'summary' | 'content', signal: AbortSignal,
  onText: (text: string) => void, maxMs: number, maxChars: number, idleMs = 55000,
): Promise<string> {
  const started: number = Date.now();
  const resolved: unknown = await bounded(Promise.resolve(value), Math.min(maxMs, idleMs), signal);
  const iterator: AsyncIterator<unknown> = streamOf(resolved)[Symbol.asyncIterator]();
  let text = '';
  let finished = false;
  try {
    while (true) {
      const remaining: number = maxMs - (Date.now() - started);
      if (remaining <= 0) throw new Error('AI 生成超时，请重试');
      const step: IteratorResult<unknown> = await bounded(iterator.next(), Math.min(remaining, idleMs), signal);
      if (step.done) { finished = true; break; }
      const chunk: unknown = step.value;
      if (typeof chunk !== 'object' || chunk === null) continue;
      const actualField = field in chunk ? field : field === 'summary' && 'content' in chunk ? 'content' : field;
      if (!(actualField in chunk)) continue;
      const content: unknown = chunk[actualField];
      if (typeof content !== 'string') throw new Error('AI 文本返回格式异常');
      text += content;
      if (text.length > maxChars) throw new Error('AI 结果过长，请重试简洁回复');
      onText(text);
    }
    if (!text.trim()) throw new Error('AI 没有返回文本，请重试');
    return text;
  } finally {
    if (!finished && iterator.return) {
      void Promise.resolve(iterator.return()).catch((error: unknown) => logger.warn('AI 流关闭失败', error));
    }
  }
}
