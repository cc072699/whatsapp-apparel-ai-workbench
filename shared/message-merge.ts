import type { ChatMessage, MessageChange } from './api.interface';
import { sanitizeMessageBody } from './message-text';

export function normalizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\u200b/g, '').trim();
}
export function normalizeIdentity(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}
export function conversationIdentity(name: string, account = '默认账号', code = ''): string {
  return `${normalizeIdentity(account)}|${code.trim() ? 'code' : 'name'}:${normalizeIdentity(code || name)}`;
}
export interface MergeResult { messages: ChatMessage[]; changes: MessageChange[] }

/**
 * The newest snapshot from the live chat is ordered by WhatsApp itself, so it always forms the tail.
 * Older stored messages that are not part of the window stay in front of it. Legacy DOM entries
 * (ids starting with "text-") that duplicate a window message by text are dropped instead of
 * being kept as a second copy.
 */
export function mergeLatestWindow(previous: ChatMessage[], incoming: ChatMessage[]): MergeResult {
  const window: ChatMessage[] = [...new Map(incoming.map((message: ChatMessage) => [message.id, message])).values()]
    .map((message: ChatMessage) => ({ ...message, text: sanitizeMessageBody(message.text, message.messageType) }));
  if (!window.length) return { messages: previous.map((message: ChatMessage) => ({ ...message })), changes: [] };
  const previousById: Map<string, ChatMessage> = new Map(previous.map((message: ChatMessage) => [message.id, message]));
  const windowIds: Set<string> = new Set(window.map((message: ChatMessage) => message.id));
  const windowTextCount: Map<string, number> = new Map();
  const knownTextCount: Map<string, number> = new Map();
  for (const message of window) {
    windowTextCount.set(message.text, (windowTextCount.get(message.text) || 0) + 1);
    if (previousById.has(message.id)) knownTextCount.set(message.text, (knownTextCount.get(message.text) || 0) + 1);
  }
  const absorbed: Map<string, number> = new Map();
  const head: ChatMessage[] = [];
  for (const message of previous) {
    if (windowIds.has(message.id)) continue;
    const text: string = normalizeText(message.text);
    const capacity: number = (windowTextCount.get(text) || 0) - (absorbed.get(text) || 0);
    if (message.id.startsWith('text-') && capacity > 0) {
      absorbed.set(text, (absorbed.get(text) || 0) + 1);
      continue;
    }
    head.push({ ...message });
  }
  const suppress: Map<string, number> = new Map();
  for (const [text, count] of absorbed) suppress.set(text, Math.max(0, count - (knownTextCount.get(text) || 0)));
  const changes: MessageChange[] = [];
  const tail: ChatMessage[] = window.map((message: ChatMessage) => {
    const existing: ChatMessage | undefined = previousById.get(message.id);
    if (existing) {
      const direction = message.direction && message.direction !== 'unknown' ? message.direction : existing.direction;
      if (normalizeText(existing.text) !== message.text) {
        changes.push({ ...message, kind: 'edited', previousText: existing.text });
        return { ...message, direction, metadata: message.metadata };
      }
      return { ...existing, direction };
    }
    const left: number = suppress.get(message.text) || 0;
    if (left > 0) suppress.set(message.text, left - 1);
    else changes.push({ ...message, kind: 'added' });
    return { ...message };
  });
  return { messages: [...head, ...tail], changes };
}
/** A viewport is a partial window, never a deletion request. Match on WhatsApp message ID. */
export function mergeMessages(previous: ChatMessage[], incoming: ChatMessage[]): MergeResult {
  const messages: ChatMessage[] = previous.map((message: ChatMessage) => ({ ...message }));
  const byId: Map<string, ChatMessage> = new Map(messages.map((message: ChatMessage) => [message.id, message]));
  const changes: MessageChange[] = [];
  const window: ChatMessage[] = [...new Map(incoming.map((message: ChatMessage) => [message.id, message])).values()];
  for (let index = 0; index < window.length; index += 1) {
    const message: ChatMessage = window[index];
    const text: string = sanitizeMessageBody(message.text, message.messageType);
    const existing: ChatMessage | undefined = byId.get(message.id);
    if (existing) {
      if (message.direction && message.direction !== 'unknown') existing.direction = message.direction;
      if (normalizeText(existing.text) === text) continue;
      changes.push({ ...message, text, kind: 'edited', previousText: existing.text });
      existing.text = text;
      existing.metadata = message.metadata;
      continue;
    }
    const added: ChatMessage = { ...message, text };
    const next: ChatMessage | undefined = window.slice(index + 1).find((item: ChatMessage) => byId.has(item.id));
    const before: number = next ? messages.findIndex((item: ChatMessage) => item.id === next.id) : -1;
    const previousAnchor: ChatMessage | undefined = window.slice(0, index).reverse()
      .find((item: ChatMessage) => byId.has(item.id));
    const after: number = previousAnchor ? messages.findIndex((item: ChatMessage) => item.id === previousAnchor.id) : -1;
    if (before >= 0) messages.splice(before, 0, added);
    else if (after >= 0) messages.splice(after + 1, 0, added);
    else messages.push(added);
    byId.set(added.id, added);
    changes.push({ ...added, kind: 'added' });
  }
  return { messages, changes };
}
