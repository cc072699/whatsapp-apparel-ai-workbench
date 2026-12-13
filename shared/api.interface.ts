import { z } from 'zod';

export const CAPTURE_STATUSES = ['pending', 'processing', 'completed', 'failed', 'superseded'] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];
export const isCaptureStatus = (value: string): value is CaptureStatus =>
  (CAPTURE_STATUSES as readonly string[]).includes(value);
export const CAPTURE_STATUS_LABELS: Record<CaptureStatus, string> = {
  pending: '等待处理', processing: '处理中', completed: '已更新', failed: '需要重试', superseded: '已有更新版本',
};
export const SCENARIOS = ['auto', 'inquiry', 'sampling', 'production', 'delivery', 'aftersales',
  'discovery', 'quotation', 'negotiation', 'followup'] as const;
export const SALES_SCENARIOS = ['auto', 'discovery', 'quotation', 'negotiation', 'followup', 'aftersales'] as const;
export type Scenario = (typeof SCENARIOS)[number];
export const isScenario = (value: string): value is Scenario =>
  (SCENARIOS as readonly string[]).includes(value);
export const SCENARIO_LABELS: Record<Scenario, string> = {
  auto: '自动判断', inquiry: '询盘报价', sampling: '打样开发',
  production: '大货生产', delivery: '出货交付', aftersales: '售后质量',
  discovery: '需求沟通', quotation: '询价报价', negotiation: '异议洽谈', followup: '推进跟进',
};
export const SALES_RULE_VERSION = 'sales-3.0';
export const INDUSTRY_PROFILES = ['auto', 'general', 'apparel'] as const;
export type IndustryProfile = (typeof INDUSTRY_PROFILES)[number];
export const INDUSTRY_LABELS: Record<IndustryProfile, string> = { auto: '自动匹配', general: '通用销售', apparel: '服装知识' };
export const REPLY_STYLES = ['professional', 'friendly', 'advance'] as const;
export type ReplyStyle = (typeof REPLY_STYLES)[number];
export const REPLY_STYLE_LABELS: Record<ReplyStyle, string> = {
  professional: '专业简洁', friendly: '自然友好', advance: '推进确认',
};
export const REPLY_LANGUAGES = ['auto', 'zh', 'en'] as const;
export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number];
export const REPLY_LANGUAGE_LABELS: Record<ReplyLanguage, string> = { auto: '跟随客户', zh: '中文', en: 'English' };
export const GARMENT_RULES = [
  '询盘报价：核对款号、面料成分/克重、尺码颜色及数量；区分起订量与实际订单数量。',
  '价格：保留币种、单价单位、税费、运费和贸易条款；样衣费与大货单价分开。',
  '打样开发：核对版型、工艺、样衣费、样衣确认和修改要求；不把样衣确认当成大货下单。',
  '大货生产：区分客户期望交期与工厂确认交期，注明订金/面辅料/产前样等开工条件。',
  '出货交付：核对交货时间、数量、包装、物流、付款和单证，标记尚未确认的事项。',
  '售后质量：提取色差、尺寸、面料或做工问题、影响数量和证据；不擅自认定责任或赔偿。',
  '全部场景：缺项写待确认，明确修改优先，保留原文依据；未确认交期不能断言无法按期，未见开工记录不能断言尚未开工。',
] as const;
export const BRIDGE_CHANNEL = 'whatsapp-feishu-capture-v1';
export const chatMessageSchema = z.object({
  id: z.string().min(1).max(300),
  metadata: z.string().max(400),
  text: z.string().min(1).max(5000),
  direction: z.enum(['in', 'out', 'unknown']).optional(),
  sentAt: z.string().datetime().optional(),
  messageType: z.string().min(1).max(32).optional(),
});
export const captureInputSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  source: z.literal('whatsapp-web'),
  conversationKey: z.string().min(1).max(128),
  conversationName: z.string().min(1).max(200),
  accountLabel: z.string().trim().min(1).max(100).regex(/^[^|]+$/, '账号标识不能包含 |').optional(),
  customerCode: z.string().trim().max(100).regex(/^[^|]*$/, '客户编号不能包含 |').optional(),
  remoteJid: z.string().max(200).optional(),
  isGroup: z.boolean().optional(),
  capturedAt: z.string().datetime(),
  messages: z.array(chatMessageSchema).min(1).max(200),
}).refine((value) => value.messages.reduce((sum, message) => sum + message.text.length, 0) <= 50000,
  '聊天文本超过单次同步上限，请缩小采集范围');
