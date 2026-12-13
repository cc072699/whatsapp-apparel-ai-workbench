(function () {
  'use strict';
  const STORE_CHANNEL = 'wa-feishu-main-store-v1';
  let binding = null;
  let autoFollow = false;
  let storeSnapshot = null;
  let lastAutoSignature = '';
  let lastUploaded = '';
  let lastVerifiedAt = 0;
  let running = null;
  let pending = false;
  let scheduled;
  let nextRetryAt = 0;
  let failures = 0;
  let openDock = null;
  let archiveQueue = Promise.resolve();

  // Native Dock State
  let appState = null;
  let refreshQuoteDock = null;
  let lastQuoteRulesSignature = '';
  let dockTab = 'reply'; // 'reply' | 'quote' | 'customer'
  let dockStatusEl = null;
  let dockNoticeEl = null;
  let dockAnalysisEl = null;
  let dockReplyTextarea = null;
  let dockCustomerTitleEl = null;
  let dockRecentMsgsEl = null;
  let lastRecentPreviewSig = '';
  let replyEditedByUser = false;
  let lastSyncedReplyId = '';
  let dockReplyLang = 'auto'; // 'auto' | 'zh' | 'en'
  let dockScenario = 'auto';
  let dockReplyStyle = 'friendly';
  let quoteLang = 'zh'; // 'zh' | 'en'
  const localCustomerOverrides = {};

  // Quote state in dock
  let quoteRuleId = '';
  let quoteQty = 0;
  let quoteTerm = 'FOB';
  let quoteAddons = [];
  let dockDdReport = null;
  let dockDdRunning = false;

  function deadline(promise, ms, message) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }
  const send = (message) =>
    deadline(chrome.runtime.sendMessage(message), 27000, '同步响应超时，将自动重试');

  function updateDockBadge(text, ok = true) {
    if (!dockStatusEl) return;
    const nextColor = ok ? '#34d399' : '#fbbf24';
    if (dockStatusEl.textContent !== text) dockStatusEl.textContent = text;
    if (dockStatusEl.style.color !== nextColor) dockStatusEl.style.color = nextColor;
  }

  function showDockNotice(text) {
    if (!dockNoticeEl) return;
    dockNoticeEl.textContent = text;
    dockNoticeEl.style.display = text ? 'block' : 'none';
    if (text) {
      setTimeout(() => {
        if (dockNoticeEl && dockNoticeEl.textContent === text) {
          dockNoticeEl.style.display = 'none';
        }
      }, 3500);
    }
  }

  function currentBestSnapshot() {
    let domSnap = null;
    try {
      domSnap = WaCollector.collect(document);
    } catch {
      domSnap = null;
    }
    if (
      storeSnapshot &&
      storeSnapshot.conversationName &&
      Array.isArray(storeSnapshot.messages) &&
      storeSnapshot.messages.length
    ) {
      if (!domSnap) return storeSnapshot;
      if (domSnap.conversationName !== storeSnapshot.conversationName) {
        return domSnap;
      }
      // The store keeps WhatsApp's own order. Only DOM messages that follow the last message the
      // store already knows are appended, so scrolled-back history can never land at the tail.
      const merged = [...storeSnapshot.messages];
      const knownIds = new Set(merged.map((m) => m.id));
      const knownTexts = merged.map((m) => String(m.text || '').trim());
      const domMessages = domSnap.messages || [];
      let lastKnown = -1;
      domMessages.forEach((dm, i) => {
        if (knownIds.has(dm.id) || knownTexts.slice(-60).includes(String(dm.text || '').trim())) lastKnown = i;
      });
      if (lastKnown >= 0) {
        for (const dm of domMessages.slice(lastKnown + 1)) {
          if (!knownIds.has(dm.id)) {
            merged.push(dm);
            knownIds.add(dm.id);
          }
        }
      }
      return {
        ...storeSnapshot,
        messages: merged.slice(-200),
      };
    }
    if (domSnap) return domSnap;
    return WaCollector.collect(document);
  }

  function fillComposerFallback(text) {
    const content = String(text || '').trim();
    if (!content) return { ok: false, error: '回复内容为空' };
    if (typeof document.querySelector !== 'function') return { ok: false, error: 'DOM 不可用' };
    const editor =
      document.querySelector('#main footer [contenteditable="true"][role="textbox"]') ||
      document.querySelector('#main footer [contenteditable="true"]');
    if (!editor) return { ok: false, error: '请先在左侧点开一个 WhatsApp 客户聊天窗口' };
    editor.focus();
    try {
      const selection = window.getSelection ? window.getSelection() : null;
      if (selection && document.createRange) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch {
      // ignore selection error
    }
    const inserted =
      typeof document.execCommand === 'function'
        ? document.execCommand('insertText', false, content)
        : false;
    if (!inserted) {
      editor.textContent = content;
      if (typeof InputEvent === 'function') {
        editor.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: content }),
        );
      }
    }
    return { ok: true };
  }

  async function runAutoCapture(snap, force = false) {
    if ((!autoFollow && !force) || !snap?.conversationName || !snap?.messages?.length) return;
    renderRecentMessagesPreview(snap);
    const sig = `${snap.chatId || snap.conversationName}::${WaCollector.fingerprint(snap)}`;
    if (!force && sig === lastAutoSignature) return;
    replyEditedByUser = false;
    if (dockAnalysisEl) {
      dockAnalysisEl.textContent = buildInstantSmartAnalysis(snap);
    }
    if (dockReplyTextarea) {
      dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
    }
    try {
      updateDockBadge(`正在同步：${snap.conversationName}`, true);
      if (dockCustomerTitleEl) {
        const nextTitle = `${snap.conversationName} (${snap.messages.length}条消息)`;
        if (dockCustomerTitleEl.textContent !== nextTitle) {
          dockCustomerTitleEl.textContent = nextTitle;
        }
      }
      const res = await send({ type: 'AUTO_CAPTURE', verify: force, snapshot: snap });
      if (res?.ok) {
        lastAutoSignature = sig;
        if (binding && binding.title !== snap.conversationName) {
          binding = null;
        }
        updateDockBadge(`已同步本地工作台：${snap.conversationName} (共${snap.messages.length}条)`, true);
      } else if (res?.error) {
        updateDockBadge(res.error, false);
      }
    } catch {
      updateDockBadge(`等待本地工作台连接：${snap.conversationName}`, false);
    }
  }

  async function capture(force = false) {
    if (!binding) {
      if (autoFollow) {
        try {
          const snap = currentBestSnapshot();
          await runAutoCapture(snap, force);
        } catch {
          // ignore when no chat is open yet
        }
      }
      return { ok: true, skipped: true };
    }
    if (running) {
      pending = true;
      return running;
    }
    if (!force && Date.now() < nextRetryAt) return { ok: true, retrying: true };
    const currentBinding = binding;
    running = (async () => {
      try {
        const snapshot = currentBestSnapshot();
        if (snapshot.conversationName !== currentBinding.title) {
          if (autoFollow) {
            binding = null;
            await runAutoCapture(snapshot, true);
            return { ok: true, switched: true };
          }
          binding = null;
          await send({ type: 'CHAT_CHANGED' });
          return { ok: false, error: '已切换聊天，请为当前客户点击“开始当前会话”' };
        }
        await deadline(
          chrome.runtime.sendMessage({
            type: 'COLLECT_CHECKED',
            warning: snapshot.warning,
            engine: snapshot.engine || 'DOM',
          }),
          5000,
          '状态上报超时',
        );
        const signature = WaCollector.fingerprint(snapshot);
        const verify = force || Date.now() - lastVerifiedAt > 60000;
        if (!verify && signature === lastUploaded) return { ok: true, duplicate: true };
        const result = await send({
          type: 'CAPTURE',
          verify,
          payload: {
            schemaVersion: 2,
            source: 'whatsapp-web',
            conversationKey: currentBinding.sessionKey,
            conversationName: currentBinding.title,
            accountLabel: currentBinding.accountLabel,
            customerCode: currentBinding.customerCode,
            remoteJid: snapshot.chatId || '',
            isGroup: Boolean(snapshot.isGroup)
              || String(snapshot.chatId || '').endsWith('@g.us'),
            capturedAt: new Date().toISOString(),
            messages: snapshot.messages,
          },
        });
        if (!result?.ok) throw new Error(result?.error || '同步失败，将自动重试');
        if (binding !== currentBinding) return result;
        lastUploaded = signature;
        lastVerifiedAt = Date.now();
        nextRetryAt = 0;
        failures = 0;
        renderRecentMessagesPreview(snapshot);
        replyEditedByUser = false;
        if (dockAnalysisEl) {
          dockAnalysisEl.textContent = buildInstantSmartAnalysis(snapshot);
        }
        if (dockReplyTextarea) {
          dockReplyTextarea.value = buildInstantSmartReply(snapshot, detectTargetLang(snapshot));
        }
        updateDockBadge(`已同步：${currentBinding.title}`, true);
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : '采集失败，将自动重试';
        failures += 1;
        lastVerifiedAt = 0;
        nextRetryAt = Date.now() + Math.min(30000, 2000 * 2 ** Math.min(failures, 4));
        await deadline(
          chrome.runtime.sendMessage({ type: 'COLLECT_ERROR', error: message }),
          3000,
          '状态上报超时',
        ).catch(() => {});
        return { ok: false, error: message };
      }
    })();
    try {
      return await running;
    } finally {
      running = null;
      if (pending && binding) {
        pending = false;
        clearTimeout(scheduled);
        scheduled = setTimeout(
          () => {
            scheduled = null;
            void capture();
          },
          Math.max(300, nextRetryAt - Date.now()),
        );
      }
    }
  }

  function schedule() {
    if ((!binding && !autoFollow) || scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      void capture();
    }, 800);
  }

  function detectTargetLang(snap) {
    if (dockReplyLang === 'zh' || dockReplyLang === 'en') return dockReplyLang;
    const msgs = snap?.messages || [];
    const recentSample = msgs
      .slice(-6)
      .map((m) => String(m.text || ''))
      .join('\n');
    const sample = recentSample || String(msgs.at(-1)?.text || '');
    return /[\u4e00-\u9fa5]/u.test(sample) ? 'zh' : 'en';
  }

  function getLatestCustomerFocus(snap) {
    const msgs = snap?.messages || [];
    let lastOutIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (msgs[i].direction === 'out') {
        lastOutIdx = i;
        break;
      }
    }
    const afterLastOut = lastOutIdx >= 0 ? msgs.slice(lastOutIdx + 1) : [];
    const substantiveAfterOut = afterLastOut.filter(
      (m) => !/^(?:你好|您好|在吗|在不在|请回复|hello|hi|hey|ok|1|\?+|？+)$/iu.test(String(m.text || '').trim()),
    );
    if (substantiveAfterOut.length > 0) {
      return substantiveAfterOut.map((m) => m.text).join('；');
    }
    if (afterLastOut.length > 0) {
      const prevIn = msgs
        .slice(0, lastOutIdx)
        .filter((m) => m.direction !== 'out')
        .slice(-3);
      return [...prevIn, ...afterLastOut].map((m) => m.text).join('；');
    }
    return msgs
      .filter((m) => m.direction !== 'out')
      .slice(-3)
      .map((m) => m.text)
      .join('；');
  }

  function buildInstantSmartAnalysis(snap) {
    const focus = getLatestCustomerFocus(snap);
    return focus ? `最新客户消息：${focus.slice(0, 240)}\n等待飞书云端结合已确认的企业规则生成分析。` : '等待客户消息…';
  }

  function buildInstantSmartReply(snap, lang) {
    if (!getLatestCustomerFocus(snap)) return '';
    return lang === 'en'
      ? 'Thank you for your message. I will check the relevant details before confirming.'
      : '您好，已收到您的问题。我先核实相关信息，再向您确认。';
  }

  function renderRecentMessagesPreview(snapOverride) {
    if (!dockRecentMsgsEl) return;
    let snap = snapOverride;
    if (!snap) {
      try {
        snap = currentBestSnapshot();
      } catch {
        snap = storeSnapshot;
      }
    }
    if (!snap?.messages?.length) {
      dockRecentMsgsEl.textContent = '请在左侧点击一个 WhatsApp 聊天窗口';
      return;
    }
    const recent = snap.messages.slice(-4);
    const previewSig = `${snap.conversationName}::${recent.map((m) => `${m.id}:${m.text}`).join('|')}`;
    if (previewSig === lastRecentPreviewSig && dockRecentMsgsEl.innerHTML) return;
    lastRecentPreviewSig = previewSig;
    dockRecentMsgsEl.innerHTML = recent
      .map((m) => {
        const who = m.direction === 'out' ? '我方' : snap.conversationName;
        const safeText = String(m.text || '')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        return `<div style="margin-bottom:3px;line-height:1.4;"><span style="color:${
          m.direction === 'out' ? '#2563eb' : '#059669'
        };font-weight:600;">[${who}]</span> ${safeText}</div>`;
      })
      .join('');
  }

  function autoMatchQuoteFromLatestChat() {
    let snap = null;
    try {
      snap = currentBestSnapshot();
    } catch {
      snap = storeSnapshot;
    }
    const tail = (snap?.messages || []).slice(-6).map((m) => m.text).join('\n');
    if (!tail) return false;
    const rules = globalThis.WA_QUOTE_ENGINE.availableQuoteRules(
      appState?.workspace?.quoteRules || [], appState?.workspace?.knowledgeMode);
    const matched = globalThis.WA_QUOTE_ENGINE.matchQuoteRule(rules, tail);
    if (matched) {
      quoteRuleId = matched.id; quoteAddons = [];
      quoteTerm = (matched.allowedTradeTerms || ['EXW'])[0];
    }
    const qtyMatch = /(\d{2,6})\s*(?:件|pcs|pieces|套|起)/iu.exec(tail);
    if (qtyMatch) {
      quoteQty = Math.max(1, Number(qtyMatch[1]));
    }
    const targetLang = detectTargetLang(snap);
    quoteLang = targetLang;
    return Boolean(matched || qtyMatch);
  }

  function extractLatestCustomerFromSnap(snap, existing) {
    const convName = snap?.conversationName || appState?.selected?.conversationName || '当前客户';
    const msgs = snap?.messages || [];
    const recentMsgs = msgs.slice(-8);
    const recentText = [...recentMsgs].reverse().map((m) => m.text).join('\n');
    const fullText = msgs.map((m) => m.text).join('\n');

    let category = existing?.category && existing.category !== '待确认' ? existing.category : '服装定制';
    if (/卫衣|hoodie|sweatshirt|抓绒/iu.test(recentText)) category = '380g重磅抓绒连帽卫衣定制';
    else if (/冲锋衣|夹克|jacket/iu.test(recentText)) category = '户外功能性冲锋衣/夹克';
    else if (/t恤|t[-\s]?shirt|tee/iu.test(recentText)) category = '纯棉重磅圆领T恤定制';
    else if (/卫衣|hoodie|sweatshirt/iu.test(fullText)) category = '380g重磅抓绒连帽卫衣定制';
    else if (/t恤|t[-\s]?shirt|tee/iu.test(fullText)) category = '纯棉重磅圆领T恤定制';

    const recentQtyMatch = /(\d{2,6})\s*(?:件|套|pcs|pieces|起)/iu.exec(recentText);
    const fullQtyMatch = /(\d{2,6})\s*(?:件|套|pcs|pieces|起)/iu.exec(fullText);
    const targetQty = recentQtyMatch
      ? Number(recentQtyMatch[1])
      : fullQtyMatch
        ? Number(fullQtyMatch[1])
        : existing?.targetQty || 0;

    const specs = [];
    if (/logo|刺绣|印花|直喷/iu.test(recentText)) specs.push('含公司Logo定制');
    if (/卫衣|hoodie/iu.test(recentText)) specs.push('380g重磅抓绒');
    else if (/纯棉|cotton/iu.test(recentText || fullText)) specs.push('100%纯棉');
    const gsmMatch = /(\d{3})\s*(?:g|gsm|克)/iu.exec(recentText || fullText);
    if (gsmMatch) specs.push(`${gsmMatch[1]}g克重`);
    if (/刺绣|embroidery/iu.test(recentText || fullText)) specs.push('高密度刺绣');
    if (/直喷|印花|print/iu.test(recentText || fullText)) specs.push('数码直喷/印花');

    let stage = existing?.stage || 'quotation';
    if (/价格|多少钱|报价|工期|承接|price|quote|lead\s*time/iu.test(recentText)) stage = 'quotation';
    else if (/样衣|打样|sample/iu.test(recentText)) stage = 'sampling';

    const lastInMsgs = recentMsgs.filter((m) => m.direction !== 'out').slice(-3);
    const coreDemand =
      lastInMsgs.map((m) => m.text).join('；').slice(0, 140) ||
      existing?.coreDemand ||
      '咨询定制产品报价与交期';

    const override = localCustomerOverrides[convName] || {};
    return {
      id: existing?.id || `cust-${convName}`,
      conversationKey:
        appState?.selected?.conversationName === convName
          ? appState.selected.conversationKey
          : convName,
      customerName: override.customerName || existing?.customerName || convName,
      company: override.company || (existing?.company && existing.company !== '待确认' ? existing.company : '待确认'),
      country: override.country || (existing?.country && existing.country !== '待确认' ? existing.country : /[\u4e00-\u9fa5]/u.test(recentText) ? '中国/华语区' : '海外客户'),
      contactHandle: existing?.contactHandle || convName,
      category: override.category || category,
      targetQty: override.targetQty ?? targetQty,
      targetPrice: override.targetPrice || (existing?.targetPrice && existing.targetPrice !== '待确认' ? existing.targetPrice : '待报价核算'),
      tradeTerm: override.tradeTerm || existing?.tradeTerm || 'FOB',
      stage: override.stage || stage,
      priority: targetQty >= 500 ? 'high' : 'medium',
      specSummary: override.specSummary || (specs.length ? specs.join(' · ') : existing?.specSummary || '待确认具体规格'),
      coreDemand: override.coreDemand || coreDemand,
      missingPoints: '待确认具体规格、数量与交期',
      quoteNeeded: true,
      nextAction:
        override.nextAction ||
        (targetQty > 0
          ? `发送 ${targetQty} 件【${category}】阶梯报价与大货工期说明`
          : `确认【${category}】具体数量、工艺与贸易条款后再报价`),
      bitableSyncStatus: override.bitableSyncStatus || existing?.bitableSyncStatus || 'unsynced',
      bitableRecordId: existing?.bitableRecordId || '',
      lastSyncedAt: override.lastSyncedAt || existing?.lastSyncedAt || '',
      updatedAt: new Date().toISOString(),
      notes: override.notes || existing?.notes || '',
    };
  }

  function syncDockDataFromAppState() {
    if (!appState) return;
    const signature = JSON.stringify([appState.workspace?.knowledgeMode, appState.workspace?.quoteRules]);
    if (signature !== lastQuoteRulesSignature) {
      lastQuoteRulesSignature = signature;
      refreshQuoteDock?.();
    }
    let selected = appState.selected;
    let streaming =
      appState.streaming && selected && appState.streaming.id === selected.id
        ? appState.streaming
        : null;
    let snap = null;
    try {
      snap = currentBestSnapshot();
    } catch {
      snap = storeSnapshot;
    }
    const sameConversation = selected && snap && selected.conversationName === snap.conversationName;
    if (!sameConversation) { selected = null; streaming = null; }
    const localLast = snap?.messages?.at(-1)?.text?.trim() || '';
    const sameTail = !localLast || selected?.lastMessage?.trim() === localLast.slice(0, 160).trim();
    const localMsgCount = snap?.messages?.length || 0;
    const cloudCaughtUp =
      (Boolean(streaming) && sameTail) ||
      (selected && sameTail &&
        selected.status === 'completed' &&
        Number(selected.messageCount || 0) >= localMsgCount);

    if (selected && dockCustomerTitleEl) {
      const statusLabel =
        selected.status === 'processing' || selected.status === 'pending'
          ? 'AI生成中…'
          : '飞书云端已就绪';
      const modeLabel = appState.workspace?.knowledgeMode === 'demo' ? ' · MOCK演示' : '';
      const nextHeader = `${selected.conversationName} · V${selected.revision} (${statusLabel})${modeLabel}`;
      if (dockCustomerTitleEl.textContent !== nextHeader) {
        dockCustomerTitleEl.textContent = nextHeader;
      }
    }
    const analysisText = streaming?.analysis || selected?.summary || '';
    const replyText = streaming?.reply || selected?.replyText || '';
    if (dockAnalysisEl) {
      if (cloudCaughtUp && analysisText) {
        dockAnalysisEl.textContent = analysisText;
      } else if (snap?.messages?.length) {
        dockAnalysisEl.textContent = buildInstantSmartAnalysis(snap);
      }
    }
    if (dockReplyTextarea && (!replyEditedByUser || lastSyncedReplyId !== selected?.id)) {
      if (cloudCaughtUp && replyText) {
        const desiredLang = detectTargetLang(snap);
        const hasChineseInReply = /[\u4e00-\u9fa5]{4,}/u.test(replyText);
        if (desiredLang === 'zh' && !hasChineseInReply) {
          dockReplyTextarea.value = buildInstantSmartReply(snap, 'zh');
        } else if (desiredLang === 'en' && hasChineseInReply && dockReplyLang === 'en') {
          dockReplyTextarea.value = buildInstantSmartReply(snap, 'en');
        } else {
          dockReplyTextarea.value = replyText;
        }
        lastSyncedReplyId = selected?.id || '';
      } else if (snap?.messages?.length && !replyEditedByUser) {
        dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
      }
    }
  }

  function computeQuickQuote(customerName) {
    const rules = globalThis.WA_QUOTE_ENGINE.availableQuoteRules(
      appState?.workspace?.quoteRules || [], appState?.workspace?.knowledgeMode);
    const rule = rules.find((r) => r.id === quoteRuleId) || rules[0];
    if (rule && rule.id !== quoteRuleId) {
      quoteRuleId = rule.id; quoteAddons = [];
      quoteTerm = (rule.allowedTradeTerms || ['EXW'])[0];
    }
    if (!rule) return null;
    const calculation = globalThis.WA_QUOTE_ENGINE.calculateQuickQuote(
      rule, Number(quoteQty), quoteTerm, quoteAddons, customerName);
    return { ...calculation, rules, safeQty: calculation.quantity,
      addonLabels: calculation.selectedAddonLabels };
  }

  function mountSideDock() {
    if (typeof document.createElement !== 'function' || !document.body?.appendChild) return;
    if (document.getElementById('wa-feishu-side-dock')) return;

    const root = document.createElement('div');
    root.id = 'wa-feishu-side-dock';
    root.style.cssText =
      'position:fixed;top:0;right:0;height:100vh;z-index:99999;display:flex;align-items:stretch;pointer-events:none;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.style.cssText =
      'pointer-events:auto;align-self:center;background:#0f172a;color:#fff;border:1px solid #334155;border-right:none;border-radius:8px 0 0 8px;padding:14px 8px;cursor:pointer;writing-mode:vertical-rl;font-size:12px;font-weight:600;letter-spacing:2px;box-shadow:-2px 4px 12px rgba(0,0,0,0.2);';
    tabBtn.textContent = '飞书外贸台';

    const drawer = document.createElement('div');
    drawer.style.cssText =
      'pointer-events:auto;width:410px;height:100vh;background:#ffffff;border-left:1px solid #cbd5e1;display:none;flex-direction:column;box-shadow:-4px 0 20px rgba(15,23,42,0.12);color:#0f172a;font-size:12px;';

    // 1. 顶部深色系统栏
    const header = document.createElement('div');
    header.style.cssText =
      'height:42px;padding:0 12px;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;';
    const statusSpan = document.createElement('span');
    statusSpan.textContent = '内存引擎已就绪 · 自动跟随会话';
    statusSpan.style.cssText =
      'font-size:11px;font-weight:500;color:#34d399;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;';
    dockStatusEl = statusSpan;

    const headerBtns = document.createElement('div');
    headerBtns.style.cssText = 'display:flex;align-items:center;gap:6px;';
    const btnStyle =
      'background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:3px 8px;font-size:11px;cursor:pointer;';

    const syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.textContent = '同步';
    syncBtn.style.cssText = btnStyle;
    syncBtn.addEventListener('click', () => {
      window.postMessage({ channel: STORE_CHANNEL, type: 'WA_STORE_POLL', force: true }, window.location.origin);
      setTimeout(() => {
        try {
          const snap = currentBestSnapshot();
          renderRecentMessagesPreview(snap);
          replyEditedByUser = false;
          if (dockReplyTextarea) {
            dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
          }
          void runAutoCapture(snap, true);
          showDockNotice(`已读取最新 ${snap.messages.length} 条聊天记录并同步飞书云端`);
        } catch (e) {
          showDockNotice(e instanceof Error ? e.message : '请先点开一个客户聊天');
        }
      }, 120);
    });

    const openFullBtn = document.createElement('button');
    openFullBtn.type = 'button';
    openFullBtn.textContent = '完整后台';
    openFullBtn.style.cssText = btnStyle;
    openFullBtn.addEventListener('click', () => {
      void chrome.runtime.sendMessage({ type: 'OPEN_APP' });
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '收起';
    closeBtn.style.cssText =
      'background:#2563eb;color:#fff;border:none;border-radius:4px;padding:3px 9px;font-size:11px;cursor:pointer;';

    headerBtns.appendChild(syncBtn);
    headerBtns.appendChild(openFullBtn);
    headerBtns.appendChild(closeBtn);
    header.appendChild(statusSpan);
    header.appendChild(headerBtns);

    // 2. 当前客户状态与三模块切换条
    const subBar = document.createElement('div');
    subBar.style.cssText =
      'padding:8px 12px;background:#f8fafc;border-bottom:1px solid #e2e8f0;flex-shrink:0;';
    const custTitle = document.createElement('div');
    custTitle.style.cssText =
      'font-size:12px;font-weight:600;color:#0f172a;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    custTitle.textContent = '当前客户：点击左侧任意聊天自动加载';
    dockCustomerTitleEl = custTitle;

    const tabRow = document.createElement('div');
    tabRow.style.cssText =
      'display:grid;grid-template-columns:repeat(4,1fr);gap:3px;background:#e2e8f0;padding:2px;border-radius:6px;';

    const bodyContainer = document.createElement('div');
    bodyContainer.style.cssText =
      'flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px 12px 16px;display:flex;flex-direction:column;gap:8px;';

    const noticeBar = document.createElement('div');
    noticeBar.style.cssText =
      'display:none;padding:6px 10px;background:#ecfdf5;border-bottom:1px solid #a7f3d0;color:#065f46;font-size:11px;flex-shrink:0;';
    dockNoticeEl = noticeBar;

    function renderBody() {
      bodyContainer.innerHTML = '';
      Array.from(tabRow.children).forEach((btn) => {
        const active = btn.dataset.tab === dockTab;
        btn.style.background = active ? '#ffffff' : 'transparent';
        btn.style.color = active ? '#0f172a' : '#475569';
        btn.style.fontWeight = active ? '600' : '500';
      });

      if (dockTab === 'reply') {
        // 0. 最新聊天记录实时核对卡
        const recentCard = document.createElement('div');
        recentCard.style.cssText =
          'border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;background:#ffffff;';
        const recentHeader = document.createElement('div');
        recentHeader.style.cssText =
          'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-weight:600;color:#0f172a;font-size:11px;';
        recentHeader.innerHTML = '<span>最新采集消息（实时跟随会话末尾）</span>';
        const refreshSnapBtn = document.createElement('button');
        refreshSnapBtn.type = 'button';
        refreshSnapBtn.textContent = '读取最新消息';
        refreshSnapBtn.style.cssText =
          'background:#eff6ff;border:1px solid #93c5fd;border-radius:4px;padding:2px 7px;font-size:11px;color:#1d4ed8;font-weight:600;cursor:pointer;';
        refreshSnapBtn.addEventListener('click', () => {
          window.postMessage({ channel: STORE_CHANNEL, type: 'WA_STORE_POLL', force: true }, window.location.origin);
          setTimeout(() => {
            try {
              const snap = currentBestSnapshot();
              renderRecentMessagesPreview(snap);
              replyEditedByUser = false;
              if (dockReplyTextarea) {
                dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
              }
              void runAutoCapture(snap, true);
              showDockNotice(`已读取最新末尾消息（共 ${snap.messages.length} 条）并更新话术`);
            } catch (err) {
              showDockNotice(err instanceof Error ? err.message : '读取失败');
            }
          }, 100);
        });
        recentHeader.appendChild(refreshSnapBtn);
        const recentList = document.createElement('div');
        recentList.style.cssText =
          'font-size:11px;color:#334155;max-height:76px;overflow-y:auto;background:#f8fafc;padding:6px 8px;border-radius:4px;border:1px solid #f1f5f9;';
        dockRecentMsgsEl = recentList;
        recentCard.appendChild(recentHeader);
        recentCard.appendChild(recentList);
        renderRecentMessagesPreview();

        // 0.5 中英文切换 + 阶段/语气控制栏
        const ctrlCard = document.createElement('div');
        ctrlCard.style.cssText =
          'border:1px solid #e2e8f0;border-radius:6px;padding:8px 10px;background:#f8fafc;display:flex;flex-direction:column;gap:6px;';
        const langRow = document.createElement('div');
        langRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
        const langLabel = document.createElement('span');
        langLabel.style.cssText = 'font-size:11px;font-weight:600;color:#334155;';
        langLabel.textContent = '回复语言：';
        const langBtnGroup = document.createElement('div');
        langBtnGroup.style.cssText =
          'display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#e2e8f0;padding:2px;border-radius:5px;flex:1;';
        [
          ['auto', '跟随客户'],
          ['zh', '中文回复'],
          ['en', '英文 EN'],
        ].forEach(([code, label]) => {
          const lb = document.createElement('button');
          lb.type = 'button';
          const active = dockReplyLang === code;
          lb.textContent = label;
          lb.style.cssText = `border:none;border-radius:4px;padding:4px 6px;font-size:11px;cursor:pointer;font-weight:${
            active ? '600' : '500'
          };background:${active ? '#2563eb' : 'transparent'};color:${active ? '#ffffff' : '#334155'};`;
          lb.addEventListener('click', () => {
            dockReplyLang = code;
            replyEditedByUser = true;
            let snap = null;
            try {
              snap = currentBestSnapshot();
            } catch {
              snap = storeSnapshot;
            }
            const targetLang = detectTargetLang(snap);
            renderBody();
            if (dockReplyTextarea) {
              dockReplyTextarea.value = buildInstantSmartReply(snap, targetLang);
            }
            void chrome.runtime.sendMessage({
              type: 'DOCK_ACTION',
              action: 'regenerate',
              payload: {
                replyLanguage: code,
                scenario: dockScenario,
                replyStyle: dockReplyStyle,
              },
            });
            showDockNotice(`已切换为「${label}」并同步生成对应语言话术`);
          });
          langBtnGroup.appendChild(lb);
        });
        langRow.appendChild(langLabel);
        langRow.appendChild(langBtnGroup);

        const optRow = document.createElement('div');
        optRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;';
        const scSelect = document.createElement('select');
        scSelect.style.cssText =
          'height:26px;border:1px solid #cbd5e1;border-radius:4px;padding:0 6px;font-size:11px;background:#fff;color:#0f172a;';
        [
          ['auto', '阶段：自动判断'],
          ['discovery', '阶段：需求沟通'],
          ['quotation', '阶段：询价报价'],
          ['sampling', '阶段：打样开发'],
          ['negotiation', '阶段：异议洽谈'],
          ['production', '阶段：大货生产'],
          ['aftersales', '阶段：售后质量'],
        ].forEach(([val, text]) => {
          const o = document.createElement('option');
          o.value = val;
          o.textContent = text;
          if (val === dockScenario) o.selected = true;
          scSelect.appendChild(o);
        });
        scSelect.addEventListener('change', () => {
          dockScenario = scSelect.value;
          replyEditedByUser = false;
          void chrome.runtime.sendMessage({
            type: 'DOCK_ACTION',
            action: 'regenerate',
            payload: {
              replyLanguage: dockReplyLang,
              scenario: dockScenario,
              replyStyle: dockReplyStyle,
            },
          });
          showDockNotice('已按所选洽谈阶段重新生成分析与话术');
        });

        const stSelect = document.createElement('select');
        stSelect.style.cssText =
          'height:26px;border:1px solid #cbd5e1;border-radius:4px;padding:0 6px;font-size:11px;background:#fff;color:#0f172a;';
        [
          ['friendly', '语气：自然友好'],
          ['professional', '语气：专业简洁'],
          ['advance', '语气：推进确认'],
        ].forEach(([val, text]) => {
          const o = document.createElement('option');
          o.value = val;
          o.textContent = text;
          if (val === dockReplyStyle) o.selected = true;
          stSelect.appendChild(o);
        });
        stSelect.addEventListener('change', () => {
          dockReplyStyle = stSelect.value;
          replyEditedByUser = false;
          void chrome.runtime.sendMessage({
            type: 'DOCK_ACTION',
            action: 'regenerate',
            payload: {
              replyLanguage: dockReplyLang,
              scenario: dockScenario,
              replyStyle: dockReplyStyle,
            },
          });
          showDockNotice('已按所选语气重新生成分析与话术');
        });
        optRow.appendChild(scSelect);
        optRow.appendChild(stSelect);
        ctrlCard.appendChild(langRow);
        ctrlCard.appendChild(optRow);

        // 客户意图卡片
        const analysisCard = document.createElement('div');
        analysisCard.style.cssText =
          'border:1px solid #e2e8f0;border-radius:6px;padding:10px;background:#f8fafc;';
        const analysisHeader = document.createElement('div');
        analysisHeader.style.cssText =
          'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-weight:600;color:#334155;';
        analysisHeader.innerHTML = '<span>AI 客户意图与核实要点</span>';
        const regenBtn = document.createElement('button');
        regenBtn.type = 'button';
        regenBtn.textContent = '重新生成';
        regenBtn.style.cssText =
          'background:#fff;border:1px solid #cbd5e1;border-radius:4px;padding:2px 8px;font-size:11px;cursor:pointer;color:#0f172a;';
        regenBtn.addEventListener('click', () => {
          replyEditedByUser = false;
          let snap = null;
          try {
            snap = currentBestSnapshot();
            void runAutoCapture(snap, true);
          } catch {
            snap = storeSnapshot;
          }
          if (dockReplyTextarea && snap) {
            dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
          }
          void chrome.runtime.sendMessage({
            type: 'DOCK_ACTION',
            action: 'regenerate',
            payload: {
              replyLanguage: dockReplyLang,
              scenario: dockScenario,
              replyStyle: dockReplyStyle,
            },
          });
          showDockNotice('已请求本地大模型结合飞书 Wiki 知识库重新生成分析与回复…');
        });
        analysisHeader.appendChild(regenBtn);

        const analysisContent = document.createElement('div');
        analysisContent.style.cssText =
          'font-size:12px;line-height:1.55;color:#334155;white-space:pre-wrap;max-height:125px;overflow-y:auto;';
        dockAnalysisEl = analysisContent;
        analysisCard.appendChild(analysisHeader);
        analysisCard.appendChild(analysisContent);

        // 回复草稿卡片
        const replyCard = document.createElement('div');
        replyCard.style.cssText =
          'border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#ffffff;display:flex;flex-direction:column;gap:8px;';
        const replyHeader = document.createElement('div');
        replyHeader.style.cssText = 'font-weight:600;color:#0f172a;';
        replyHeader.textContent = '建议回复话术（可直接编辑）';

        const textarea = document.createElement('textarea');
        textarea.rows = 4;
        textarea.placeholder = '正在等待大模型生成回复话术，或切换到“快速报价”一键生成报价单…';
        textarea.style.cssText =
          'width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:4px;padding:8px;font-size:12px;line-height:1.5;color:#0f172a;resize:vertical;font-family:inherit;';
        textarea.addEventListener('input', () => {
          replyEditedByUser = true;
        });
        dockReplyTextarea = textarea;

        const actionRow = document.createElement('div');
        actionRow.style.cssText = 'display:grid;grid-template-columns:1.3fr 1fr;gap:6px;';

        const fillBtn = document.createElement('button');
        fillBtn.type = 'button';
        fillBtn.textContent = '填入 WhatsApp 输入框';
        fillBtn.style.cssText =
          'background:#2563eb;color:#fff;border:none;border-radius:4px;padding:7px 10px;font-size:12px;font-weight:600;cursor:pointer;';
        fillBtn.addEventListener('click', () => {
          const text = textarea.value.trim();
          const res = fillComposerFallback(text);
          if (res.ok) {
            showDockNotice('已直接写入底部 WhatsApp 聊天输入框，按回车即可发送');
          } else {
            showDockNotice(res.error || '填入失败');
          }
        });

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.textContent = '复制回复';
        copyBtn.style.cssText =
          'background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:7px 10px;font-size:12px;cursor:pointer;';
        copyBtn.addEventListener('click', () => {
          void navigator.clipboard.writeText(textarea.value.trim());
          showDockNotice('已复制到剪贴板');
        });

        actionRow.appendChild(fillBtn);
        actionRow.appendChild(copyBtn);
        replyCard.appendChild(replyHeader);
        replyCard.appendChild(textarea);
        replyCard.appendChild(actionRow);

        bodyContainer.appendChild(recentCard);
        bodyContainer.appendChild(ctrlCard);
        bodyContainer.appendChild(analysisCard);
        bodyContainer.appendChild(replyCard);
        syncDockDataFromAppState();
        if (dockAnalysisEl && !dockAnalysisEl.textContent.trim()) {
          try {
            const snap = currentBestSnapshot();
            dockAnalysisEl.textContent = buildInstantSmartAnalysis(snap);
          } catch {
            // ignore
          }
        }
        if (dockReplyTextarea && !dockReplyTextarea.value.trim()) {
          try {
            const snap = currentBestSnapshot();
            dockReplyTextarea.value = buildInstantSmartReply(snap, detectTargetLang(snap));
          } catch {
            // ignore
          }
        }
      } else if (dockTab === 'quote') {
        const snapName =
          appState?.selected?.conversationName || storeSnapshot?.conversationName || '客户';
        const q = computeQuickQuote(snapName);
        if (!q) {
          const empty = document.createElement('p');
          empty.textContent = appState?.workspace
            ? '暂无可用报价规则。请在后台新增并启用团队规则；系统不会使用内置演示价格。'
            : '尚未从后台读取到报价规则。请打开并刷新本地工作台后重新打开侧栏。';
          bodyContainer.appendChild(empty);
          return;
        }

        const formCard = document.createElement('div');
        formCard.style.cssText =
          'border:1px solid #e2e8f0;border-radius:6px;padding:10px;background:#fff;display:flex;flex-direction:column;gap:8px;';

        // 品类选择
        const ruleLabel = document.createElement('div');
        ruleLabel.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:600;color:#334155;';
        ruleLabel.innerHTML = '<span>选择服装/产品计价规则</span>';
        const autoMatchBtn = document.createElement('button');
        autoMatchBtn.type = 'button';
        autoMatchBtn.textContent = '按最新聊天智能带入';
        autoMatchBtn.style.cssText =
          'background:#eff6ff;border:1px solid #93c5fd;border-radius:4px;padding:2px 7px;font-size:11px;color:#1d4ed8;font-weight:600;cursor:pointer;';
        autoMatchBtn.addEventListener('click', () => {
          if (autoMatchQuoteFromLatestChat()) {
            renderBody();
            showDockNotice('已带入可识别的信息，请核对规则、数量及适用条件');
          } else {
            showDockNotice('未检测到明确数量，可手动输入');
          }
        });
        ruleLabel.appendChild(autoMatchBtn);
        const ruleSelect = document.createElement('select');
        ruleSelect.style.cssText =
          'width:100%;height:30px;border:1px solid #cbd5e1;border-radius:4px;padding:0 6px;font-size:12px;';
        q.rules.forEach((r) => {
          const opt = document.createElement('option');
          opt.value = r.id;
          opt.textContent = `${r.name} (MOQ ${r.moq})`;
          if (r.id === q.rule.id) opt.selected = true;
          ruleSelect.appendChild(opt);
        });
        ruleSelect.addEventListener('change', () => {
          quoteRuleId = ruleSelect.value;
          quoteAddons = [];
          quoteTerm = q.rules.find(rule => rule.id === quoteRuleId)?.allowedTradeTerms?.[0] || 'EXW';
          renderBody();
        });

        // 数量与贸易条款
        const row2 = document.createElement('div');
        row2.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;';
        const qtyWrap = document.createElement('div');
        qtyWrap.textContent = `数量 (${q.rule.unit})`;
        const qtyInput = document.createElement('input');
        qtyInput.type = 'number';
        qtyInput.value = String(q.safeQty);
        qtyInput.style.cssText =
          'width:100%;box-sizing:border-box;height:30px;border:1px solid #cbd5e1;border-radius:4px;padding:0 8px;font-size:12px;';
        qtyInput.addEventListener('change', () => {
          quoteQty = Number(qtyInput.value);
          renderBody();
        });
        qtyWrap.appendChild(qtyInput);

        const termWrap = document.createElement('div');
        termWrap.innerHTML = '<div style="margin-bottom:3px;color:#475569;">贸易条款</div>';
        const termSelect = document.createElement('select');
        termSelect.style.cssText =
          'width:100%;height:30px;border:1px solid #cbd5e1;border-radius:4px;padding:0 6px;font-size:12px;';
        (q.rule.allowedTradeTerms || ['EXW', 'FOB', 'CIF', 'DDP']).forEach((t) => {
          const opt = document.createElement('option');
          opt.value = t;
          opt.textContent = t;
          if (t === quoteTerm) opt.selected = true;
          termSelect.appendChild(opt);
        });
        termSelect.addEventListener('change', () => {
          quoteTerm = termSelect.value;
          renderBody();
        });
        termWrap.appendChild(termSelect);
        row2.appendChild(qtyWrap);
        row2.appendChild(termWrap);

        // 工艺加项
        const addonWrap = document.createElement('div');
        addonWrap.innerHTML = '<div style="margin-bottom:4px;font-weight:600;color:#334155;">工艺与面料加项</div>';
        (q.rule.addons || []).forEach((addon) => {
          const lbl = document.createElement('label');
          lbl.style.cssText =
            'display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border:1px solid #e2e8f0;border-radius:4px;margin-bottom:4px;cursor:pointer;';
          const left = document.createElement('span');
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = quoteAddons.includes(addon.id);
          cb.style.marginRight = '6px';
          cb.addEventListener('change', () => {
            if (cb.checked) quoteAddons.push(addon.id);
            else quoteAddons = quoteAddons.filter((id) => id !== addon.id);
            renderBody();
          });
          left.appendChild(cb);
          left.appendChild(document.createTextNode(addon.label));
          const right = document.createElement('span');
          right.style.cssText = 'font-family:monospace;color:#475569;';
          right.textContent = `+${q.rule.currency} ${addon.priceDelta == null ? '待核价' : Number(addon.priceDelta).toFixed(2)} / ${addon.pricingBasis === 'perOrder' ? '整单' : q.rule.unit}`;
          lbl.appendChild(left);
          lbl.appendChild(right);
          addonWrap.appendChild(lbl);
        });

        // 核算结果卡
        const resBox = document.createElement('div');
        resBox.style.cssText =
          'background:#0f172a;color:#fff;border-radius:6px;padding:10px;display:flex;flex-direction:column;gap:4px;';
        resBox.textContent = q.canQuote
          ? `单价 ${q.rule.currency} ${q.unitPrice.toFixed(2)} / ${q.rule.unit}；整单费用 ${q.orderFee.toFixed(2)}；合计 ${q.totalAmount.toFixed(2)}；交期 ${q.leadTimeDays ?? '待确认'} 天`
          : q.issues.join('；');

        // 报价话术中英文切换与预览
        const quoteLangRow = document.createElement('div');
        quoteLangRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:2px;';
        quoteLangRow.innerHTML = '<span style="font-weight:600;color:#334155;">报价单话术预览（可编辑）</span>';
        const qLangSwitch = document.createElement('div');
        qLangSwitch.style.cssText = 'display:flex;gap:4px;background:#e2e8f0;padding:2px;border-radius:4px;';
        [
          ['zh', '中文报价'],
          ['en', '英文 EN'],
        ].forEach(([code, label]) => {
          const b = document.createElement('button');
          b.type = 'button';
          const active = quoteLang === code;
          b.textContent = label;
          b.style.cssText = `border:none;border-radius:3px;padding:2px 8px;font-size:11px;cursor:pointer;font-weight:600;background:${
            active ? '#0f172a' : 'transparent'
          };color:${active ? '#fff' : '#475569'};`;
          b.addEventListener('click', () => {
            quoteLang = code;
            renderBody();
          });
          qLangSwitch.appendChild(b);
        });
        quoteLangRow.appendChild(qLangSwitch);

        const quotePreviewArea = document.createElement('textarea');
        quotePreviewArea.rows = 7;
        quotePreviewArea.disabled = !q.canQuote;
        quotePreviewArea.value = quoteLang === 'en' ? q.quoteTextEn : q.quoteTextZh;
        quotePreviewArea.style.cssText =
          'width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:4px;padding:6px 8px;font-size:11px;line-height:1.5;color:#0f172a;font-family:inherit;';

        const quoteBtns = document.createElement('div');
        quoteBtns.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;';
        const fillZhBtn = document.createElement('button');
        fillZhBtn.type = 'button';
        fillZhBtn.disabled = !q.canQuote;
        fillZhBtn.textContent = '填入当前报价到 WhatsApp';
        fillZhBtn.style.cssText =
          'background:#2563eb;color:#fff;border:none;border-radius:4px;padding:7px;font-size:11px;font-weight:600;cursor:pointer;';
        fillZhBtn.addEventListener('click', () => {
          if (!q.canQuote) return;
          fillComposerFallback(quotePreviewArea.value.trim());
          showDockNotice('已将阶梯报价单写入 WhatsApp 输入框');
        });

        const fillEnBtn = document.createElement('button');
        fillEnBtn.type = 'button';
        fillEnBtn.disabled = !q.canQuote;
        fillEnBtn.textContent = quoteLang === 'zh' ? '一键切换英文并填入' : '一键切换中文并填入';
        fillEnBtn.style.cssText =
          'background:#1e293b;color:#fff;border:1px solid #475569;border-radius:4px;padding:7px;font-size:11px;font-weight:600;cursor:pointer;';
        fillEnBtn.addEventListener('click', () => {
          if (!q.canQuote) return;
          quoteLang = quoteLang === 'zh' ? 'en' : 'zh';
          const targetText = quoteLang === 'en' ? q.quoteTextEn : q.quoteTextZh;
          quotePreviewArea.value = targetText;
          fillComposerFallback(targetText);
          renderBody();
          showDockNotice(`已切换并填入${quoteLang === 'en' ? '英文' : '中文'}阶梯报价单`);
        });

        quoteBtns.appendChild(fillZhBtn);
        quoteBtns.appendChild(fillEnBtn);

        formCard.appendChild(ruleLabel);
        formCard.appendChild(ruleSelect);
        formCard.appendChild(row2);
        formCard.appendChild(addonWrap);
        formCard.appendChild(resBox);
        formCard.appendChild(quoteLangRow);
        formCard.appendChild(quotePreviewArea);
        formCard.appendChild(quoteBtns);
        bodyContainer.appendChild(formCard);
      } else if (dockTab === 'customer') {
        const custCard = document.createElement('div');
        custCard.style.cssText =
          'border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#fff;display:flex;flex-direction:column;gap:8px;';
        let snap = null;
        try {
          snap = currentBestSnapshot();
        } catch {
          snap = storeSnapshot;
        }
        const snapName =
          snap?.conversationName || appState?.selected?.conversationName || '当前客户';
        const sameSelected = appState?.selected?.conversationName === snapName;
        const existing = (appState?.workspace?.customers || []).find(
          (c) =>
            c.customerName === snapName ||
            (sameSelected && c.conversationKey === appState?.selected?.conversationKey),
        );
        const profile = extractLatestCustomerFromSnap(snap, existing);

        const topRow = document.createElement('div');
        topRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
        const isSaved = Boolean(existing) || profile.bitableSyncStatus === 'synced';
        topRow.innerHTML = `
          <div>
            <div style="font-weight:600;color:#0f172a;">客户建档与台账同步</div>
            <div style="font-size:11px;color:${isSaved ? '#059669' : '#d97706'};margin-top:2px;">
              ${isSaved ? '● 已归档到本地客户台账' : '● 已从当前聊天提取（待确认保存）'}
            </div>
          </div>
        `;
        const aiExtractBtn = document.createElement('button');
        aiExtractBtn.type = 'button';
        aiExtractBtn.textContent = '从最新聊天重提';
        aiExtractBtn.style.cssText =
          'background:#eff6ff;color:#1d4ed8;border:1px solid #93c5fd;border-radius:4px;padding:4px 8px;font-size:11px;font-weight:600;cursor:pointer;';
        aiExtractBtn.addEventListener('click', () => {
          delete localCustomerOverrides[snapName];
          void chrome.runtime.sendMessage({
            type: 'DOCK_ACTION',
            action: 'extractCustomer',
            payload: { syncToBitable: true },
          });
          renderBody();
          showDockNotice('已按最新会话末尾消息重新提取客户需求');
        });
        topRow.appendChild(aiExtractBtn);

        const fieldInputStyle =
          'width:100%;box-sizing:border-box;height:28px;border:1px solid #cbd5e1;border-radius:4px;padding:0 8px;font-size:12px;color:#0f172a;background:#fff;';
        const labelStyle = 'font-size:11px;color:#475569;margin-bottom:2px;font-weight:500;';

        const formGrid = document.createElement('div');
        formGrid.style.cssText = 'display:flex;flex-direction:column;gap:7px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:9px;';
        formGrid.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <div>
              <div style="${labelStyle}">客户名称 / 账号</div>
              <input id="dock-cust-name" style="${fieldInputStyle}" value="${profile.customerName.replace(/"/g, '&quot;')}" />
            </div>
            <div>
              <div style="${labelStyle}">公司 / 品牌属性</div>
              <input id="dock-cust-company" style="${fieldInputStyle}" value="${profile.company.replace(/"/g, '&quot;')}" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1.3fr 0.7fr;gap:6px;">
            <div>
              <div style="${labelStyle}">最新意向品类（自动识别）</div>
              <input id="dock-cust-cat" style="${fieldInputStyle}" value="${profile.category.replace(/"/g, '&quot;')}" />
            </div>
            <div>
              <div style="${labelStyle}">意向数量 (件)</div>
              <input id="dock-cust-qty" type="number" style="${fieldInputStyle}" value="${profile.targetQty}" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <div>
              <div style="${labelStyle}">跟进阶段</div>
              <select id="dock-cust-stage" style="${fieldInputStyle}">
                <option value="discovery" ${profile.stage === 'discovery' ? 'selected' : ''}>需求沟通</option>
                <option value="quotation" ${profile.stage === 'quotation' ? 'selected' : ''}>询价待报</option>
                <option value="sampling" ${profile.stage === 'sampling' ? 'selected' : ''}>打样开发</option>
                <option value="negotiation" ${profile.stage === 'negotiation' ? 'selected' : ''}>异议洽谈</option>
                <option value="production" ${profile.stage === 'production' ? 'selected' : ''}>大货跟单</option>
                <option value="aftersales" ${profile.stage === 'aftersales' ? 'selected' : ''}>售后跟进</option>
              </select>
            </div>
            <div>
              <div style="${labelStyle}">国家/地区 · 条款</div>
              <input id="dock-cust-country" style="${fieldInputStyle}" value="${profile.country.replace(/"/g, '&quot;')}" />
            </div>
          </div>
          <div>
            <div style="${labelStyle}">已提取规格与工艺要求</div>
            <input id="dock-cust-spec" style="${fieldInputStyle}" value="${profile.specSummary.replace(/"/g, '&quot;')}" />
          </div>
          <div>
            <div style="${labelStyle}">客户最新核心诉求（末尾消息提炼）</div>
            <textarea id="dock-cust-demand" rows="2" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:4px;padding:4px 8px;font-size:11px;color:#0f172a;background:#fff;font-family:inherit;">${profile.coreDemand}</textarea>
          </div>
          <div>
            <div style="${labelStyle}">下一步跟进动作（同步至多维表“下一步动作”列）</div>
            <input id="dock-cust-next" style="${fieldInputStyle}" value="${profile.nextAction.replace(/"/g, '&quot;')}" />
          </div>
        `;

        const syncActions = document.createElement('div');
        syncActions.style.cssText = 'display:grid;grid-template-columns:1.4fr 1fr;gap:6px;margin-top:2px;';
        const saveSyncBtn = document.createElement('button');
        saveSyncBtn.type = 'button';
        saveSyncBtn.textContent = '保存并同步多维表';
        saveSyncBtn.style.cssText =
          'background:#2563eb;color:#fff;border:none;border-radius:4px;padding:8px 10px;font-size:12px;font-weight:600;cursor:pointer;';
        saveSyncBtn.addEventListener('click', () => {
          const getVal = (id) => formGrid.querySelector(`#${id}`)?.value?.trim() || '';
          const updatedCustomer = {
            ...profile,
            customerName: getVal('dock-cust-name') || profile.customerName,
            company: getVal('dock-cust-company') || profile.company,
            category: getVal('dock-cust-cat') || profile.category,
            targetQty: Math.max(0, Number(getVal('dock-cust-qty')) || profile.targetQty),
            stage: getVal('dock-cust-stage') || profile.stage,
            country: getVal('dock-cust-country') || profile.country,
            specSummary: getVal('dock-cust-spec') || profile.specSummary,
            coreDemand: getVal('dock-cust-demand') || profile.coreDemand,
            nextAction: getVal('dock-cust-next') || profile.nextAction,
            bitableSyncStatus: 'synced',
            lastSyncedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          localCustomerOverrides[snapName] = updatedCustomer;
          void chrome.runtime.sendMessage({
            type: 'DOCK_ACTION',
            action: 'upsertCustomer',
            payload: { customer: updatedCustomer, syncToBitable: true },
          });
          renderBody();
          showDockNotice(`已将【${updatedCustomer.customerName}】保存并同步至飞书多维表`);
        });

        const openBitableBtn = document.createElement('button');
        openBitableBtn.type = 'button';
        openBitableBtn.textContent = '在后台查看台账';
        openBitableBtn.style.cssText =
          'background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:8px 10px;font-size:11px;font-weight:500;cursor:pointer;';
        openBitableBtn.addEventListener('click', () => {
          void chrome.runtime.sendMessage({ type: 'OPEN_APP' });
        });
        syncActions.appendChild(saveSyncBtn);
        syncActions.appendChild(openBitableBtn);

        custCard.appendChild(topRow);
        custCard.appendChild(formGrid);
        custCard.appendChild(syncActions);
        bodyContainer.appendChild(custCard);
      } else if (dockTab === 'dd') {
        let snap = null;
        try {
          snap = currentBestSnapshot();
        } catch {
          snap = storeSnapshot;
        }
        const chatCorpus = (snap?.messages || []).map((m) => m.text || '').join('\n');
        const autoEmail = (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(chatCorpus) || [])[0] || '';
        const autoDomain =
          (/(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9-]+\.(?:com|co\.uk|de|fr|au|ca|io|net|org|shop|store))\b/i.exec(chatCorpus) || [])[1] || '';
        const autoPhone =
          (/\+?\d[\d\s-]{6,18}\d/.exec(`${snap?.conversationName || ''} ${snap?.chatId || ''} ${chatCorpus}`) || [])[0] || '';

        const ddCard = document.createElement('div');
        ddCard.style.cssText =
          'border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#ffffff;display:flex;flex-direction:column;gap:8px;font-size:11px;';
        const fieldStyle =
          'width:100%;box-sizing:border-box;height:28px;border:1px solid #cbd5e1;border-radius:4px;padding:0 8px;font-size:11px;color:#0f172a;background:#fff;';
        ddCard.innerHTML = `
          <div style="font-weight:700;color:#0f172a;font-size:12px;">B2B 客户实时背调（RDAP + MX + 官网 + 大模型）</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <div>
              <div style="color:#64748b;margin-bottom:2px;">品牌 / 公司名</div>
              <input id="dock-dd-company" style="${fieldStyle}" placeholder="如 Gymshark" value="${(snap?.conversationName || '').replace(/"/g, '&quot;')}" />
            </div>
            <div>
              <div style="color:#64748b;margin-bottom:2px;">官网域名（自动嗅探）</div>
              <input id="dock-dd-web" style="${fieldStyle}" placeholder="example.com" value="${autoDomain}" />
            </div>
            <div>
              <div style="color:#64748b;margin-bottom:2px;">电话 / WhatsApp 号码</div>
              <input id="dock-dd-phone" style="${fieldStyle}" placeholder="+44 ..." value="${autoPhone}" />
            </div>
            <div>
              <div style="color:#64748b;margin-bottom:2px;">企业邮箱（自动嗅探）</div>
              <input id="dock-dd-email" style="${fieldStyle}" placeholder="buyer@brand.com" value="${autoEmail}" />
            </div>
          </div>
        `;

        const runDdBtn = document.createElement('button');
        runDdBtn.type = 'button';
        runDdBtn.disabled = dockDdRunning;
        runDdBtn.textContent = dockDdRunning ? '正在联网核查 RDAP / 官网 / 大模型研判...' : '立即执行真实背调';
        runDdBtn.style.cssText =
          'background:#0a3a78;color:#fff;border:none;border-radius:4px;padding:8px 10px;font-size:12px;font-weight:600;cursor:pointer;';
        runDdBtn.addEventListener('click', async () => {
          const companyName = ddCard.querySelector('#dock-dd-company')?.value?.trim() || '';
          const website = ddCard.querySelector('#dock-dd-web')?.value?.trim() || '';
          const phone = ddCard.querySelector('#dock-dd-phone')?.value?.trim() || '';
          const email = ddCard.querySelector('#dock-dd-email')?.value?.trim() || '';
          if (!companyName && !website && !phone && !email) {
            showDockNotice('请至少填写一项公司名、域名、号码或邮箱');
            return;
          }
          dockDdRunning = true;
          renderBody();
          try {
            const res = await send({
              type: 'RUN_DUE_DILIGENCE',
              payload: { companyName, website, phone, email, contextNotes: chatCorpus.slice(-600) },
            });
            if (res?.ok && res.report) {
              dockDdReport = res.report;
              showDockNotice('客户真实背调已完成');
            } else {
              showDockNotice(res?.error || '背调未返回结果');
            }
          } catch (err) {
            showDockNotice(err instanceof Error ? err.message : '背调调用失败');
          } finally {
            dockDdRunning = false;
            renderBody();
          }
        });
        ddCard.appendChild(runDdBtn);

        if (dockDdReport?.aiSynthesis) {
          const s = dockDdReport.aiSynthesis;
          const resBox = document.createElement('div');
          resBox.style.cssText =
            'border-top:1px solid #e2e8f0;padding-top:8px;display:flex;flex-direction:column;gap:6px;line-height:1.5;color:#334155;';
          const badgeColor =
            s.credibilityLevel === 'high' ? '#047857' : s.credibilityLevel === 'caution' ? '#b91c1c' : '#1d4ed8';
          resBox.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="color:#0f172a;">${s.buyerType || '买家画像'}</strong>
              <span style="background:#f1f5f9;color:${badgeColor};padding:2px 6px;border-radius:4px;font-weight:700;">可信度: ${(s.credibilityLevel || 'unknown').toUpperCase()}</span>
            </div>
            <div>${s.businessSummary || ''}</div>
            ${dockDdReport.phoneIntel?.valid ? `<div style="color:#047857;">号码归属：${dockDdReport.phoneIntel.country} (${dockDdReport.phoneIntel.international})</div>` : ''}
            ${dockDdReport.rdapIntel?.fetched ? `<div>域名注册：${dockDdReport.rdapIntel.registeredAt?.slice(0, 10) || '-'} (${dockDdReport.rdapIntel.domainAgeDays ?? '?'} 天)</div>` : ''}
            ${s.pricePositioning ? `<div><strong>价格定位：</strong>${s.pricePositioning}</div>` : ''}
            ${Array.isArray(s.suggestedQuestions) && s.suggestedQuestions.length ? `<div><strong>建议反问破冰：</strong><br/>• ${s.suggestedQuestions.slice(0, 2).join('<br/>• ')}</div>` : ''}
          `;
          ddCard.appendChild(resBox);
        }
        bodyContainer.appendChild(ddCard);
      }
    }

    refreshQuoteDock = () => { if (dockTab === 'quote') renderBody(); };
    [
      ['reply', 'AI 回复'],
      ['quote', '快速报价'],
      ['dd', '实时背调'],
      ['customer', '客户建档'],
    ].forEach(([key, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.tab = key;
      b.textContent = label;
      b.style.cssText =
        'border:none;border-radius:4px;padding:5px 4px;font-size:11px;cursor:pointer;transition:all 0.15s;';
      b.addEventListener('click', () => {
        dockTab = key;
        if (key === 'quote') {
          autoMatchQuoteFromLatestChat();
        }
        renderBody();
      });
      tabRow.appendChild(b);
    });

    subBar.appendChild(custTitle);
    subBar.appendChild(tabRow);

    drawer.appendChild(header);
    drawer.appendChild(noticeBar);
    drawer.appendChild(subBar);
    drawer.appendChild(bodyContainer);

    const toggleDrawer = (open) => {
      const show = typeof open === 'boolean' ? open : drawer.style.display === 'none';
      drawer.style.display = show ? 'flex' : 'none';
      tabBtn.style.display = show ? 'none' : 'block';
      const waAppEl = document.getElementById('app');
      if (waAppEl) {
        waAppEl.style.width = show ? 'calc(100vw - 410px)' : '';
      }
      if (show) {
        renderBody();
        void chrome.runtime
          .sendMessage({ type: 'GET_DOCK_STATE' })
          .then((res) => {
            if (res?.state) {
              appState = res.state;
              syncDockDataFromAppState();
            }
          })
          .catch(() => {});
        try {
          const snap = currentBestSnapshot();
          void runAutoCapture(snap, false);
        } catch {
          // ignore
        }
      }
    };

    openDock = () => toggleDrawer(true);
    tabBtn.addEventListener('click', () => toggleDrawer(true));
    closeBtn.addEventListener('click', () => toggleDrawer(false));

    root.appendChild(tabBtn);
    root.appendChild(drawer);
    document.body.appendChild(root);
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === 'OPEN_DOCK') {
      if (!openDock) mountSideDock();
      openDock?.();
      respond({ ok: Boolean(openDock), error: openDock ? '' : '请等待 WhatsApp 页面加载后重试' });
      return;
    }
    if (message.type === 'SET_CAPTURE_MODE') {
      autoFollow = Boolean(message.autoFollow);
      if (!autoFollow) {
        binding = null;
        pending = false;
        clearTimeout(scheduled);
        scheduled = null;
        updateDockBadge('自动同步已暂停', false);
      } else {
        nextRetryAt = 0;
        lastAutoSignature = '';
        void capture(true);
      }
      respond({ ok: true });
      return;
    }
    if (message.type === 'DOCK_STATE_UPDATE' && message.state) {
      appState = message.state;
      syncDockDataFromAppState();
      respond({ ok: true });
      return;
    }
    if (message.type === 'GET_CURRENT') {
      try {
        respond({ ok: true, snapshot: currentBestSnapshot() });
      } catch (error) {
        respond({ ok: false, error: error.message });
      }
      return;
    }
    if (message.type === 'FILL_INPUT') {
      try {
        window.postMessage(
          { channel: STORE_CHANNEL, type: 'WA_STORE_FILL_REQUEST', requestId: 'fill-1', text: message.text },
          window.location?.origin || '*',
        );
        respond(fillComposerFallback(message.text));
      } catch (err) {
        respond({ ok: false, error: err instanceof Error ? err.message : '填入失败' });
      }
      return;
    }
    if (message.type === 'STOP_COLLECT') {
      binding = null;
      respond({ ok: true });
      return;
    }
    if (message.type === 'START_COLLECT') {
      binding = {
        title: message.title,
        sessionKey: message.sessionKey,
        accountLabel: message.accountLabel || '默认账号',
        customerCode: message.customerCode || '',
      };
      lastUploaded = '';
      lastVerifiedAt = 0;
      nextRetryAt = 0;
      pending = false;
      capture(true).then(respond);
      return true;
    }
    if (message.type === 'SYNC_NOW') {
      if (!binding && autoFollow && storeSnapshot) {
        runAutoCapture(storeSnapshot, true).then(() => respond({ ok: true }));
        return true;
      }
      capture(true).then(respond);
      return true;
    }
    if (message.type === 'CHECK_COLLECT') {
      schedule();
      respond({ ok: true, enabled: Boolean(binding || autoFollow), busy: Boolean(running) });
    }
    if (message.type === 'START_ARCHIVE') {
      window.postMessage(
        {
          channel: STORE_CHANNEL,
          type: 'WA_ARCHIVE_SCAN_REQUEST',
          includeGroups: Boolean(message.includeGroups),
        },
        window.location?.origin || '*',
      );
      respond({ ok: true });
      return;
    }
    if (message.type === 'STOP_ARCHIVE') {
      window.postMessage(
        { channel: STORE_CHANNEL, type: 'WA_ARCHIVE_SCAN_STOP' },
        window.location?.origin || '*',
      );
      respond({ ok: true });
    }
  });

  window.addEventListener('message', (event) => {
    if (!event?.data || event.data.channel !== STORE_CHANNEL) return;
    if (event.data.type === 'WA_ARCHIVE_SCAN_STARTED') {
      archiveQueue = archiveQueue
        .then(() => chrome.runtime.sendMessage({
          type: 'ARCHIVE_SCAN_STARTED',
          total: Number(event.data.total) || 0,
        }))
        .catch(() => {});
      return;
    }
    if (event.data.type === 'WA_ARCHIVE_SNAPSHOT' && event.data.snapshot) {
      const snapshot = event.data.snapshot;
      archiveQueue = archiveQueue
        .then(() => chrome.runtime.sendMessage({
          type: 'ARCHIVE_SNAPSHOT',
          snapshot,
        }))
        .catch(() => {});
      return;
    }
    if (event.data.type === 'WA_ARCHIVE_SCAN_FINISHED') {
      const finished = event.data;
      archiveQueue = archiveQueue
        .then(() => chrome.runtime.sendMessage({
          type: 'ARCHIVE_SCAN_FINISHED',
          processed: Number(finished.processed) || 0,
          total: Number(finished.total) || 0,
          batches: Number(finished.batches) || 0,
          stopped: Boolean(finished.stopped),
        }))
        .catch(() => {});
      return;
    }
    if (event.data.type === 'WA_ARCHIVE_SCAN_ERROR') {
      const error = String(event.data.error || '读取 WhatsApp 历史失败');
      archiveQueue = archiveQueue
        .then(() => chrome.runtime.sendMessage({
          type: 'ARCHIVE_SCAN_ERROR',
          error,
        }))
        .catch(() => {});
      return;
    }
    if (event.data.type === 'WA_STORE_SNAPSHOT' && event.data.snapshot) {
      storeSnapshot = event.data.snapshot;
      if (binding) {
        schedule();
      } else if (autoFollow) {
        try {
          void runAutoCapture(currentBestSnapshot(), false);
        } catch {
          // ignore
        }
      }
    }
  });

  new MutationObserver((mutations) => {
    if (Array.isArray(mutations) && mutations.length > 0) {
      const allInsideDock = mutations.every((m) => {
        const node = m?.target;
        const el = node && node.nodeType === 1 ? node : node?.parentElement;
        return Boolean(el?.closest && el.closest('#wa-feishu-side-dock'));
      });
      if (allInsideDock) return;
    }
    schedule();
  }).observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  setInterval(() => {
    try {
      window.postMessage({ channel: STORE_CHANNEL, type: 'WA_STORE_POLL' }, window.location?.origin || '*');
    } catch {
      // ignore in test vm
    }
    void capture();
  }, 3500);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void capture(true);
  });
  window.addEventListener('online', () => {
    nextRetryAt = 0;
    void capture(true);
  });
  deadline(chrome.runtime.sendMessage({ type: 'GET_STATUS' }), 5000, '读取采集状态超时')
    .then((state) => {
      autoFollow = state?.autoFollow !== false;
      mountSideDock();
      if (state?.openDock) openDock?.();
      if (!state?.enabled || !state.isBoundTab) return;
      if (state.boundTitle && state.sessionKey) {
        binding = {
          title: state.boundTitle,
          sessionKey: state.sessionKey,
          accountLabel: state.accountLabel || '默认账号',
          customerCode: state.customerCode || '',
        };
        void capture(true);
      }
    })
    .catch(() => {});
})();
