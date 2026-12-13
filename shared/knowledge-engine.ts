import type {
  ChatMessage,
  DocBinding,
  KnowledgeEvidence,
  SearchProfile,
  SearchRecord,
  WebSearchConfig,
  WorkspaceState,
} from './api.interface';

export function textHash(text: string): string {
  let hash = 2166136261;
  for (const char of text)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16);
}
export function validFeishuDocumentUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      /(^|\.)(feishu\.cn|larksuite\.com)$/iu.test(url.hostname) &&
      /^\/(wiki|docx)\/[a-zA-Z0-9]+\/?$/u.test(url.pathname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
export function documentReady(doc: DocBinding, mode: WorkspaceState["knowledgeMode"] = "production"): boolean {
  if (
    !doc.enabled ||
    (mode === "demo" ? doc.isDemo !== true : doc.isDemo === true) ||
    doc.reviewStatus !== 'approved' ||
    !doc.summaryRules.trim()
  )
    return false;
  if (doc.sourceKind === 'manual') return true;
  return (
    (doc.sourceKind === 'feishu-sync' || doc.sourceKind === 'text-import' || doc.sourceKind === 'prepared-snapshot') &&
    validFeishuDocumentUrl(doc.url) &&
    doc.sourceUrl === doc.url &&
    Boolean(doc.sourceText?.trim()) &&
    doc.sourceHash === textHash(doc.sourceText || '') &&
    doc.summarySourceHash === doc.sourceHash
  );
}
export function knowledgeQuery(messages: ChatMessage[]): string {
  let lastOut = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].direction === 'out') {
      lastOut = i;
      break;
    }
  }
  const waiting = messages
    .slice(lastOut + 1)
    .filter((message) => message.direction !== 'out');
  return (
    waiting.length
      ? waiting
      : messages.filter((message) => message.direction !== 'out')
  )
    .slice(-4)
    .map((message) => message.text)
    .join('\n')
    .slice(-2500);
}
function terms(text: string): string[] {
  const lower = text.toLowerCase();
  const words: string[] = lower.match(/[a-z0-9][a-z0-9-]{1,30}/gu) || [];
  // Small bilingual vocabulary expansion; ranking stays lexical, without an embedding service.
  const aliases: [RegExp, string[]][] = [
    [/sample|sampling|样衣|打样/u, ['样衣', '打样']],
    [/price|pricing|quote|cost|报价|价格|单价/u, ['报价', '价格', '单价']],
    [/lead.?time|delivery|schedule|交期|排期|工期/u, ['交期', '排期', '工期']],
    [/certif|gots|oeko|认证|证书/u, ['认证', '证书']],
    [/refund|after.?sales|complaint|售后|赔付|退款/u, ['售后', '退款']],
    [/cotton|棉/u, ['纯棉']],
    [/embroid|刺绣/u, ['刺绣']],
    [/packaging|packing|包装/u, ['包装']],
    [/minimum.?order|moq|起订/u, ['moq', '起订']],
  ];
  for (const [pattern, equivalent] of aliases) if (pattern.test(lower)) words.push(...equivalent);
  const chinese = lower.match(/[\u4e00-\u9fff]+/gu) || [];
  for (const run of chinese)
    for (let i = 0; i < run.length - 1; i += 1) words.push(run.slice(i, i + 2));
  return [...new Set(words)].filter(
    (term) =>
      ![
        '请问',
        '你好',
        '我们',
        '你们',
        '可以',
        '一下',
        '这个',
        '什么',
        'the',
        'you',
        'our',
        'and',
        'can',
      ].includes(term),
  );
}
export function prepareDocumentIndex(doc: DocBinding): DocBinding {
  const indexHash = textHash(JSON.stringify([doc.title, doc.summaryRules, doc.sourceText || '', 'passage-v1']));
  if (doc.indexHash === indexHash && doc.chunks?.length) return doc;
  const chunks: NonNullable<DocBinding['chunks']> = [];
  const add = (heading: string, text: string) => {
    const clean = text.replace(/<\/?[^>]+>/gu, '').trim();
    if (!clean) return;
    for (let offset = 0; offset < clean.length; offset += 650) {
      const passage = clean.slice(offset, offset + 750);
      chunks.push({ id: doc.id + ':' + (chunks.length + 1), heading: heading.slice(0, 200),
        text: passage, keywords: terms(heading + '\n' + passage).slice(0, 1000) });
      if (offset + 750 >= clean.length) break;
    }
  };
  add('已核对的规则提要', doc.summaryRules);
  for (const section of (doc.sourceText || '').split(/\n(?=#{1,6}\s)/u)) {
    const heading = section.match(/^#{1,6}\s+([^\n]+)/u)?.[1] || doc.title;
    add(heading, section);
  }
  return { ...doc, indexHash, chunks: chunks.slice(0, 200), indexedAt: new Date().toISOString() };
}
function score(queryTerms: string[], text: string): number {
  const corpus = text.toLowerCase();
  return queryTerms.reduce(
    (sum, term) => sum + (corpus.includes(term) ? 1 : 0),
    0,
  );
}
export function retrieveKnowledge(
  workspace: WorkspaceState,
  query: string,
  limit = 8,
): KnowledgeEvidence[] {
  const queryTerms = terms(query);
  if (!queryTerms.length) return [];
  const docs = workspace.docBindings.filter(doc => documentReady(doc, workspace.knowledgeMode));
  const docMap = new Map(docs.map((doc) => [doc.id, doc]));
  const candidates: KnowledgeEvidence[] = [];
  for (const item of workspace.knowledgeItems) {
    if (
      !item.enabled ||
      (workspace.knowledgeMode === 'demo' ? item.isDemo !== true : item.isDemo === true) ||
      item.isTemplate ||
      item.reviewStatus !== 'approved' ||
      !item.ruleContent.trim()
    )
      continue;
    if (item.sourceDocId && !docMap.has(item.sourceDocId)) continue;
    const weight =
      score(
        queryTerms,
        `${item.title}\n${item.question || ''}\n${item.similarQuestions || ''}`,
      ) *
        3 +
      score(queryTerms, item.triggerKeywords) * 2;
    if (!weight) continue;
    candidates.push({
      id: `QA:${item.id}`,
      type: 'qa',
      title: item.title,
      url: item.sourceDocId ? docMap.get(item.sourceDocId)?.url || '' : '',
      score: weight,
      text: `标准问题：${item.question || item.title}\n适用规则：${item.ruleContent}\n中文参考答复：${item.standardReplyZh}\n英文参考答复：${item.standardReplyEn}`.slice(
        0,
        2200,
      ),
    });
  }
  for (const doc of docs) {
    const indexed = doc.chunks?.length ? doc : prepareDocumentIndex(doc);
    const matches = (indexed.chunks || []).map(chunk => {
      const keywords = new Set(chunk.keywords);
      const weight = queryTerms.reduce((sum, term) => sum + (keywords.has(term) ? 1 : 0), 0)
        + score(queryTerms, chunk.heading) * 2 + score(queryTerms, doc.title);
      return { id: 'DOC:' + chunk.id, type: 'document' as const, title: doc.title + ' · ' + chunk.heading,
        url: doc.sourceKind === 'manual' ? '' : doc.url, text: chunk.text, score: weight };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    candidates.push(...matches);
  }
  let budget = 0;
  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(limit, 12))
    .filter((item) => {
      budget += item.text.length;
      return budget <= 8500;
    });
}
export function normalizeKnowledgeState(state: WorkspaceState): WorkspaceState {
  return {
    ...state,
    knowledgeMode: state.knowledgeMode || 'production',
    docBindings: state.docBindings.map((doc) => prepareDocumentIndex({
      ...doc,
      sourceKind: doc.sourceKind || 'legacy',
      reviewStatus: doc.reviewStatus || 'draft',
      isDemo:
        doc.isDemo ??
        /^(doc-wiki-craft|doc-docx-pricing|doc-wiki-delivery)$/u.test(doc.id),
    })),
    knowledgeItems: state.knowledgeItems.map((item) => ({
      ...item,
      reviewStatus: item.reviewStatus || 'draft',
    })),
    quoteRules: state.quoteRules.map((rule) => ({
      ...rule,
      isDemo:
        rule.isDemo ??
        /^rule-(heavy-tee|fleece-hoodie|shell-jacket|general-b2b)$/u.test(
          rule.id,
        ),
    })),
    webSearchConfig: {
      ...state.webSearchConfig,
      profiles: state.webSearchConfig.profiles || defaultSearchProfiles(),
      defaultInstruction:
        state.webSearchConfig.defaultInstruction ===
        '请围绕外贸销售与服装/商品出口场景，提炼可直接用于业务判断和回复客户的核实结论、行业通行标准范围及风险提示，150字以内。'
          ? '围绕当前销售问题整理可验证的外部事实，注明来源链接、发布日期、适用前提和待核实项；不得代替企业政策。'
          : state.webSearchConfig.defaultInstruction,
      requireSource: state.webSearchConfig.requireSource ?? true,
      maxResultChars: state.webSearchConfig.maxResultChars || 1200,
    },
  };
}
export function searchRecordReady(
  record: SearchRecord,
  now = Date.now(),
  requireSource = true,
): boolean {
  return (
    record.attachedToReply &&
    record.reviewStatus === 'approved' &&
    Boolean(record.resultSummary.trim()) &&
    Boolean(record.expiresAt) &&
    Date.parse(record.expiresAt || '') > now &&
    (!requireSource || /https:\/\/[^\s)\]<>]+/u.test(record.resultSummary))
  );
}
export function defaultSearchProfiles(): SearchProfile[] {
  return [
    {
      id: 'certification',
      name: '认证与测试标准',
      triggerKeywords: 'OEKO-TEX, GOTS, AQL, ISO, 认证, 色牢度, 缩水, 起球',
      domains: 'oeko-tex.com, global-standard.org, iso.org',
      freshnessHours: 720,
      instruction:
        '核实标准的现行版本、适用对象和检测条件。产品持证必须以本企业证书为准，不把行业标准当作本公司已获认证。',
    },
    {
      id: 'customs',
      name: '关税与进口合规',
      triggerKeywords: '关税, HS, 海关, 进口, tariff, duty, customs',
      domains: 'customs.gov.cn, taxud.ec.europa.eu, cbp.gov',
      freshnessHours: 24,
      instruction:
        '注明目的国、生效日期、商品归类与原产地等前提；信息不足不直接算出确定税率，建议以海关及报关行核实为准。',
    },
    {
      id: 'logistics',
      name: '物流与贸易术语',
      triggerKeywords: 'FOB, CIF, DDP, EXW, Incoterms, 运费, 港口, shipping',
      domains: 'iccwbo.org',
      freshnessHours: 168,
      instruction:
        '区分交付、费用和风险；物流时效与运价不等于企业承诺，注明航线和查询时间，不虚构实时承运商报价。',
    },
    {
      id: 'market',
      name: '市场与汇率',
      triggerKeywords: '汇率, 棉价, 面料价格, exchange rate, cotton price',
      domains: '',
      freshnessHours: 8,
      instruction:
        '注明币种、单位、日期和报价口径，仅作市场背景，不能取代企业正式报价或支付结算汇率。',
    },
    {
      id: 'brand',
      name: '客户与品牌背景',
      triggerKeywords: '品牌, 公司背景, 官网, brand, company',
      domains: '',
      freshnessHours: 168,
      instruction:
        '优先品牌官网和公开注册资料，区分可验证事实与推测；不能从网站存在推断客户信用或付款可靠性。',
    },
    {
      id: 'product',
      name: '产品与工艺知识',
      triggerKeywords: 'GSM, cotton, embroidery, 面料, 克重, 刺绣, 印花, 尺码',
      domains: 'cottonworks.com, woolmark.com',
      freshnessHours: 720,
      instruction:
        '解释材料与工艺的适用条件，不把通行参考范围写成本企业保证；所有具体质量指标需企业检测证据。',
    },
  ].map((profile) => ({ ...profile, enabled: true }));
}
export function searchInstruction(
  workspace: WorkspaceState,
  profile?: SearchProfile,
): string {
  return [
    workspace.webSearchConfig.defaultInstruction,
    profile?.instruction || '',
    profile?.domains
      ? `优先检索来源域名：${profile.domains}。无法找到对应来源时明确说明，不伪造引用。`
      : '优先官方机构、品牌官网、标准发布者等一手来源。',
    `请在 ${workspace.webSearchConfig.maxResultChars || 1200} 字以内说明：核实结论、来源链接与发布日期、适用前提、仍待确认项。`,
    '不应把客户聊天、联系方式、历史报价或未公开商业信息加入搜索词。不将联网内容作为企业价格、产能、认证和交期承诺。',
  ]
    .filter(Boolean)
    .join('\n');
}

export function workspaceWithinLimit(state: WorkspaceState): boolean {
  return new TextEncoder().encode(JSON.stringify(state)).length <= 850000;
}

export function suggestSearchProfiles(
  config: WebSearchConfig,
  question: string,
): SearchProfile[] {
  if (!config.enabled) return [];
  const lower = question.toLowerCase();
  return (config.profiles || defaultSearchProfiles()).filter(
    (profile) =>
      profile.enabled &&
      profile.triggerKeywords
        .split(/[,，、\n]+/u)
        .map((term) => term.trim().toLowerCase())
        .filter(Boolean)
        .some((term) => lower.includes(term)),
  );
}
