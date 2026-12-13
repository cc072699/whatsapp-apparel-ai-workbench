// ---- plugin:sales-reply-draft ----
// ============================================================
// 插件 sales-reply-draft (销售回复话术) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type SalesReplyDraftInput = {
  /** 销售配置、原文和沟通分析，均为参考数据 */
  context: string;
};

/**
 * const input: SalesReplyDraftInput = { context };
 * capabilityClient.load('sales-reply-draft').callStream<SalesReplyDraftOutput>('textGenerate', input)
 * 每个 chunk 就是下面这个扁平对象，字段名与 SalesReplyDraftOutput 一致，外面没有 data / choices / message 包装：
 *   {"content":"示例文本","response":"示例文本"}
 * 返回值可能是 AsyncIterable<chunk>，也可能是 { output: AsyncIterable<chunk> }，取流前先归一化。
 * 逐段累加：
 *   for await (const chunk of stream) { result += chunk.content ?? ''; }
 */
export type SalesReplyDraftOutput = {
  content: string;
  response?: string;
};
// ---- end:sales-reply-draft ----

// ---- plugin:customer-profile-extract ----
// ============================================================
// 插件 customer-profile-extract (客户档案与询盘要素提取) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type CustomerProfileExtractInput = {
  /** WhatsApp客户聊天记录原文与上下文 */
  chatText: string;
};

/**
 * const input: CustomerProfileExtractInput = { chatText };
 * capabilityClient.load('customer-profile-extract').call<CustomerProfileExtractOutput>('textToJson', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { category, targetPrice, tradeTerm, ... } = result;
 * 返回值形如：
 *   {"category":"示例文本","targetPrice":"示例文本","tradeTerm":"示例文本","stage":"示例文本","quoteNeeded":false,"customerName":"示例文本","country":"示例文本","contactHandle":"示例文本","specSummary":"示例文本","targetQty":0,"coreDemand":"示例文本","missingPoints":"示例文本","nextAction":"示例文本","company":"示例文本"}
 */
export type CustomerProfileExtractOutput = {
  /** 询盘产品品类或款式名称，未提及填待确认 */
  category: string;
  /** 客户提及的目标价或预算（保留币种与单位，未提及填待确认） */
  targetPrice: string;
  /** 贸易条款或交付方式（如EXW、FOB、DDP、快递，未提及填待确认） */
  tradeTerm: string;
  /** 当前跟进阶段（需求沟通、询价报价、打样开发、异议洽谈、大货生产、售后跟进） */
  stage: string;
  /** 客户当前是否正在询问价格、起订量或索要报价单 */
  quoteNeeded: boolean;
  /** 客户称呼或联系人姓名 */
  customerName: string;
  /** 国家、地区或目标市场，未提及填待确认 */
  country: string;
  /** 客户账号、手机号或邮箱标识，未提及填待确认 */
  contactHandle: string;
  /** 已确认规格要求汇总（材质面料、克重、颜色、尺码、Logo工艺、包装等） */
  specSummary: string;
  /** 客户预计采购数量（纯数字，未提及填0） */
  targetQty: number;
  /** 客户当前最核心的一句话诉求 */
  coreDemand: string;
  /** 当前影响报价或推进的关键缺失信息（最多3点，顿号分隔） */
  missingPoints: string;
  /** 建议业务员下一步具体跟进动作 */
  nextAction: string;
  /** 客户公司或品牌名称，未提及填待确认 */
  company: string;
};
// ---- end:customer-profile-extract ----

// ---- plugin:customer_digest_notify ----
// ============================================================
// 插件 customer_digest_notify (客户跟进总结推送) 的类型定义
// 由 get_plugin_ai_json 自动生成
// ============================================================

export type CustomerDigestNotifyInput = {
  /** 接收人的妙搭 userId 数组，每次按客户归属人传入 */
  receiverUserIds: string[];
  /** 飞书卡片标题 */
  cardTitle: string;
  /** 飞书卡片正文 markdown，最长 4500 字符 */
  cardContent: string;
};

/**
 * const input: CustomerDigestNotifyInput = { receiverUserIds, cardTitle, cardContent };
 * capabilityClient.load('customer_digest_notify').call<CustomerDigestNotifyOutput>('send_feishu_message', input)
 * 直接返回此类型，无 .data 包装，直接解构使用：
 * const { success } = result;
 * 返回值形如：
 *   {"success":false}
 */
export type CustomerDigestNotifyOutput = {
  success: boolean;
};
// ---- end:customer_digest_notify ----