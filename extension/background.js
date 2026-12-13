importScripts('config.js');
function messageTab(id, message, timeout = 8000) {
  let timer;
  return Promise.race([chrome.tabs.sendMessage(id, message), new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('页面响应超时，请检查 WhatsApp 和销售沟通台是否已打开')), timeout);
  })]).finally(() => clearTimeout(timer));
}
const STATE_KEYS = ['enabled','boundTitle','sessionKey','waTabId','accountLabel','customerCode',
  'autoFollow','engine','customAppUrl',
  'lastWarning','lastSyncAt','lastCheckedAt','lastCount','lastNewCount','lastEditedCount','lastRevision','lastNotice','lastError'];
const APP_STATE_STORAGE_KEY = 'latestAppState';
let latestAppState = null;
let lastLiveAppTabId = null;
let pendingDockTabId = null;
let archiveUploads = Promise.resolve();
let archiveState = {
  running: false,
  total: 0,
  processed: 0,
  conversations: new Set(),
  newCount: 0,
  error: '',
  updatedAt: '',
};
async function restoreAppState() {
  if (latestAppState) return latestAppState;
  const stored = await chrome.storage.local.get(APP_STATE_STORAGE_KEY);
  latestAppState = stored[APP_STATE_STORAGE_KEY] || null;
  return latestAppState;
}
const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
async function hash(value) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}
async function state() {
  return { enabled: false, autoFollow: true, engine: 'WAWebCollections', customAppUrl: '',
    boundTitle: '', sessionKey: '', accountLabel: '默认账号', customerCode: '',
    lastSyncAt: '', lastCheckedAt: '', lastCount: 0, lastError: '', lastWarning: '', ...await chrome.storage.local.get(STATE_KEYS) };
}
function activeAppUrl(current) {
  return (current?.customAppUrl && String(current.customAppUrl).trim()) || WA_FEISHU_CONFIG.appUrl;
}
async function statusError(message) {
  await chrome.storage.local.set({ lastError: message });
  await chrome.action.setBadgeText({ text: '!' });
  await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' });
  return { ok: false, error: message };
}
function isAppUrl(url, configuredUrl = WA_FEISHU_CONFIG.appUrl) {
  try {
    const target = new URL(configuredUrl || WA_FEISHU_CONFIG.appUrl);
    const current = new URL(url);
    return current.origin === target.origin &&
      (current.pathname === target.pathname || current.pathname.startsWith(target.pathname.replace(/\/$/, '') + '/'));
  } catch { return false; }
}
async function appTabs(current) {
  const targetUrl = activeAppUrl(current);
  const tabs = await chrome.tabs.query({ url: `${new URL(targetUrl).origin}/*` });
  return tabs.filter(tab => tab.url && isAppUrl(tab.url, targetUrl));
}
async function appTab(current) {
  const matches = await appTabs(current);
  if (!matches.length) throw new Error('请先打开并登录“客户沟通分析台”，保持页面打开');
  // Prefer the tab that answered most recently, then the focused one, then the most recently used.
  return matches.find(tab => tab.id === lastLiveAppTabId)
    || matches.find(tab => tab.active)
    || [...matches].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}