export type CaptureInput = z.infer<typeof captureInputSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export const archiveIngestInputSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.literal('whatsapp-web'),
  conversationKey: z.string().min(1).max(128),
  conversationName: z.string().min(1).max(200),
  accountLabel: z.string().trim().min(1).max(100).regex(/^[^|]+$/, '账号标识不能包含 |'),
  remoteJid: z.string().max(200).optional(),
  isGroup: z.boolean().optional(),
  capturedAt: z.string().datetime(),
  messages: z.array(chatMessageSchema).min(1).max(300),
}).refine(
  (value) => value.messages.reduce((sum, message) => sum + message.text.length, 0) <= 90000,
  '单次归档文本超过 90000 字，请分批上传',
);
export type ArchiveIngestInput = z.infer<typeof archiveIngestInputSchema>;
export interface ArchiveConversationItem {
  id: string;
  conversationKey: string;
  displayName: string;
  accountLabel: string;
  remoteJid: string;
  isGroup: boolean;
  messageCount: number;
  firstMessageAt: string;
  lastMessageAt: string;
  lastSyncAt: string;
  lastError: string;
}
export interface ArchiveConversationListResponse {
  items: ArchiveConversationItem[];
}
export interface ArchiveCollaborationStatus {
  directoryReady: boolean;
  documentReady: boolean;
  baseUrl: string;
  directoryUrl: string;
}
export interface ArchiveDocumentResult {
  url: string;
  complete: boolean;
  directorySynced: boolean;
  message: string;
}
export interface ArchiveSummary {
  conversationCount: number;
  messageCount: number;
  todayCount: number;
  lastSyncAt: string | null;
}
export interface ArchiveMessageItem {
  id: string;
  waMessageId: string;
  sentAt: string;
  direction: 'in' | 'out' | 'unknown';
  messageType: string;
  body: string;
}
export interface ArchiveMessagePage {
  items: ArchiveMessageItem[];
  nextCursor: string | null;
}
export interface ArchiveIngestResponse {
  conversationId: string;
  conversationKey: string;
  messageCount: number;
  newCount: number;
  editedCount: number;
  duplicate: boolean;
}
export interface ArchiveProgress {
  running: boolean;
  processed: number;
  total: number;
  conversations: number;
  newCount: number;
  error: string;
  updatedAt: string;
}
export const ARCHIVE_EXPORT_FORMATS = ['csv', 'jsonl'] as const;
export type ArchiveExportFormat = (typeof ARCHIVE_EXPORT_FORMATS)[number];
export const messageChangeSchema = z.object({
  id: z.string(), kind: z.enum(['added', 'edited']), metadata: z.string(),
  text: z.string(), previousText: z.string().optional(),
});
export type MessageChange = z.infer<typeof messageChangeSchema>;
export interface CaptureItem {
  knowledgeEvidence?: KnowledgeEvidence[];
  latestQuestion?: string;
  id: string;
  conversationName: string;
  conversationKey: string;
  capturedAt: string;
  messageCount: number;
  rawText: string;
  summary: string;
  status: CaptureStatus;
  errorMessage: string;
  processingStartedAt: string | null;
  accountLabel: string;
  customerCode: string;
  revision: number;
  newCount: number;
  editedCount: number;
  changes: MessageChange[];
  scenario: Scenario;
  ruleVersion: string;
  analysisText: string;
  analysisScope: string;
  replyText: string;
  industryProfile: IndustryProfile;
  appliedIndustry: 'general' | 'apparel';
  replyStyle: ReplyStyle;
  replyLanguage: ReplyLanguage;
  lastMessage: string;
}
export interface CaptureListResponse { items: CaptureItem[] }
export interface IngestResponse {
  capture: CaptureItem; duplicate: boolean; newCount: number; editedCount: number;
}
export const analysisRequestSchema = z.object({
  scenario: z.enum(SCENARIOS),
  industryProfile: z.enum(INDUSTRY_PROFILES).optional(),
  replyStyle: z.enum(REPLY_STYLES).optional(),
  replyLanguage: z.enum(REPLY_LANGUAGES).optional(),
});
export type AnalysisRequest = z.infer<typeof analysisRequestSchema>;
export interface ClaimResponse { claimed: boolean; capture: CaptureItem; lease: string | null }
export const summaryUpdateSchema = z.object({
  lease: z.string().datetime(),
  status: z.enum(['completed', 'failed', 'superseded']),
  summary: z.string().max(12000).default(''),
  replyText: z.string().max(8000).default(''),
  errorMessage: z.string().max(1000).default(''),
}).refine((value) => value.status !== 'completed' || value.summary.trim().length > 0,
  '总结结果不能为空');
