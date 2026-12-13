import { format } from 'date-fns';

export function formatDateTime(ms?: number): string {
  if (!ms) return '—';
  try {
    return format(new Date(ms), 'yyyy-MM-dd HH:mm');
  } catch {
    return '—';
  }
}

export function formatDate(ms?: number): string {
  if (!ms) return '';
  try {
    return format(new Date(ms), 'yyyy-MM-dd');
  } catch {
    return '';
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function dateStamp(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}${month}${day}`;
}

function randomSegment(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
}

/** 生成样衣编号：SY-20250115-A1B2 */
export function generateSampleCode(): string {
  return `SY-${dateStamp()}-${randomSegment()}`;
}

/** 生成改款方案编号：RQ-20250115-A1B2 */
export function generatePlanCode(): string {
  return `RQ-${dateStamp()}-${randomSegment()}`;
}

/** 从任意抛出值中提取可读错误信息（保留真实错误，不做兜底伪造） */
export function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object') {
    const maybe = err as { message?: unknown; errorMsg?: unknown; msg?: unknown };
    const text = maybe.message ?? maybe.errorMsg ?? maybe.msg;
    if (typeof text === 'string' && text) return text;
  }
  return '未知错误，请稍后重试';
}

/**
 * 判断是否为插件运行时不可达（传输层失败）：
 * 本地开发地址直访时 dev server 没有 __runtime__ 插件执行端点，请求返回 404 空响应体，
 * SDK 侧表现为 NetworkError / JSON 解析失败；真实网络断开也是同一类。与业务层错误区分开。
 */
export function isRuntimeUnavailableError(err: unknown): boolean {
  if (err instanceof Error) {
    if (err.name === 'NetworkError') return true;
    return /Unexpected end of JSON input|Failed to fetch|NetworkError|Network Error|Load failed/i.test(
      err.message,
    );
  }
  return false;
}

/** 下载图片：优先 fetch blob 触发浏览器下载，失败时新窗口打开 */
export async function downloadImage(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

/**
 * 将图片 URL 下载为 File 对象。
 * 适用场景：AI 插件返回的是应用运行时存储相对路径/内网地址，第三方服务（如多维表格附件上传）
 * 无法直接访问；在浏览器侧（已登录、同源自动携带 cookie）下载后再以 File 对象传给插件 SDK。
 */
export async function urlToFile(url: string, filename: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`);
  const blob = await response.blob();
  if (!blob.size || !/^image\/(png|jpe?g|webp|gif|avif|bmp)(;|$)/i.test(blob.type)) {
    throw new Error('效果图未返回有效图片内容，请重新打开图片后再保存');
  }
  const type = blob.type;
  const ext = type.split('/')[1]?.split(';')[0] || 'png';
  const name = filename.includes('.') ? filename : `${filename}.${ext}`;
  return new File([blob], name, { type });
}

/** 拆分工艺细节文本为标签数组（兼容中英文逗号、顿号、分号） */
export function splitCraftText(text: string): string[] {
  return text
    .split(/[,，、;；]/)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

/** 工艺标签数组合并为逗号分隔文本（入库存储格式） */
export function joinCraftTags(tags: string[]): string {
  return tags
    .map((tag) => tag.trim())
    .filter(Boolean)
    .join('，');
}
