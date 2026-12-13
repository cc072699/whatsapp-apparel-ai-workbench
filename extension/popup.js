const element = id => document.getElementById(id);
let initialized = false;
let busy = false;
let checking = false;
function feedback(text, error = false) {
  element('feedback').textContent = text;
  element('feedback').dataset.error = String(error);
  element('feedback').hidden = !text;
}
async function send(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result || result.ok === false) throw new Error(result?.error || '操作未完成，请刷新 WhatsApp 后重试');
  return result;
}
function time(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '尚未同步';
}
async function render() {
  if (checking || busy) return;
  checking = true;
  try {
    const state = await send({ type: 'GET_STATUS' });
    const following = state.autoFollow !== false;
    element('auto_follow').checked = following;
    if (!initialized) {
      element('app_url').value = state.customAppUrl || '';
      element('account').value = state.accountLabel || '默认账号';
      initialized = true;
    }
    element('app_link').href = state.appUrl;
    const stale = state.enabled && (!state.lastCheckedAt || Date.now() - Date.parse(state.lastCheckedAt) > 45000);
    element('indicator').dataset.state = state.lastError || stale ? 'warning' : state.enabled ? 'live' : '';
    element('state').textContent = state.lastError ? '连接待恢复' : stale ? '等待采集器响应'
      : state.enabled ? (following ? '自动同步中' : '当前会话同步中') : following ? '等待选择会话' : '同步已暂停';
    element('conversation').textContent = state.boundTitle || '请在 WhatsApp 中打开客户会话';
    element('detail').textContent = state.lastError || (stale ? '请刷新 WhatsApp 和本地工作台后重试'
      : state.lastWarning || `最近同步 ${time(state.lastSyncAt)} · 已收录 ${state.lastCount || 0} 条`);
    element('sync').disabled = !state.enabled;
  } finally { checking = false; }
}
async function act(callback) {
  if (busy) return;
  busy = true;
  document.querySelectorAll('button').forEach(button => { button.disabled = true; });
  element('auto_follow').disabled = true;
  feedback('');
  try { await callback(); }
  catch (error) { feedback(error.message || '操作失败，请重试', true); }
  finally {
    busy = false;
    document.querySelectorAll('button').forEach(button => { button.disabled = false; });
    element('auto_follow').disabled = false;
    await render().catch(() => feedback('扩展连接已断开，请重新打开弹窗', true));
  }
}
function connectionUrl() {
  const raw = element('app_url').value.trim();
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { throw new Error('请填写完整的工作台地址（如 http://127.0.0.1:3100/）'); }
  const isLocal = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if ((!isLocal && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error('本地地址请使用 http://127.0.0.1 或 http://localhost，线上地址请使用 https://');
  }
  return url.href;
}
element('version').textContent = `v${chrome.runtime.getManifest().version}`;
element('auto_follow').addEventListener('change', () => act(async () => {
  await send({ type: 'SET_AUTO_FOLLOW', autoFollow: element('auto_follow').checked });
}));
element('save_settings').addEventListener('click', () => act(async () => {
  await send({ type: 'SET_AUTO_FOLLOW', autoFollow: element('auto_follow').checked, customAppUrl: connectionUrl() });
  feedback('连接地址已保存，请保持工作台页面打开。');
}));
element('open_dock').addEventListener('click', () => act(async () => {
  await send({ type: 'OPEN_DOCK' });
  window.close();
}));
element('open').addEventListener('click', () => act(async () => { await send({ type: 'OPEN_APP' }); }));
element('sync').addEventListener('click', () => act(async () => {
  await send({ type: 'SYNC' });
  feedback('同步检查已完成；有新增消息时将更新后台。');
}));
element('start').addEventListener('click', () => act(async () => {
  await send({ type: 'START', accountLabel: element('account').value.trim() || '默认账号',
    customerCode: element('customer').value.trim() });
  feedback('当前会话已按填写的标识开始归档。');
}));
void render().catch(error => feedback(error.message || '读取状态失败，请重新打开弹窗', true));
setInterval(() => { void render().catch(() => {}); }, 2500);
chrome.runtime.sendMessage({ type: 'GET_CURRENT_SETTINGS' }).then(settings => {
  element('customer').value = settings.customerCode || '';
}).catch(() => {});