export type SummaryUpdate = z.infer<typeof summaryUpdateSchema>;

export const extensionHealthSchema = z.object({
  enabled: z.boolean(), boundTitle: z.string().default(''), version: z.string().default(''),
  lastCheckedAt: z.string().default(''), lastSyncAt: z.string().default(''),
  lastError: z.string().default(''), lastNotice: z.string().default(''),
  lastCount: z.number().default(0), lastWarning: z.string().default(''),
});
export type ExtensionHealth = z.infer<typeof extensionHealthSchema>;

export const WORKSPACE_STATE_KEY = '__system_workspace_v1__';

export const CUSTOMER_STAGES = [
  'discovery',
  'quotation',
  'sampling',
  'negotiation',
  'production',
  'aftersales',
] as const;
export type CustomerStage = (typeof CUSTOMER_STAGES)[number];
export const isCustomerStage = (value: string): value is CustomerStage =>
  (CUSTOMER_STAGES as readonly string[]).includes(value);
export const CUSTOMER_STAGE_LABELS: Record<CustomerStage, string> = {
  discovery: '需求沟通',
  quotation: '询价待报',
  sampling: '打样开发',
  negotiation: '异议洽谈',
  production: '大货跟单',
  aftersales: '售后跟进',
};

export const CUSTOMER_PRIORITIES = ['high', 'medium', 'low'] as const;
export type CustomerPriority = (typeof CUSTOMER_PRIORITIES)[number];
export const CUSTOMER_PRIORITY_LABELS: Record<CustomerPriority, string> = {
  high: 'A级重点',
  medium: 'B级常规',
  low: 'C级培育',
};

export const BITABLE_SYNC_STATUSES = ['unsynced', 'synced', 'updated', 'failed'] as const;
export type BitableSyncStatus = (typeof BITABLE_SYNC_STATUSES)[number];
export const BITABLE_SYNC_STATUS_LABELS: Record<BitableSyncStatus, string> = {
  unsynced: '未同步',
  synced: '已同步多维表',
  updated: '待更新同步',
  failed: '同步失败',
};

export const customerRecordSchema = z.object({
  id: z.string().min(1).max(120),
  conversationKey: z.string().max(128).default(''),
  customerName: z.string().min(1).max(200),
  company: z.string().max(200).default('待确认'),
  country: z.string().max(100).default('待确认'),
  contactHandle: z.string().max(160).default('待确认'),
  category: z.string().max(200).default('待确认'),
  specSummary: z.string().max(2000).default('待确认'),
  targetQty: z.number().min(0).max(10000000).default(0),
  targetPrice: z.string().max(120).default('待确认'),
  tradeTerm: z.string().max(60).default('FOB'),
  stage: z.enum(CUSTOMER_STAGES).default('discovery'),
  priority: z.enum(CUSTOMER_PRIORITIES).default('medium'),
  coreDemand: z.string().max(1000).default(''),
  missingPoints: z.string().max(1000).default(''),
  quoteNeeded: z.boolean().default(false),
  nextAction: z.string().max(1000).default(''),
  bitableSyncStatus: z.enum(BITABLE_SYNC_STATUSES).default('unsynced'),
  bitableRecordId: z.string().max(120).default(''),
  lastSyncedAt: z.string().max(64).default(''),
  lastSyncError: z.string().max(300).default(''),
  updatedAt: z.string().max(64),
  notes: z.string().max(2000).default(''),
});
export type CustomerRecord = z.infer<typeof customerRecordSchema>;

export const bitableFieldMappingSchema = z.object({
  customerName: z.string().max(80).default('客户名称'),
  company: z.string().max(80).default('公司/品牌'),
  country: z.string().max(80).default('国家/地区'),
  category: z.string().max(80).default('询盘品类'),
  specSummary: z.string().max(80).default('规格要求'),
  targetQty: z.string().max(80).default('意向数量'),
  targetPrice: z.string().max(80).default('目标价/预算'),
  stage: z.string().max(80).default('跟进阶段'),
  nextAction: z.string().max(80).default('下一步动作'),
});
export type BitableFieldMapping = z.infer<typeof bitableFieldMappingSchema>;

