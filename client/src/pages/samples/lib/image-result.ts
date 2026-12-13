/** The official unary action returns { images: string[] } without a data envelope. */
export function getGeneratedImageUrl(result: unknown, origin: string, context: string): string {
  const object = result && typeof result === 'object' ? result as Record<string, unknown> : null;
  const images: unknown[] = Array.isArray(object?.images) ? object.images : Array.isArray(result) ? result : [];
  for (const image of images) {
    const embedded = image && typeof image === 'object' ? image as Record<string, unknown> : null;
    const value = typeof image === 'string' ? image : embedded?.url ?? embedded?.imageUrl ?? embedded?.tmpUrl ?? embedded?.src;
    if (typeof value !== 'string') continue;
    const candidate = value.trim();
    if (/^data:image\//i.test(candidate)) return candidate;
    if (/^https?:\/\//i.test(candidate)) {
      try { return new URL(candidate).href; } catch { continue; }
    }
    if (candidate.startsWith('/spark/') || candidate.startsWith('/app/') || candidate.startsWith('/api/local-files/')) {
      return new URL(candidate, origin).href;
    }
    if (candidate.startsWith('//')) {
      try { return new URL(`https:${candidate}`).href; } catch { continue; }
    }
  }
  const detail = object?.errorMsg ?? object?.message ?? object?.msg;
  const message = typeof detail === 'string' ? detail.replace(/https?:\/\/\S+/g, '[图片地址]').slice(0, 200) : '';
  throw new Error(message ? `${context}失败：${message}` : `${context}已返回，但没有可用的图片地址（${images.length} 条结果）。请重试或联系管理员检查能力返回。`);
}
