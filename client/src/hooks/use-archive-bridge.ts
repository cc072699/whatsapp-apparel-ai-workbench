import { useEffect, useRef, useState } from 'react';
import {
  BRIDGE_CHANNEL,
  type ArchiveProgress,
} from '@shared/api.interface';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseProgress(value: unknown): ArchiveProgress | null {
  if (!isObject(value)) return null;
  return {
    running: Boolean(value.running),
    processed: Number(value.processed) || 0,
    total: Number(value.total) || 0,
    conversations: Number(value.conversations) || 0,
    newCount: Number(value.newCount) || 0,
    error: typeof value.error === 'string' ? value.error : '',
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  };
}

export function useArchiveBridge(onSettled?: () => void) {
  const [progress, setProgress] = useState<ArchiveProgress | null>(null);
  const [connected, setConnected] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  const previousRunning = useRef(false);
  const requestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestedAt = useRef(0);

  useEffect(() => {
    const post = (type: string): void => {
      window.postMessage({ channel: BRIDGE_CHANNEL, type }, window.location.origin);
    };
    const listener = (event: MessageEvent<unknown>): void => {
      if (event.source !== window
        || event.origin !== window.location.origin
        || !isObject(event.data)
        || event.data.channel !== BRIDGE_CHANNEL) return;
      if (event.data.type === 'EXTENSION_HELLO') {
        setConnected(true);
        return;
      }
      if (event.data.type !== 'ARCHIVE_PROGRESS') return;
      const next = parseProgress(event.data.progress);
      if (!next) return;
      setConnected(true);
      setProgress(next);
      if (requestedAt.current
        && (next.running
          || (next.updatedAt
            && Date.parse(next.updatedAt) >= requestedAt.current))) {
        requestedAt.current = 0;
        setRequesting(false);
        if (requestTimer.current) clearTimeout(requestTimer.current);
      }
      if (previousRunning.current && !next.running) {
        settledRef.current?.();
      }
      previousRunning.current = next.running;
    };
    window.addEventListener('message', listener);
    post('APP_HELLO');
    post('APP_ARCHIVE_STATUS');
    const timer = window.setInterval(() => {
      post('APP_HELLO');
      post('APP_ARCHIVE_STATUS');
    }, 5000);
    return () => {
      window.removeEventListener('message', listener);
      window.clearInterval(timer);
      if (requestTimer.current) clearTimeout(requestTimer.current);
    };
  }, []);

  const start = (includeGroups = false): void => {
    setRequesting(true);
    requestedAt.current = Date.now();
    if (requestTimer.current) clearTimeout(requestTimer.current);
    requestTimer.current = setTimeout(() => {
      requestedAt.current = 0;
      setRequesting(false);
      setProgress({
        running: false,
        processed: 0,
        total: 0,
        conversations: 0,
        newCount: 0,
        error: connected
          ? '扩展没有响应归档指令，请刷新 WhatsApp 后重试'
          : '未检测到浏览器扩展，请确认扩展已安装并连接当前工作台',
        updatedAt: new Date().toISOString(),
      });
    }, 12000);
    window.postMessage({
      channel: BRIDGE_CHANNEL,
      type: 'APP_ARCHIVE_START',
      includeGroups,
    }, window.location.origin);
  };

  const stop = (): void => {
    window.postMessage({
      channel: BRIDGE_CHANNEL,
      type: 'APP_ARCHIVE_STOP',
    }, window.location.origin);
  };

  return { progress, connected, requesting, start, stop };
}