export const bitableConfigSchema = z.object({
  enabled: z.boolean().default(true),
  bitableUrl: z.string().max(500).default(''),
  baseName: z.string().max(120).default(''),
  appToken: z.string().max(120).default(''),
  tableId: z.string().max(120).default(''),
  tableName: z.string().max(120).default('外贸客户询盘与跟进台账'),
  customerTableId: z.string().max(120).default(''),
  quoteTableId: z.string().max(120).default(''),
  autoSyncOnExtract: z.boolean().default(true),
  fieldMapping: bitableFieldMappingSchema.default({
    customerName: '客户名称',
    company: '公司/品牌',
    country: '国家/地区',
    category: '询盘品类',
    specSummary: '规格要求',
    targetQty: '意向数量',
    targetPrice: '目标价/预算',
    stage: '跟进阶段',
    nextAction: '下一步动作',
  }),
  lastSyncedAt: z.string().max(64).default(''),
  lastSyncError: z.string().max(300).default(''),
});
export type BitableConfig = z.infer<typeof bitableConfigSchema>;

export interface BitableSyncErrorItem {
  id: string;
  name: string;
  message: string;
}

export interface BitableSyncResult {
  total: number;
  synced: number;
  failed: number;
  errors: BitableSyncErrorItem[];
}

export interface BitableConnectionStatus {
  configured: boolean;
  customersReady: boolean;
  quotesReady: boolean;
  baseName: string;
  baseUrl: string;
  customerTableId: string;
  quoteTableId: string;
  lastSyncedAt: string;
  lastSyncError: string;
  pendingCustomers?: number;
  pendingQuotes?: number;
}

export const QUOTE_CURRENCIES = ['USD', 'CNY', 'EUR'] as const;
export type QuoteCurrency = (typeof QUOTE_CURRENCIES)[number];
export const TRADE_TERMS = ['EXW', 'FOB', 'CIF', 'DDP'] as const;
export type TradeTerm = (typeof TRADE_TERMS)[number];
export const QUOTE_RECORD_STATUSES = ['draft', 'sent', 'negotiating', 'accepted', 'expired'] as const;
export type QuoteRecordStatus = (typeof QUOTE_RECORD_STATUSES)[number];
export const QUOTE_RECORD_STATUS_LABELS: Record<QuoteRecordStatus, string> = {
  draft: '草稿待发',
  sent: '已发报价',
  negotiating: '客户议价',
  accepted: '已确认价格',
  expired: '历史归档',
};

export const quoteTierSchema = z.object({
  minQty: z.number().min(1).max(10000000),
  unitPrice: z.number().min(0).max(1000000).nullable(),
  leadTimeDays: z.number().min(1).max(365).nullable(),
  note: z.string().max(200).default(''),
});
export type QuoteTier = z.infer<typeof quoteTierSchema>;

export const quoteAddonSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  priceDelta: z.number().min(-10000).max(100000).nullable(),
  pricingBasis: z.enum(['perUnit', 'perOrder']).optional(),
  note: z.string().max(200).default(''),
});
export type QuoteAddon = z.infer<typeof quoteAddonSchema>;

export const quoteRuleSchema = z.object({
  isDemo: z.boolean().optional(),
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  categoryCode: z.string().min(1).max(80),
  keywords: z.array(z.string().max(60)).max(30).default([]),
  currency: z.enum(QUOTE_CURRENCIES).default('USD'),
  unit: z.string().max(30).default('件'),
  moq: z.number().int().min(1).max(1000000).default(1),
  belowMoqSurcharge: z.number().min(0).max(100000).default(0),
  sampleFee: z.number().min(0).max(100000).nullable().default(null),
  sampleLeadDays: z.number().min(1).max(120).nullable().default(null),
  tiers: z.array(quoteTierSchema).min(1).max(10),
  addons: z.array(quoteAddonSchema).max(20).default([]),
  tradeTermDeltas: z.object({
    EXW: z.number().min(-100000).max(100000).default(0),
    FOB: z.number().min(-100000).max(100000).default(0),
    CIF: z.number().min(-100000).max(100000).default(0),
    DDP: z.number().min(-100000).max(100000).default(0),
  }),
  validityDays: z.number().min(1).max(180).default(15),
  paymentTerm: z.string().max(200).default(''),
  notes: z.string().max(1000).default(''),
  applicability: z.string().max(1000).optional(),
  samplePolicy: z.string().max(500).optional(),
  leadTimeNote: z.string().max(500).optional(),
  belowMoqPolicy: z.enum(['surcharge', 'review', 'block']).optional(),
  allowedTradeTerms: z.array(z.enum(TRADE_TERMS)).min(1).optional(),
  sourceText: z.string().max(24000).optional(),
  sourceName: z.string().max(200).optional(),
  internalReference: z.string().max(3000).optional(),
  enabled: z.boolean().default(false),
}).superRefine((rule, context) => {
  if (!rule.enabled) return;
  if (!rule.name.trim() || !rule.unit.trim()) {
    context.addIssue({ code: 'custom', path: ['name'], message: '启用前请填写规则名称和计价单位' });
  }
  if (rule.tiers.some(tier => tier.unitPrice === null || tier.unitPrice <= 0)) {
    context.addIssue({ code: 'custom', path: ['tiers'], message: '启用前请填写大于零的阶梯单价' });
  }
  if (new Set(rule.tiers.map(tier => tier.minQty)).size !== rule.tiers.length) {
    context.addIssue({ code: 'custom', path: ['tiers'], message: '阶梯起始数量不能重复' });
  }
  if (rule.addons.some(addon => !addon.label.trim() || addon.priceDelta === null)) {
    context.addIssue({ code: 'custom', path: ['addons'], message: '启用前请补齐费用名称和金额' });
  }
});
export type QuoteRule = z.infer<typeof quoteRuleSchema>;

