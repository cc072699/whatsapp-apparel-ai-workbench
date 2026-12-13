(function (root) {
  'use strict';
  function hashText(text) {
    let hash = 2166136261;
    for (const character of text) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    return (hash >>> 0).toString(16);
  }
  function textOf(node) {
    const clone = node.cloneNode(true);
    clone.querySelectorAll('img[alt]').forEach(image => image.replaceWith(image.getAttribute('alt') || ''));
    return (clone.textContent || '').replace(/\u200b/g, '').trim();
  }
  function collect(doc) {
    const main = doc.getElementById('main');
    if (!main) throw new Error('请先登录 WhatsApp 并打开一个聊天');
    const header = main.querySelector('header');
    const nameNode = header?.querySelector('[data-testid="conversation-info-header"]');
    const titleNode = header?.querySelector('[data-testid="conversation-info-header-chat-title"]');
    const fallback = header?.cloneNode(true);
    fallback?.querySelectorAll('[title="个人主页详情"], [aria-label="个人主页详情"], [data-testid="chat-avatar"], button')
      .forEach(node => node.remove());
    const title = (titleNode?.innerText || titleNode?.textContent || nameNode?.innerText || nameNode?.textContent
      || fallback?.innerText || fallback?.textContent || '').trim().split('\n')
      .map(value => value.trim()).find(Boolean);
    if (!title) throw new Error('无法识别当前会话名称，请刷新 WhatsApp 后重试');
    const messages = [];
    const seen = new Set();
    for (const block of main.querySelectorAll('[data-pre-plain-text]')) {
      const content = block.querySelector('span.selectable-text') || block.querySelector('[data-testid="selectable-text"]');
      if (!content) continue;
      const text = textOf(content);
      if (!text) continue;
      const metadata = (block.getAttribute('data-pre-plain-text') || '').trim();
      const id = block.closest('[data-id]')?.getAttribute('data-id') || `text-${hashText(metadata + text)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const row = block.closest('[role="row"]') || block.closest('[data-id]');
      const outgoing = row?.querySelector('[data-icon="tail-out"], [data-testid="tail-out"], [aria-label="你："], [aria-label="You:"]');
      const incoming = row?.querySelector('[data-icon="tail-in"], [data-testid="tail-in"]');
      messages.push({ id, metadata: metadata.slice(0, 400), text,
        direction: outgoing ? 'out' : incoming ? 'in' : 'unknown' });
    }
    const senderOf = message => message.metadata.match(/\]\s*(.*?):\s*$/u)?.[1]?.trim();
    const ownSenders = new Set(messages.filter(message => message.direction === 'out').map(senderOf));
    messages.forEach(message => {
      if (message.direction !== 'unknown') return;
      const sender = senderOf(message);
      if (sender && ownSenders.has(sender)) message.direction = 'out';
      else if (sender && sender === title) message.direction = 'in';
    });
    const limited = [];
    let size = 0;
    let bytes = 0;
    let oversized = 0;
    for (const message of messages.slice(-200).reverse()) {
      if (message.text.length > 5000) { oversized += 1; continue; }
      const messageBytes = new TextEncoder().encode(JSON.stringify(message)).length;
      if (size + message.text.length > 50000 || bytes + messageBytes > 60000) break;
      limited.unshift(message);
      size += message.text.length;
      bytes += messageBytes;
    }
    if (!limited.length) throw new Error(oversized ? '当前文本超过单条5000字的采集上限，请拆分长消息后同步' : '当前会话没有可采集的文本消息');
    return { conversationName: title.slice(0, 200), messages: limited,
      warning: oversized ? `${oversized} 条长消息超过单条5000字上限，未收录；其他文本已正常采集` : '' };
  }
  function fingerprint(snapshot) {
    return JSON.stringify([snapshot.conversationName, snapshot.messages.map(message =>
      [message.id, message.text.replace(/\r\n/g, '\n').replace(/\u200b/g, '').trim()])]);
  }
  root.WaCollector = { collect, fingerprint, hashText };
})(globalThis);
