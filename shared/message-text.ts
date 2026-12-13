/**
 * 消息正文清洗（入库前统一执行）。
 *
 * 采集插件对媒体消息有时会把媒体本身的 base64 / data URL 当成 body 上报，再被截成数千字符入库，
 * 于是聊天记录、AI 分析和多维表格同步里出现一长串无法阅读的编码。插件已交付使用中、不做改动，
 * 因此在这里按消息类型把编码内容换回占位符。
 */

const MEDIA_PLACEHOLDERS: Record<string, string> = {
  image: '[图片]',
  video: '[视频]',
  document: '[文件]',
  ptt: '[语音]',
  audio: '[音频]',
  sticker: '[贴纸]',
  gif: '[动图]',
  location: '[位置]',
  vcard: '[名片]',
};

const MEDIA_TYPES: Set<string> = new Set(Object.keys(MEDIA_PLACEHOLDERS));
const MEDIA_CAPTION_LIMIT = 200;
const ZERO_WIDTH = new RegExp(String.fromCharCode(0x200b), 'g');
const BASE64_BODY = /^[A-Za-z0-9+/=]+$/;
const DATA_URL = /^data:([a-z0-9.+-]+)\/([a-z0-9.+-]+)[;,]/i;

function placeholderForDataUrl(value: string): string {
  const match = DATA_URL.exec(value);
  if (!match) return '';
  const family = match[1].toLowerCase();
  if (family === 'image') return MEDIA_PLACEHOLDERS.image;
  if (family === 'video') return MEDIA_PLACEHOLDERS.video;
  if (family === 'audio') return MEDIA_PLACEHOLDERS.audio;
  if (family === 'application') return MEDIA_PLACEHOLDERS.document;
  return '';
}

/**
 * 判断一段正文是否是被误当成文本上报的二进制内容。
 * 只认确定性特征：data URL、blob 地址，或足够长且带有 base64 特征的紧邻字符流。
 * 普通英文段落即使很长也不会命中（去掉空格后没有 +/=，数字占比也极低）。
 */
export function looksEncodedContent(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  if (/^blob:/i.test(text)) return true;
  if (DATA_URL.test(text)) return true;
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 512 || !BASE64_BODY.test(compact)) return false;
  if (/[+/=]/.test(compact)) return true;
  const digits = compact.replace(/[^0-9]/g, '').length;
  return digits / compact.length >= 0.15;
}

/** 媒体消息只保留短图注，长正文按代码处理 */
function clipMediaCaption(value: string): string {
  return value.length > MEDIA_CAPTION_LIMIT ? value.slice(0, MEDIA_CAPTION_LIMIT) : value;
}

/**
 * 返回可以入库的消息正文。
 * - 编码内容（base64 / data URL / blob）替换为按类型区分的占位符；
 * - 媒体消息保留真实图注，但不超过 200 字；
 * - 普通文本原样返回（仅做换行与零宽字符归一）。
 */
export function sanitizeMessageBody(value: string, messageType?: string): string {
  const type = (messageType || 'chat').trim().toLowerCase().slice(0, 32) || 'chat';
  const text = String(value || '').replace(/\r\n/g, '\n').replace(ZERO_WIDTH, '').trim();
  const typePlaceholder = MEDIA_PLACEHOLDERS[type] || '';
  if (!text) return typePlaceholder;
  if (looksEncodedContent(text)) {
    return placeholderForDataUrl(text) || typePlaceholder || '[非文本内容]';
  }
  if (MEDIA_TYPES.has(type)) return clipMediaCaption(text);
  return text;
}