export const historicalQuoteSchema = z.object({
  id: z.string().min(1).max(120),
  conversationKey: z.string().max(128).default(''),
  customerName: z.string().min(1).max(200),
  company: z.string().max(200).default(''),
  ruleId: z.string().max(80).default(''),
  productName: z.string().min(1).max(200),
  specDetail: z.string().max(1000).default(''),
  quantity: z.number().min(1).max(10000000),
  currency: z.enum(QUOTE_CURRENCIES).default('USD'),
  unitPrice: z.number().min(0).max(1000000),
  totalAmount: z.number().min(0).max(1000000000),
  tradeTerm: z.enum(TRADE_TERMS).default('FOB'),
  sampleFee: z.number().min(0).max(100000).default(0),
  leadTimeDays: z.number().min(1).max(365).default(15),
  paymentTerm: z.string().max(200).default(''),
  status: z.enum(QUOTE_RECORD_STATUSES).default('sent'),
  quoteTextZh: z.string().max(4000).default(''),
  quoteTextEn: z.string().max(4000).default(''),
  quotedAt: z.string().max(64),
  remarks: z.string().max(1000).default(''),
  bitableSyncStatus: z.enum(BITABLE_SYNC_STATUSES).default('unsynced'),
  bitableRecordId: z.string().max(120).default(''),
  lastSyncedAt: z.string().max(64).default(''),
  lastSyncError: z.string().max(300).default(''),
});
export type HistoricalQuote = z.infer<typeof historicalQuoteSchema>;

export const DOC_CATEGORIES = ['product', 'pricing', 'quality', 'delivery', 'aftersales', 'script'] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];
export const DOC_CATEGORY_LABELS: Record<DocCategory, string> = {
  product: '产品与面料工艺',
  pricing: '报价与MOQ政策',
  quality: '质检与测试标准',
  delivery: '交期与贸易物流',
  aftersales: '售后与赔付规范',
  script: '外贸标准话术库',
};

export const DOC_TYPES = ['feishu-wiki', 'feishu-docx', 'feishu-sheet', 'manual-rule'] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const DOC_TYPE_LABELS: Record<DocType, string> = {
  'feishu-wiki': '飞书知识库 Wiki',
  'feishu-docx': '飞书云文档 Docx',
  'feishu-sheet': '飞书电子表格 Sheet',
  'manual-rule': '系统内置规范',
};

export const docBindingSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  docType: z.enum(DOC_TYPES).default('feishu-wiki'),
  url: z.string().max(500).default(''),
  category: z.enum(DOC_CATEGORIES).default('product'),
  summaryRules: z.string().max(6000),
  sourceKind: z.enum(['legacy', 'manual', 'feishu-sync', 'text-import', 'prepared-snapshot']).optional(),
  chunks: z.array(z.object({
    id: z.string().max(140),
    heading: z.string().max(200),
    text: z.string().max(1200),
    keywords: z.array(z.string().max(60)).max(1000),
  })).max(200).optional(),
  indexHash: z.string().max(100).optional(),
  indexedAt: z.string().max(64).optional(),
  reviewStatus: z.enum(['draft', 'approved']).optional(),
  isDemo: z.boolean().optional(),
  sourceText: z.string().max(60000).optional(),
  sourceUrl: z.string().max(500).optional(),
  sourceVersion: z.string().max(100).optional(),
  sourceHash: z.string().max(100).optional(),
  summarySourceHash: z.string().max(100).optional(),
  syncedAt: z.string().max(64).optional(),
  approvedAt: z.string().max(64).optional(),
  enabled: z.boolean().default(true),
  updatedAt: z.string().max(64),
});
export type DocBinding = z.infer<typeof docBindingSchema>;

