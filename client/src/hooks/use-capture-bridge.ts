import { useEffect, useRef, useState } from 'react';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { ingestArchive } from '@/api/archive';
import { BRIDGE_CHANNEL, archiveIngestInputSchema, captureInputSchema,
  extensionHealthSchema,
  type ArchiveIngestInput, type CaptureInput, type ExtensionHealth,
  type IngestResponse } from '@shared/api.interface';

function toArchiveInput(input: CaptureInput): ArchiveIngestInput {
  return {
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey: input.conversationKey,
    conversationName: input.conversationName,
    accountLabel: input.accountLabel || '默认账号',
    remoteJid: input.remoteJid,
    isGroup: input.isGroup,
    capturedAt: input.capturedAt,
    messages: input.messages,
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
export function useCaptureBridge(
  ingest: (input: CaptureInput) => Promise<IngestResponse>,
  onCapture: (result: IngestResponse) => void,
  onDockAction?: (action: string, payload: Record<string, unknown>) => void,
) {
  const [seenAt, setSeenAt] = useState(0);
  const [health, setHealth] = useState<ExtensionHealth | null>(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [filling, setFilling] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;
  const onDockActionRef = useRef(onDockAction);
  onDockActionRef.current = onDockAction;
  useEffect(() => {
    const hello = (): void => window.postMessage({ channel: BRIDGE_CHANNEL, type: 'APP_HELLO' }, window.location.origin);
    const listener = (event: MessageEvent<unknown>): void => {
      if (event.source !== window || event.origin !== window.location.origin || !object(event.data)
        || event.data.channel !== BRIDGE_CHANNEL) return;
      const message = event.data;
      if (message.type === 'EXTENSION_HELLO') {
        setSeenAt(Date.now());
        const parsed = extensionHealthSchema.safeParse(message.health);
        if (parsed.success) setHealth(parsed.data);
        return;
      }
      if (message.type === 'APP_SYNC_RESULT') {
        setSyncing(false);
        if (timeout.current) clearTimeout(timeout.current);
        setError(message.ok ? '' : String(message.error || '同步失败，请检查 WhatsApp 页面'));
        return;
      }
      if (message.type === 'APP_FILL_RESULT') {
        setFilling(false);
        setError(message.ok ? '' : String(message.error || '未能填入 WhatsApp 输入框'));
        return;
      }
      if (message.type === 'DOCK_ACTION' && typeof message.action === 'string') {
        onDockActionRef.current?.(
          message.action,
          object(message.payload) ? message.payload : {},
        );
        return;
      }
      if (message.type === 'ARCHIVE_REQUEST' && typeof message.requestId === 'string') {
        const requestId: string = message.requestId;
        const parsed = archiveIngestInputSchema.safeParse(message.payload);
        if (!parsed.success) {
          window.postMessage({ channel: BRIDGE_CHANNEL, type: 'ARCHIVE_RESULT',
            requestId, ok: false,
            error: parsed.error.issues[0]?.message || '归档消息格式错误' },
          window.location.origin);
          return;
        }
        void ingestArchive(parsed.data)
          .then((result) => {
            window.postMessage({ channel: BRIDGE_CHANNEL, type: 'ARCHIVE_RESULT',
              requestId, ok: true, ...result }, window.location.origin);
          })
          .catch((cause: unknown) => {
            logger.error('完整聊天归档写入失败', cause);
            const text: string = cause instanceof Error
              ? cause.message
              : '聊天归档写入失败';
            window.postMessage({ channel: BRIDGE_CHANNEL, type: 'ARCHIVE_RESULT',
              requestId, ok: false, error: text }, window.location.origin);
          });
        return;
      }
      if (message.type !== 'CAPTURE_REQUEST' || typeof message.requestId !== 'string') return;
      const requestId: string = message.requestId;
      const parsed = captureInputSchema.safeParse(message.payload);
      if (!parsed.success) {
        window.postMessage({ channel: BRIDGE_CHANNEL, type: 'CAPTURE_RESULT', requestId,
          ok: false, error: parsed.error.issues[0]?.message || '消息格式错误' }, window.location.origin);
        return;
      }
      setSeenAt(Date.now());
      void Promise.allSettled([
        ingest(parsed.data),
        ingestArchive(toArchiveInput(parsed.data)),
      ]).then(([captureResult, archiveResult]) => {
        if (captureResult.status === 'rejected') throw captureResult.reason;
        const result = captureResult.value;
        if (archiveResult.status === 'rejected') {
          logger.warn('聊天归档写入失败', archiveResult.reason);
          setError('分析快照已更新，但聊天归档写入失败，请稍后重试');
        } else {
          setError('');
        }
        onCaptureRef.current(result);
        window.postMessage({ channel: BRIDGE_CHANNEL, type: 'CAPTURE_RESULT', requestId, ok: true,
          captureId: result.capture.id, duplicate: result.duplicate, newCount: result.newCount,
          editedCount: result.editedCount, revision: result.capture.revision,
          messageCount: result.capture.messageCount }, window.location.origin);
      }).catch((cause: unknown) => {
        logger.error('会话同步失败', cause);
        const text: string = cause instanceof Error ? cause.message : '原文同步失败，将自动重试';
        setError(text);
        window.postMessage({ channel: BRIDGE_CHANNEL, type: 'CAPTURE_RESULT', requestId,
          ok: false, error: text }, window.location.origin);
      });
    };
    window.addEventListener('message', listener);
    window.addEventListener('focus', hello);
    hello();
    const timer = window.setInterval(hello, 6000);
    return () => {
      window.removeEventListener('message', listener); window.removeEventListener('focus', hello);
      window.clearInterval(timer); if (timeout.current) clearTimeout(timeout.current);
    };
  }, [ingest]);
  const syncNow = (): void => {
    setSyncing(true); setError('');
    window.postMessage({ channel: BRIDGE_CHANNEL, type: 'APP_SYNC' }, window.location.origin);
    timeout.current = setTimeout(() => {
      setSyncing(false); setError('没有收到扩展回应，请刷新 WhatsApp 和沟通台页面');
    }, 32000);
  };
  const fillWhatsApp = (text: string): void => {
    if (!text.trim()) return;
    setFilling(true);
    setError('');
    window.postMessage({ channel: BRIDGE_CHANNEL, type: 'APP_FILL_WHATSAPP', text }, window.location.origin);
    setTimeout(() => setFilling(false), 3000);
  };
  const broadcastState = (statePayload: Record<string, unknown>): void => {
    window.postMessage(
      { channel: BRIDGE_CHANNEL, type: 'APP_STATE_PUSH', state: statePayload },
      window.location.origin,
    );
  };
  return { health, error, syncing, filling, syncNow, fillWhatsApp, broadcastState, connected: Date.now() - seenAt < 20000 };
}
