(function () {
  'use strict';
  const channel = 'whatsapp-feishu-capture-v1';
  const pending = new Map();
  const archivePending = new Map();
  let checking = false;
  function runtimeMessage(message, timeout) {
    let timer;
    return Promise.race([chrome.runtime.sendMessage(message), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('扩展回应超时，请刷新 WhatsApp 和沟通台')), timeout);
    })]).finally(() => clearTimeout(timer));
  }
  async function health() {
    if (checking) return;
    checking = true;
    try {
      const result = await runtimeMessage({ type: 'GET_HEALTH' }, 8000);
      window.postMessage({ channel, type: 'EXTENSION_HELLO', health: result?.health }, location.origin);
    } catch (error) {
      window.postMessage({ channel, type: 'EXTENSION_HELLO', health: {
        enabled: false, lastError: error.message || '扩展连接已断开，请刷新两个页面', version: chrome.runtime.getManifest().version,
      } }, location.origin);
    } finally { checking = false; }
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.channel !== channel) return;
    if (event.data.type === 'APP_HELLO') void health();
    if (event.data.type === 'APP_STATE_PUSH' && event.data.state) {
      chrome.runtime.sendMessage({ type: 'APP_STATE_UPDATE', state: event.data.state }).catch(() => {});
      return;
    }
    if (event.data.type === 'APP_SYNC') {
      runtimeMessage({ type: 'SYNC' }, 30000).then(result => {
        window.postMessage({ channel, type: 'APP_SYNC_RESULT', ...result }, location.origin);
        void health();
      }).catch(error => window.postMessage({ channel, type: 'APP_SYNC_RESULT', ok: false, error: error.message }, location.origin));
    }
    if (event.data.type === 'APP_ARCHIVE_START') {
      runtimeMessage({ type: 'ARCHIVE_START', includeGroups: Boolean(event.data.includeGroups) }, 15000)
        .then(result => window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: result.progress }, location.origin))
        .catch(error => window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: {
          running: false, processed: 0, total: 0, conversations: 0, newCount: 0,
          error: error.message || '无法启动聊天归档', updatedAt: new Date().toISOString(),
        } }, location.origin));
    }
    if (event.data.type === 'APP_ARCHIVE_STOP') {
      runtimeMessage({ type: 'ARCHIVE_STOP' }, 10000)
        .then(result => window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: result.progress }, location.origin))
        .catch(error => window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: {
          running: false, processed: 0, total: 0, conversations: 0, newCount: 0,
          error: error.message || '无法停止聊天归档', updatedAt: new Date().toISOString(),
        } }, location.origin));
    }
    if (event.data.type === 'APP_ARCHIVE_STATUS') {
      runtimeMessage({ type: 'GET_ARCHIVE_STATUS' }, 8000)
        .then(result => window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: result.progress }, location.origin))
        .catch(() => {});
    }
    if (event.data.type === 'APP_FILL_WHATSAPP') {
      runtimeMessage({ type: 'FILL_WHATSAPP_INPUT', text: event.data.text }, 8000).then(result => {
        window.postMessage({ channel, type: 'APP_FILL_RESULT', ...result }, location.origin);
      }).catch(error => window.postMessage({ channel, type: 'APP_FILL_RESULT', ok: false, error: error.message }, location.origin));
    }
    if (event.data.type === 'CAPTURE_RESULT' && pending.has(event.data.requestId)) {
      const task = pending.get(event.data.requestId);
      clearTimeout(task.timer);
      pending.delete(event.data.requestId);
      task.respond(event.data);
    }
    if (event.data.type === 'ARCHIVE_RESULT' && archivePending.has(event.data.requestId)) {
      const task = archivePending.get(event.data.requestId);
      clearTimeout(task.timer);
      archivePending.delete(event.data.requestId);
      task.respond(event.data);
    }
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === 'DOCK_ACTION') {
      window.postMessage({ channel, type: 'DOCK_ACTION', action: message.action, payload: message.payload }, location.origin);
      respond({ ok: true });
      return;
    }
    if (message.type === 'ARCHIVE_PROGRESS') {
      window.postMessage({ channel, type: 'ARCHIVE_PROGRESS', progress: message.progress }, location.origin);
      respond({ ok: true });
      return;
    }
    if (message.type === 'APP_ARCHIVE_INGEST') {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        archivePending.delete(requestId);
        respond({ ok: false, error: '聊天归档写入超时，请检查本地工作台是否已打开' });
      }, 30000);
      archivePending.set(requestId, { respond, timer });
      window.postMessage({ channel, type: 'ARCHIVE_REQUEST', requestId, payload: message.payload }, location.origin);
      return true;
    }
    if (message.type !== 'APP_INGEST') return;
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => {
      pending.delete(requestId);
      respond({ ok: false, error: '沟通台同步超时，将自动重试。请确认已登录且页面保持打开。' });
    }, 20000);
    pending.set(requestId, { respond, timer });
    window.postMessage({ channel, type: 'CAPTURE_REQUEST', requestId, payload: message.payload }, location.origin);
    return true;
  });
  void health();
})();