export const knowledgeItemSchema = z.object({
  isDemo: z.boolean().optional(),
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  category: z.enum(DOC_CATEGORIES).default('product'),
  triggerKeywords: z.string().max(1000).default(''),
  ruleContent: z.string().max(3000),
  question: z.string().max(500).optional(),
  similarQuestions: z.string().max(2000).optional(),
  sourceDocId: z.string().max(100).optional(),
  reviewStatus: z.enum(['draft', 'approved']).optional(),
  isTemplate: z.boolean().optional(),
  standardReplyZh: z.string().max(2000).default(''),
  standardReplyEn: z.string().max(2000).default(''),
  sourceDocTitle: z.string().max(200).default(''),
  enabled: z.boolean().default(true),
  updatedAt: z.string().max(64),
});
export type KnowledgeItem = z.infer<typeof knowledgeItemSchema>;

export const searchProfileSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(100),
  triggerKeywords: z.string().max(1000),
  domains: z.string().max(1000).default(''),
  instruction: z.string().max(1500),
  freshnessHours: z.number().int().min(1).max(8760).default(168),
  enabled: z.boolean().default(true),
});
export type SearchProfile = z.infer<typeof searchProfileSchema>;

export const webSearchConfigSchema = z.object({
  enabled: z.boolean().default(true),
  autoSuggestTriggers: z.string().max(3000).default('OEKO-TEX, GOTS, AQL, 关税, 目的港, 汇率, 品牌背景, 尺码表, GSM'),
  defaultInstruction: z.string().max(3000).default('提炼与当前客户问题有关的外部事实，注明来源链接、发布日期与待核实项，不代替企业报价政策。'),
  injectIntoReply: z.boolean().default(true),
  profiles: z.array(searchProfileSchema).max(30).optional(),
  maxResultChars: z.number().int().min(200).max(4000).optional(),
  requireSource: z.boolean().optional(),
});
export type WebSearchConfig = z.infer<typeof webSearchConfigSchema>;

export const searchRecordSchema = z.object({
  id: z.string().min(1).max(120),
  conversationKey: z.string().max(128).default(''),
  query: z.string().min(1).max(500),
  instruction: z.string().max(6000).default(''),
  resultSummary: z.string().max(6000).default(''),
  attachedToReply: z.boolean().default(true),
  searchedAt: z.string().max(64),
  profileId: z.string().max(80).optional(),
  expiresAt: z.string().max(64).optional(),
  reviewStatus: z.enum(['draft', 'approved']).optional(),
  sourceUrls: z.array(z.string().url().max(1000)).max(20).optional(),
});
export type SearchRecord = z.infer<typeof searchRecordSchema>;

export const workspaceStateSchema = z.object({
  sharedVersion: z.string().max(100).optional(),
  knowledgeMode: z.enum(['production', 'demo']).optional(),
  bitableConfig: bitableConfigSchema,
  customers: z.array(customerRecordSchema).max(500),
  quoteRules: z.array(quoteRuleSchema).max(100),
  historicalQuotes: z.array(historicalQuoteSchema).max(500),
  docBindings: z.array(docBindingSchema).max(200),
  knowledgeItems: z.array(knowledgeItemSchema).max(1000),
  webSearchConfig: webSearchConfigSchema,
  searchRecords: z.array(searchRecordSchema).max(200),
  updatedAt: z.string().max(64),
});
export type WorkspaceState = z.infer<typeof workspaceStateSchema>;

export interface KnowledgeEvidence {
  id: string;
  title: string;
  type: 'document' | 'qa';
  url: string;
  text: string;
  score: number;
}
export interface DocumentSnapshot {
  title: string;
  content: string;
  url: string;
  version: string;
  syncedAt: string;
}
export interface KnowledgeConnectionStatus { configured: boolean; canSync: boolean; message: string }

export const saveReplyDraftSchema = z.object({
  replyText: z.string().min(1).max(8000),
  summary: z.string().max(12000).optional(),
});
export type SaveReplyDraftInput = z.infer<typeof saveReplyDraftSchema>;
