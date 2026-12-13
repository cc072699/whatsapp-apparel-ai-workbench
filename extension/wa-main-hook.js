(function () {
  'use strict';
  const CHANNEL = 'wa-feishu-main-store-v1';
  let hooked = false;
  let emitTimer = null;
  let lastBroadcastSig = '';
  let archiveRunning = false;
  let archiveStopRequested = false;
  const ARCHIVE_BATCH_SIZE = 300;
  const ARCHIVE_BATCH_TEXT_LIMIT = 90000;

  function wid(w) {
    if (!w) return '';
    if (typeof w === 'string') return w;
    return String(w._serialized || w.$1 || w.user || '');
  }

  function formatTime(unixSec) {
    if (!unixSec || !Number.isFinite(unixSec)) return '';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(unixSec * 1000));
    } catch {
      return '';
    }
  }

  function getCollections() {
    try {
      if (typeof window.require !== 'function') return null;
      const C = window.require('WAWebCollections');
      if (!C || !C.Msg || !C.Chat) return null;
      return C;
    } catch {
      return null;
    }
  }

  function resolveContactName(C, jid) {
    if (!jid || !C?.Contact) return '';
    try {
      const c = C.Contact.get(jid);
      return String(c?.name || c?.pushname || c?.formattedName || '').trim();
    } catch {
      return '';
    }
  }

  function findActiveChatModel(C) {
    try {
      const chats = C.Chat.getModelsArray ? C.Chat.getModelsArray() : [];
      const active = chats.find((c) => c && c.active);
      if (active) return active;
      // Fallback: match header title in #main
      const headerEl = document.querySelector('#main header span[dir="auto"]');
      const titleText = headerEl ? (headerEl.textContent || '').trim() : '';
      if (titleText) {
        const byTitle = chats.find(
          (c) => String(c?.name || c?.formattedTitle || '').trim() === titleText,
        );
        if (byTitle) return byTitle;
      }
      return null;
    } catch {
      return null;
    }
  }

  function extractChatSnapshot(C, chatModel, messageLimit = 200) {
    if (!chatModel) return null;
    const chatId = wid(chatModel.id);
    const conversationName = String(
      chatModel.name ||
        chatModel.formattedTitle ||
        resolveContactName(C, chatId) ||
        chatId,
    ).trim();
    if (!conversationName) return null;

    const rawMsgs =
      chatModel.msgs && typeof chatModel.msgs.getModelsArray === 'function'
        ? chatModel.msgs.getModelsArray()
        : [];

    const sourceMessages = messageLimit > 0
      ? rawMsgs.slice(-Math.max(messageLimit, 220))
      : rawMsgs;
    const messages = [];
    for (const m of sourceMessages) {
      try {
        const s = typeof m.serialize === 'function' ? m.serialize() : m;
        const idObj = s?.id || m?.id || {};
        const msgId = wid(idObj) || `msg-${messages.length + 1}`;
        const fromMe = Boolean(idObj.fromMe ?? s?.fromMe ?? m?.fromMe);
        const rawBody =
          typeof s?.body === 'string' && s.body.trim()
            ? s.body
            : typeof s?.caption === 'string' && s.caption.trim()
              ? s.caption
              : typeof m?.body === 'string'
                ? m.body
                : '';
        const type = String(s?.type || 'chat').toLowerCase();
        const placeholders = {
          image: '[图片]',
          video: '[视频]',
          document: '[文件]',
          ptt: '[语音]',
          audio: '[音频]',
          sticker: '[贴纸]',
        };
        const text = String(rawBody || placeholders[type] || '')
          .replace(/\r\n/g, '\n')
          .replace(/\u200b/g, '')
          .trim();
        const supported = ['chat', 'image', 'video', 'document', 'ptt',
          'audio', 'sticker'];
        if (!text || !supported.includes(type)) {
          continue;
        }
        const authorJid = wid(s?.author || m?.author || s?.from);
        const sender = fromMe
          ? '我方'
          : String(
              s?.notifyName ||
                resolveContactName(C, authorJid) ||
                conversationName,
            ).trim();
        const timeStr = formatTime(s?.t || m?.t);
        const metadata = [sender, timeStr].filter(Boolean).join(' ');
        const timestamp = Number(s?.t || m?.t);
        messages.push({
          id: msgId.slice(0, 180),
          metadata: (metadata || sender || '消息').slice(0, 200),
          text: text.slice(0, 4000),
          direction: fromMe ? 'out' : 'in',
          messageType: type,
          ...(timestamp > 0
            ? { sentAt: new Date(timestamp * 1000).toISOString() }
            : {}),
        });
      } catch {
        // ignore malformed single message
      }
    }

    if (!messages.length) return null;
    return {
      engine: 'WAWebCollections',
      chatId,
      isGroup: chatId.endsWith('@g.us'),
      conversationName: conversationName.slice(0, 200),
      messages: messageLimit > 0 ? messages.slice(-messageLimit) : messages,
      warning: '',
    };
  }

  function broadcastActiveSnapshot(reason, force = false) {
    const C = getCollections();
    if (!C) {
      window.postMessage(
        { channel: CHANNEL, type: 'WA_STORE_STATUS', ready: false, reason },
        window.location.origin,
      );
      return;
    }
    const activeChat = findActiveChatModel(C);
    const snapshot = extractChatSnapshot(C, activeChat);
    const lastMsg = snapshot?.messages?.at(-1);
    const sig = snapshot
      ? `${snapshot.chatId}::${snapshot.messages.length}::${lastMsg?.id || ''}::${lastMsg?.text || ''}`
      : '';
    if (!force && reason === 'interval' && sig && sig === lastBroadcastSig) {
      return;
    }
    if (sig) lastBroadcastSig = sig;
    window.postMessage(
      {
        channel: CHANNEL,
        type: 'WA_STORE_SNAPSHOT',
        ready: true,
        reason,
        snapshot,
      },
      window.location.origin,
    );
  }

  function scheduleBroadcast(reason, delay = 250, force = false) {
    if (emitTimer) clearTimeout(emitTimer);
    emitTimer = setTimeout(() => {
      emitTimer = null;
      broadcastActiveSnapshot(reason, force);
    }, delay);
  }

  function postArchive(type, payload = {}) {
    window.postMessage(
      { channel: CHANNEL, type, ...payload },
      window.location.origin,
    );
  }

  function archiveCandidates(C, includeGroups) {
    const chats = C.Chat.getModelsArray ? C.Chat.getModelsArray() : [];
    return chats
      .filter((chat) => {
        const chatId = wid(chat?.id);
        if (!chatId) return false;
        if (chatId === 'status@broadcast'
          || chatId.endsWith('@broadcast')
          || chatId.endsWith('@newsletter')) return false;
        if (chatId.endsWith('@g.us') && !includeGroups) return false;
        return Boolean(
          chat?.msgs
          && typeof chat.msgs.getModelsArray === 'function'
          && chat.msgs.getModelsArray().length,
        );
      })
      .sort((left, right) => Number(right?.t || 0) - Number(left?.t || 0));
  }

  function splitArchiveBatches(messages) {
    const batches = [];
    let current = [];
    let textLength = 0;
    for (const message of messages) {
      const length = String(message?.text || '').length;
      if (current.length && (
        current.length >= ARCHIVE_BATCH_SIZE
        || textLength + length > ARCHIVE_BATCH_TEXT_LIMIT
      )) {
        batches.push(current);
        current = [];
        textLength = 0;
      }
      current.push(message);
      textLength += length;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  async function runArchiveScan(includeGroups) {
    if (archiveRunning) {
      postArchive('WA_ARCHIVE_SCAN_ERROR', {
        error: '聊天归档正在进行，请等待当前任务结束',
      });
      return;
    }
    const C = getCollections();
    if (!C) {
      postArchive('WA_ARCHIVE_SCAN_ERROR', {
        error: '未连接到 WhatsApp，请刷新 WhatsApp 页面后重试',
      });
      return;
    }
    archiveRunning = true;
    archiveStopRequested = false;
    let processed = 0;
    let sent = 0;
    try {
      const chats = archiveCandidates(C, includeGroups);
      postArchive('WA_ARCHIVE_SCAN_STARTED', { total: chats.length });
      for (const chat of chats) {
        if (archiveStopRequested) break;
        const snapshot = extractChatSnapshot(C, chat, 0);
        if (snapshot?.messages?.length) {
          const batches = splitArchiveBatches(snapshot.messages);
          for (let index = 0; index < batches.length; index += 1) {
            if (archiveStopRequested) break;
            postArchive('WA_ARCHIVE_SNAPSHOT', {
              snapshot: {
                ...snapshot,
                messages: batches[index],
                batchIndex: index + 1,
                batchCount: batches.length,
              },
            });
            sent += 1;
            await new Promise((resolve) => setTimeout(resolve, 12));
          }
        }
        processed += 1;
        await new Promise((resolve) => setTimeout(resolve, 18));
      }
      postArchive('WA_ARCHIVE_SCAN_FINISHED', {
        processed,
        total: chats.length,
        batches: sent,
        stopped: archiveStopRequested,
      });
    } catch (error) {
      postArchive('WA_ARCHIVE_SCAN_ERROR', {
        error: error instanceof Error ? error.message : '读取 WhatsApp 历史失败',
      });
    } finally {
      archiveRunning = false;
      archiveStopRequested = false;
    }
  }

  function ensureHooks() {
    const C = getCollections();
    if (!C) return false;
    if (!hooked) {
      hooked = true;
      try {
        C.Msg.on('add', () => scheduleBroadcast('msg-add', 180));
        C.Msg.on('change:body', () => scheduleBroadcast('msg-edit', 250));
        C.Chat.on('change:active', () => scheduleBroadcast('chat-active', 150));
      } catch {
        // fallback to polling/click triggers if event emitter signature differs
      }
      scheduleBroadcast('hook-installed', 100);
    }
    return true;
  }

  function fillWhatsAppComposer(text) {
    const content = String(text || '').trim();
    if (!content) return { ok: false, error: '回复内容为空' };
    const editor =
      document.querySelector('#main footer [contenteditable="true"][role="textbox"]') ||
      document.querySelector('#main footer [contenteditable="true"]');
    if (!editor) {
      return { ok: false, error: '请先在 WhatsApp Web 打开一个客户聊天窗口' };
    }
    try {
      editor.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
      const inserted = document.execCommand('insertText', false, content);
      if (!inserted) {
        editor.textContent = content;
        editor.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: content }),
        );
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '填入输入框失败' };
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (event.data?.channel !== CHANNEL) return;
    if (event.data.type === 'WA_STORE_POLL') {
      ensureHooks();
      broadcastActiveSnapshot('poll', Boolean(event.data.force));
    }
    if (event.data.type === 'WA_STORE_FILL_REQUEST') {
      const res = fillWhatsAppComposer(event.data.text);
      window.postMessage(
        {
          channel: CHANNEL,
          type: 'WA_STORE_FILL_RESULT',
          requestId: event.data.requestId,
          ...res,
        },
        window.location.origin,
      );
    }
    if (event.data.type === 'WA_ARCHIVE_SCAN_REQUEST') {
      void runArchiveScan(Boolean(event.data.includeGroups));
    }
    if (event.data.type === 'WA_ARCHIVE_SCAN_STOP') {
      archiveStopRequested = true;
    }
  });

  // Detect chat switches on click inside WhatsApp sidebar/main area
  document.addEventListener(
    'click',
    () => {
      ensureHooks();
      scheduleBroadcast('user-click', 250, true);
    },
    true,
  );

  setInterval(() => {
    ensureHooks();
    broadcastActiveSnapshot('interval', false);
  }, 2000);
})();