async function refreshAppTabs(current, exceptId) {
  const matches = await appTabs(current).catch(() => []);
  await Promise.all(matches.filter(tab => tab.id && tab.id !== exceptId).map(tab =>
    chrome.tabs.sendMessage(tab.id, { type: 'DOCK_ACTION', action: 'refresh' }).catch(() => {})));
}
function archiveProgress() {
  return {
    running: archiveState.running,
    processed: archiveState.processed,
    total: archiveState.total,
    conversations: archiveState.conversations.size,
    newCount: archiveState.newCount,
    error: archiveState.error,
    updatedAt: archiveState.updatedAt || new Date().toISOString(),
  };
}
async function publishArchiveProgress(current) {
  archiveState.updatedAt = new Date().toISOString();
  const progress = archiveProgress();
  await chrome.storage.local.set({ archiveStatus: progress });
  const matches = await appTabs(current).catch(() => []);
  await Promise.all(matches.filter(tab => tab.id).map(tab =>
    chrome.tabs.sendMessage(tab.id, { type: 'ARCHIVE_PROGRESS', progress }).catch(() => {})));
  return progress;
}
async function ensureAppTab(current) {
  try {
    return await appTab(current);
  } catch {
    const targetUrl = activeAppUrl(current);
    const created = await chrome.tabs.create({ url: targetUrl, active: false });
    await new Promise(resolve => setTimeout(resolve, 3500));
    return created;
  }
}
async function sendToAppTabWithHeal(tabId, message, timeout = 22000) {
  try {
    return await messageTab(tabId, message, timeout);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (!/Could not establish connection|Receiving end does not exist/i.test(msg)) {
      throw err;
    }
    if (chrome.scripting?.executeScript) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['app-bridge.js'],
        });
        await new Promise(resolve => setTimeout(resolve, 350));
        return await messageTab(tabId, message, timeout);
      } catch {
        // fallback to tab reload below
      }
    }
    if (chrome.tabs?.reload) {
      await chrome.tabs.reload(tabId).catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 3500));
      return await messageTab(tabId, message, timeout);
    }
    throw err;
  }
}
async function uploadArchiveSnapshot(current, snapshot) {
  if (!snapshot?.conversationName
    || !Array.isArray(snapshot.messages)
    || !snapshot.messages.length) {
    return { skipped: true };
  }
  const target = await appTab(current);
  const accountLabel = current.accountLabel || '默认账号';
  const remoteJid = String(snapshot.chatId || '').slice(0, 200);
  const identity = remoteJid
    ? `jid:${normalize(remoteJid)}`
    : `name:${normalize(snapshot.conversationName)}`;
  const conversationKey = `wa-${await hash(`${normalize(accountLabel)}|${identity}`)}`;
  const payload = {
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey,
    conversationName: String(snapshot.conversationName).slice(0, 200),
    accountLabel,
    remoteJid: remoteJid || undefined,
    isGroup: Boolean(snapshot.isGroup) || remoteJid.endsWith('@g.us'),
    capturedAt: new Date().toISOString(),
    messages: snapshot.messages,
  };
  const result = await sendToAppTabWithHeal(
    target.id,
    { type: 'APP_ARCHIVE_INGEST', payload },
    45000,
  );
  if (!result?.ok) {
    throw new Error(result?.error || '聊天归档写入失败，请检查本地工作台是否已打开');
  }
  return {
    conversationKey,
    newCount: Number(result.newCount) || 0,
    editedCount: Number(result.editedCount) || 0,
    complete: Number(snapshot.batchIndex) >= Number(snapshot.batchCount),
  };
}
async function handle(message, sender) {
  const current = await state();
  const targetUrl = activeAppUrl(current);
  const isBoundWaTab = sender.tab?.id === current.waTabId && sender.tab?.url?.startsWith('https://web.whatsapp.com/');
  const isAnyWaTab = Boolean(sender.tab?.url?.startsWith('https://web.whatsapp.com/'));
  if (message.type === 'GET_STATUS') {
    const openDock = Boolean(sender.tab?.id && sender.tab.id === pendingDockTabId);
    if (openDock) pendingDockTabId = null;
    return { ...current, appUrl: targetUrl, isBoundTab: Boolean(isBoundWaTab), openDock };
  }
  if (message.type === 'APP_STATE_UPDATE') {
    if (sender.tab?.id) lastLiveAppTabId = sender.tab.id;
    latestAppState = message.state;
    await chrome.storage.local.set({ [APP_STATE_STORAGE_KEY]: message.state });
    if (current.waTabId) {
      chrome.tabs.sendMessage(current.waTabId, { type: 'DOCK_STATE_UPDATE', state: latestAppState }).catch(() => {});
    }
    chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }).then(tabs => {
      for (const t of tabs) {
        if (t.id && t.id !== current.waTabId) {
          chrome.tabs.sendMessage(t.id, { type: 'DOCK_STATE_UPDATE', state: latestAppState }).catch(() => {});
        }
      }
    }).catch(() => {});
    return { ok: true };
  }
  if (message.type === 'GET_DOCK_STATE') {
    await restoreAppState();
    return { ok: true, state: latestAppState, status: current };
  }
  if (message.type === 'RUN_DUE_DILIGENCE') {
    const base = targetUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/due-diligence/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message.payload || {}),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`背调服务返回异常 (${res.status}): ${errText.slice(0, 120)}`);
    }
    const report = await res.json();
    return { ok: true, report };
  }
  if (message.type === 'GET_ARCHIVE_STATUS') {
    if (!archiveState.updatedAt) {
      const stored = (await chrome.storage.local.get('archiveStatus')).archiveStatus;
      if (stored) return { ok: true, progress: stored };
    }
    return { ok: true, progress: archiveProgress() };
  }
  if (message.type === 'ARCHIVE_START') {
    if (archiveState.running) {
      return { ok: false, error: '聊天归档正在进行，请等待完成或先停止', progress: archiveProgress() };
    }
    const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    const tab = tabs.find(item => item.id === current.waTabId)
      || tabs.find(item => item.active)
      || tabs[0];
    if (!tab?.id) throw new Error('请先打开并登录 WhatsApp Web');
    archiveState = {
      running: true,
      total: 0,
      processed: 0,
      conversations: new Set(),
      newCount: 0,
      error: '',
      updatedAt: '',
    };
    await publishArchiveProgress(current);
    const started = await messageTab(tab.id, {
      type: 'START_ARCHIVE',
      includeGroups: Boolean(message.includeGroups),
    }, 10000);
    if (!started?.ok) {
      archiveState.running = false;
      archiveState.error = started?.error || '无法启动 WhatsApp 聊天读取';
      await publishArchiveProgress(current);
      throw new Error(archiveState.error);
    }
    return { ok: true, progress: archiveProgress() };
  }
  if (message.type === 'ARCHIVE_STOP') {
    if (!archiveState.running) return { ok: true, progress: archiveProgress() };
    const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    const tab = tabs.find(item => item.id === current.waTabId)
      || tabs.find(item => item.active)
      || tabs[0];
    if (tab?.id) await messageTab(tab.id, { type: 'STOP_ARCHIVE' }, 8000).catch(() => {});
    return { ok: true, progress: archiveProgress() };
  }
  if (message.type === 'ARCHIVE_SCAN_STARTED') {
    archiveState.total = Number(message.total) || 0;
    archiveState.processed = 0;
    archiveState.error = '';
    await publishArchiveProgress(current);
    return { ok: true };
  }
  if (message.type === 'ARCHIVE_SNAPSHOT') {
    const task = archiveUploads.then(async () => {
      if (!archiveState.running) return { ok: true, skipped: true };
      try {
        const result = await uploadArchiveSnapshot(current, message.snapshot);
        if (result.skipped) return { ok: true, skipped: true };
        if (result.complete) {
          archiveState.conversations.add(result.conversationKey);
          archiveState.processed = archiveState.conversations.size;
        }
        archiveState.newCount += result.newCount || 0;
        await publishArchiveProgress(current);
        return { ok: true, ...result };
      } catch (error) {
        const text = error instanceof Error ? error.message : '聊天归档写入失败';
        archiveState.error = text;
        await publishArchiveProgress(current);
        return { ok: false, error: text };
      }
    });
    archiveUploads = task.then(() => undefined, () => undefined);
    return task;
  }
  if (message.type === 'ARCHIVE_SCAN_FINISHED') {
    archiveState.running = false;
    archiveState.processed = archiveState.conversations.size
      || Number(message.processed) || 0;
    archiveState.total = Number(message.total) || archiveState.total;
    if (message.stopped) {
      const stopped = '归档已停止，可再次开始继续补档';
      archiveState.error = archiveState.error
        ? `${stopped}；${archiveState.error}`
        : stopped;
    }
    const progress = await publishArchiveProgress(current);
    return { ok: true, progress };
  }
  if (message.type === 'ARCHIVE_SCAN_ERROR') {
    archiveState.running = false;
    archiveState.error = String(message.error || '读取 WhatsApp 历史失败');
    const progress = await publishArchiveProgress(current);
    return { ok: false, error: archiveState.error, progress };
  }
  if (message.type === 'DOCK_ACTION') {
    const target = await ensureAppTab(current);
    if (target?.id) {
      await sendToAppTabWithHeal(target.id, { type: 'DOCK_ACTION', action: message.action, payload: message.payload }, 8000).catch(() => {});
    }
    return { ok: true };
  }
  if (message.type === 'SET_AUTO_FOLLOW') {
    const autoFollow = Boolean(message.autoFollow);
    const customAppUrl = typeof message.customAppUrl === 'string' ? message.customAppUrl.trim() : current.customAppUrl;
    const modeChanged = autoFollow !== (current.autoFollow !== false);
    await chrome.storage.local.set({ autoFollow, customAppUrl, lastError: '',
      ...(modeChanged && !autoFollow ? { enabled: false } : {}) });
    if (modeChanged) {
      const waTabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
      await Promise.all(waTabs.filter(tab => tab.id).map(tab => messageTab(tab.id,
        { type: 'SET_CAPTURE_MODE', autoFollow }).catch(() => {})));
      if (!autoFollow) await chrome.action.setBadgeText({ text: '' });
    }
    return { ok: true, autoFollow, appUrl: activeAppUrl({ ...current, customAppUrl }) };
  }
  if (message.type === 'FILL_WHATSAPP_INPUT') {
    const waTabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    const targetWaTab = waTabs.find(t => t.id === current.waTabId) || waTabs[0];
    if (!targetWaTab?.id) throw new Error('未找到已打开的 WhatsApp Web 标签页');
    return messageTab(targetWaTab.id, { type: 'FILL_INPUT', text: message.text }, 8000);
  }
  if (message.type === 'GET_HEALTH') {
    const allowed = sender.tab?.url && (isAppUrl(sender.tab.url, targetUrl) || sender.tab.url.startsWith('https://web.whatsapp.com/'));
    if (!allowed) throw new Error('无权读取采集状态');
    if (sender.tab?.id && isAppUrl(sender.tab.url, targetUrl)) lastLiveAppTabId = sender.tab.id;
    let targetWaTabId = current.waTabId;
    if (!targetWaTabId && current.autoFollow !== false) {
      const waTabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }).catch(() => []);
      if (waTabs?.[0]?.id) targetWaTabId = waTabs[0].id;
    }
    if ((current.enabled || current.autoFollow !== false) && targetWaTabId) {
      try {
        const result = await messageTab(targetWaTabId, { type: 'CHECK_COLLECT' }, 5000);
        if (!result?.ok || !result.enabled) {
          await statusError('采集器尚未运行，请刷新 WhatsApp 后重新开始当前会话');
        } else {
          await chrome.storage.local.set({
            enabled: true,
            waTabId: targetWaTabId,
            lastCheckedAt: new Date().toISOString(),
            lastError: '',
          });
        }
      } catch { await statusError('WhatsApp 采集器未响应，请刷新 WhatsApp；恢复后会继续检查'); }
    }
    const latest = await state();
    return { ok: true, health: { ...latest, version: chrome.runtime.getManifest().version } };
  }
  if (message.type === 'COLLECT_CHECKED' && (isBoundWaTab || isAnyWaTab)) {
    await chrome.storage.local.set({
      lastCheckedAt: new Date().toISOString(),
      lastError: '',
      lastWarning: message.warning || '',
      engine: message.engine || current.engine || 'WAWebCollections',
    });
    return { ok: true };
  }
  if (message.type === 'GET_CURRENT_SETTINGS') {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs[0]?.url?.startsWith('https://web.whatsapp.com/')) return { accountLabel: current.accountLabel, customerCode: '' };
    const preview = await messageTab(tabs[0].id, { type: 'GET_CURRENT' }, 5000).catch(() => null);
    const mappings = (await chrome.storage.local.get('customerMappings')).customerMappings || {};
    const key = `${normalize(current.accountLabel)}|${normalize(preview?.snapshot?.conversationName)}`;
    return { accountLabel: current.accountLabel, customerCode: mappings[key] || '' };
  }
  if (message.type === 'OPEN_APP') { await chrome.tabs.create({ url: targetUrl }); return { ok: true }; }
  if (message.type === 'OPEN_DOCK') {
    const waTabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
    const tab = waTabs.find(item => item.active) || waTabs.find(item => item.id === current.waTabId) || waTabs[0];
    if (!tab?.id) {
      const created = await chrome.tabs.create({ url: 'https://web.whatsapp.com/' });
      pendingDockTabId = created.id;
      return { ok: true };
    }
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId && chrome.windows?.update) await chrome.windows.update(tab.windowId, { focused: true });
    try { return await messageTab(tab.id, { type: 'OPEN_DOCK' }); }
    catch { throw new Error('请刷新 WhatsApp 页面后，再点击打开侧栏'); }
  }
  if (message.type === 'OPEN_SIDEPANEL') {
    const sep = targetUrl.includes('?') ? '&' : '?';
    const sideUrl = `${targetUrl}${sep}mode=sidepanel`;
    if (chrome.windows?.create) {
      await chrome.windows.create({ url: sideUrl, type: 'popup', width: 520, height: 920 });
    } else {
      await chrome.tabs.create({ url: sideUrl });
    }
    return { ok: true };
  }
  if (message.type === 'STOP') {
    await chrome.storage.local.set({ enabled: false, autoFollow: false, lastError: '' });
    if (current.waTabId) await messageTab(current.waTabId, { type: 'STOP_COLLECT' }).catch(() => {});
    await chrome.action.setBadgeText({ text: '' });
    return { ok: true };
  }
  if (message.type === 'START') {
    await appTab(current);
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) throw new Error('请在 WhatsApp 聊天标签页打开扩展并点击开始');
    const preview = await messageTab(tab.id, { type: 'GET_CURRENT' });
    if (!preview?.ok) throw new Error(preview?.error || '请刷新 WhatsApp 后重试');
    const accountLabel = String(message.accountLabel || '默认账号').trim();
    const customerCode = String(message.customerCode || '').trim();
    if (accountLabel.length > 100 || customerCode.length > 100 || /[|]/.test(accountLabel + customerCode)) {
      throw new Error('账号标识和客户编号最多100字，不能含 |');
    }
    const boundTitle = preview.snapshot.conversationName;
    const identity = `${normalize(accountLabel)}|${customerCode ? 'code' : 'name'}:${normalize(customerCode || boundTitle)}`;
    const sessionKey = `wa-${await hash(identity)}`;
    if (current.enabled && current.waTabId) {
      await messageTab(current.waTabId, { type: 'STOP_COLLECT' }).catch(() => {});
    }
    const mappings = (await chrome.storage.local.get('customerMappings')).customerMappings || {};
    mappings[`${normalize(accountLabel)}|${normalize(boundTitle)}`] = customerCode;
    const customerMappings = Object.fromEntries(Object.entries(mappings).slice(-100));
    const stats = (await chrome.storage.local.get(`stats-${sessionKey}`))[`stats-${sessionKey}`] || {};
    await chrome.storage.local.set({ enabled: true, sessionKey, boundTitle, waTabId: tab.id,
      accountLabel, customerCode, customerMappings, lastError: '', lastSyncAt: stats.lastSyncAt || '',
      lastCount: stats.messageCount || 0, lastRevision: stats.revision || 0,
      lastNewCount: 0, lastEditedCount: 0, lastNotice: '', lastCheckedAt: '' });
    const result = await messageTab(tab.id, {
      type: 'START_COLLECT', sessionKey, title: boundTitle, accountLabel, customerCode,
    }, 30000);
    if (!result?.ok) throw new Error(result?.error || '本次同步失败，采集将继续重试');
    return result;
  }
  if (message.type === 'SYNC') {
    if (!current.enabled || !current.waTabId) throw new Error('请先开始采集当前会话');
    return messageTab(current.waTabId, { type: 'SYNC_NOW' }, 30000);
  }
  if (message.type === 'CHAT_CHANGED' && isBoundWaTab) {
    await chrome.storage.local.set({ enabled: false });
    return statusError('会话已切换，采集已暂停，请重新点击开始');
  }
  if (message.type === 'COLLECT_ERROR' && isBoundWaTab) return statusError(message.error || '采集失败');
  if (message.type === 'AUTO_CAPTURE' && isAnyWaTab) {
    if (current.autoFollow === false) return { ok: true, skipped: true };
    const snap = message.snapshot;
    if (!snap?.conversationName || !Array.isArray(snap.messages) || !snap.messages.length) {
      return { ok: true, skipped: true };
    }
    await ensureAppTab(current).catch(() => {});
    const accountLabel = current.accountLabel || '默认账号';
    const mappings = (await chrome.storage.local.get('customerMappings')).customerMappings || {};
    const mappedCode = mappings[`${normalize(accountLabel)}|${normalize(snap.conversationName)}`] || '';
    const rawId = snap.chatId || snap.conversationName;
    const identity = `${normalize(accountLabel)}|${snap.chatId ? 'jid' : 'name'}:${normalize(rawId)}`;
    const sessionKey = `wa-${await hash(identity)}`;
    await chrome.storage.local.set({
      enabled: true,
      sessionKey,
      boundTitle: snap.conversationName,
      waTabId: sender.tab.id,
      customerCode: mappedCode,
      engine: snap.engine || 'WAWebCollections',
      lastCheckedAt: new Date().toISOString(),
      lastError: '',
    });
    return handle({
      type: 'CAPTURE',
      verify: Boolean(message.verify),
      payload: {
        schemaVersion: 2,
        source: 'whatsapp-web',
        conversationKey: sessionKey,
        conversationName: snap.conversationName,
        accountLabel,
        customerCode: mappedCode,
        remoteJid: snap.chatId || '',
        isGroup: Boolean(snap.isGroup) || String(snap.chatId || '').endsWith('@g.us'),
        capturedAt: new Date().toISOString(),
        messages: snap.messages,
      },
    }, { ...sender, tab: { ...sender.tab, id: sender.tab.id } });
  }
  if (message.type === 'CAPTURE') {
    if (!current.enabled || !isBoundWaTab) throw new Error('当前标签页没有采集授权');
    if (message.payload?.conversationKey !== current.sessionKey || message.payload?.conversationName !== current.boundTitle) {
      throw new Error('会话已变化，请重新开始采集');
    }
    const cacheKey = `seen-${current.sessionKey}`;
    const cache = (await chrome.storage.local.get(cacheKey))[cacheKey] || [];
    const seen = new Map(cache);
    const signatures = await Promise.all(message.payload.messages.map(async item =>
      [item.id, await hash(item.text.replace(/\r\n/g, '\n').replace(/\u200b/g, '').trim())]));
    const unchanged = signatures.every(([id, value]) => seen.get(id) === value);
    if (unchanged && !message.verify) {
      await chrome.storage.local.set({ lastCheckedAt: new Date().toISOString(), lastError: '',
        lastNewCount: 0, lastEditedCount: 0, lastNotice: '无新增或修改，已跳过上传和 AI 分析' });
      await chrome.action.setBadgeText({ text: 'ON' });
      return { ok: true, duplicate: true, newCount: 0, editedCount: 0 };
    }
    const target = await appTab(current);
    const result = await sendToAppTabWithHeal(target.id, { type: 'APP_INGEST', payload: {
      ...message.payload, schemaVersion: 2, accountLabel: current.accountLabel, customerCode: current.customerCode,
    } }, 22000);
    if (!result?.ok) throw new Error(result?.error || '原文上传失败，请刷新沟通台');
    lastLiveAppTabId = target.id;
    void refreshAppTabs(current, target.id);
    for (const [id, value] of signatures) { seen.delete(id); seen.set(id, value); }
    await chrome.storage.local.set({ [cacheKey]: [...seen.entries()].slice(-2000),
      [`stats-${current.sessionKey}`]: { messageCount: result.messageCount || message.payload.messages.length,
        revision: result.revision || 0, lastSyncAt: new Date().toISOString() },
      lastSyncAt: new Date().toISOString(), lastCheckedAt: new Date().toISOString(),
      lastCount: result.messageCount ?? message.payload.messages.length,
      lastNewCount: result.newCount || 0, lastEditedCount: result.editedCount || 0,
      lastRevision: result.revision || 0, lastError: '',
      lastNotice: result.duplicate ? '服务端已存在相同内容，跳过重复分析'
        : `新增收录 ${result.newCount || 0} 条，修改 ${result.editedCount || 0} 条`,
    });
    const cacheKeys = (await chrome.storage.local.get('seenKeys')).seenKeys || [];
    const ordered = [...cacheKeys.filter(key => key !== cacheKey), cacheKey];
    if (ordered.length > 20) await chrome.storage.local.remove(
      ordered.slice(0, -20).flatMap(key => [key, key.replace(/^seen-/, 'stats-')]));
    await chrome.storage.local.set({ seenKeys: ordered.slice(-20) });
    await chrome.action.setBadgeText({ text: 'ON' });
    await chrome.action.setBadgeBackgroundColor({ color: '#047857' });
    return result;
  }
  return { ok: false, error: '不支持的操作' };
}
let uploads = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const run = () => handle(message, sender);
  // Serialize uploads so two overlapping windows cannot overwrite the local acknowledgment cache.
  const task = message.type === 'CAPTURE' ? (uploads = uploads.then(run, run)) : run();
  task.then(respond).catch(error => {
    statusError(error instanceof Error ? error.message : '扩展操作失败').then(respond);
  });
  return true;
});
