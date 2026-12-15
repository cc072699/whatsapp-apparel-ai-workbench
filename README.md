# 跨境外贸 · AI 销售协同与智能报价平台（WhatsApp 外贸服装工作台）

> 🌐 **在线体验地址**：[http://111.230.229.175:3100](http://111.230.229.175:3100)　｜　📖 **项目演示说明书（飞书云文档）**：[点击查看完整面试评审版说明](https://gcnmxnk67v98.feishu.cn/docx/NZD1dTdEtoVAIpxZARacYeXRnrg)

> **案例背景与隐私说明**：本项目源自**外贸服装制造与工贸一体企业（汇黎服饰）真实业务落地项目**，聚焦跨境服装 OEM/ODM 团队在 WhatsApp 海外接单、买家筛查、ERP 核价、样衣选款与客户资产留存中的实际痛点。出于原客户商业机密与隐私数据保护，本仓库为脱敏后的二次升级改版（彻底剥离原私有低代码平台依赖，升级为**零 Docker 单进程本地生产架构 + 真实 OSINT 背调 + 飞书 Wiki Hybrid RAG + 确定性 ERP 核价引擎 + Chrome MV3 四合一悬浮插件**）。

---

## 一、项目定位与业务全景

传统外贸服装业务员在 WhatsApp 跟单时，往往要在聊天软件、Excel 报价表、网盘样衣图、公司文档和 CRM 表格之间来回切换，不仅效率低，还极易出现**漏算整单开版费、错报亏损底价、盲目给低质询盘寄免费样衣、人员变动导致客资流失**等问题。

本系统让业务员围绕一条 WhatsApp 海外询盘，在不乱切屏的前提下跑通 **「接单回复 → 买家背调 → 3D 样衣找款 → ERP 精准核价出 PI → 飞书多维表沉淀」** 完整闭环：

![真实单据流转信息图](./docs/assets/order-journey-infographic.png)

| 核心痛点 | 传统手工做法 | 本系统落地方案与效果 |
| --- | --- | --- |
| **回复慢、口径不一** | 翻旧聊天与文档，新人怕报错 MOQ/交期，单次回复耗时 15 分钟 | 自动提取需求 + 飞书 Wiki Hybrid RAG 实时命中公司政策，秒级拟定双语回复 |
| **买家真伪难辨** | 仅凭头像与几句聊天盲猜实力，常遇到白嫖免费样衣或套价中介 | 30 秒真实 OSINT 背调（独立站/零售价格带/邮箱 MX/号码归属），先定性再报价 |
| **核价易算错亏本** | Excel 手算易把“整单开版费”乘以件数，或漏算工艺加价 | 16 套服装 BOM 确定性公式锁死算价，内部毛利红线（`<18%`）预警，30 秒出 Formal PI |
| **客资散落私人手机** | 客户资料与历史报价留在个人 WhatsApp，离职即客户断档 | 本地嵌入式 PostgreSQL 私有落盘 + 双向同步飞书多维表，超 24h 跟进自动预警 |

---

## 二、核心功能模块详解

### 1. WhatsApp Web Chrome MV3 四合一悬浮插件（`extension/`）
打开 WhatsApp Web 点选任意客户聊天，页面右侧自动出现悬浮协同抽屉，免切屏完成 4 大高频动作：
- **AI 回复**：双轨采集当前会话末尾消息（强绑定会话 ID 防切窗串号），支持中英文切换，生成话术后**仅回填至输入框、由人工审核发送**（Human-in-the-Loop 防封号）。
- **快速报价**：同步后台 16 套服装 ERP 核价主数据，选款、填件数、勾工艺即可一键生成规范中英文报价文本。
- **实时背调**：自动嗅探聊天中的品牌名、域名、邮箱与国际号码，不离开聊天窗查看买家可信度与破冰问题。
- **客户建档**：自动提取客户要素，确认后一键写入本地台账并同步飞书多维表格。

### 2. 销售工作台 + 飞书 Wiki 企业知识库（Hybrid RAG）
- 顶部 4 阶段跟进进度条（`初步接洽 → 询价核算 → 寄样确认 → 商务签约`），中间自动拆解客户核心诉求并展示**飞书 Wiki Top-4 权威政策依据（附原文直达链接）**。
- 支持一键流式重新拟定回复、从样衣库插入推荐款式规格，右侧一键联动「背调」「带参去核价」「同步飞书多维表」。

![销售工作台实战视图](./docs/assets/01-workbench-annotated.png)

![飞书 Wiki 知识库混合检索](./docs/assets/06-wiki-rag-annotated.png)

### 3. 主动客户背调中心（真实 OSINT · 零虚构）
- 支持输入**品牌/公司名、官网域名、企业邮箱或国际手机号**主动发起核验（无需等客户在聊天里发全资料）。
- 并行调用国际号码解析（`libphonenumber-js`）、DNS MX 邮箱服务商识别、IETF RDAP 域名注册查询与官网正文抓取（`Jina Reader` / `Firecrawl`），提取独立站电商栈（如 Shopify）与**终端零售价格带**，再由大模型综合定性并给出破冰策略与首轮反问清单；**查不到的字段如实标注，绝不编造**。

![客户背调报告示例](./docs/assets/02-due-diligence-annotated.png)

### 4. 商机与核价（ERP 级确定性算价 + Formal PI）
- 内置 **16 套外贸服装 OEM/ODM 标准核价主数据**（420G/380G 卫衣、260G/180G T 恤、Polo、牛津纺衬衫、双排扣风衣、羊毛西装、3L 压胶冲锋衣、羽绒服、牛仔夹克、美利奴毛衣、摇粒绒、棒球夹克、卫裤、工装裤），支持在线增删改。
- **单件工艺费 vs 整单开版费严格隔离**：如「胸口发泡刺绣（按件 +USD 1.65）」与「绣花制版打带费（整单仅收 1 次 +USD 120）」物理拆账，杜绝错算。
- **内部毛利红线与出口装箱测算**：输入工贸底价与汇率，实时反推内部毛利率（`<18%` 红灯预警，绝不透出给客户），自动计算**出口箱数、总毛重（kg）、海空运体积（CBM）与海关 HS 编码**。
- **一键导出 A4 标准英文形式发票（Formal PI）**：支持自定义出口商英文抬头、付款/打样/AQL 2.5 验货条款，直接浏览器打印或另存 PDF 发给海外买家。

![商机与核价界面](./docs/assets/03-erp-quote-annotated.png)

![标准英文形式发票 Formal PI](./docs/assets/04-formal-pi-annotated.png)

### 5. 3D 无模特高清样衣库（16 款棚拍 + AI 自然语言找款）
- 内置 16 款纯白底 3D 隐形人台（Ghost Mannequin）无模特高清水洗棚拍样衣，款号与 ERP 核价主数据一一对应。
- 支持业务员输入大白话自然语言（例如“防风防水冲锋衣或重磅卫衣，适合秋冬外贸定制”）智能筛款，上传新样衣可自动多模态识图打标，并预留独立图片模型网关支持「AI 智能改款 / 图片编辑」。

![3D 样衣库 AI 自然语言找款](./docs/assets/05-sample-library-annotated.png)

### 6. 客户台账与飞书多维表格双向同步
- 顶部提供 5 维经营漏斗看板（建档客户总数、高优/待核价、打样/大货推进中、在途商机总额、**超 24 小时待跟进预警**），支持导出 CSV 与一键跳转工作台/核价/背调。
- 支持通过 `lark-cli` 或飞书自建应用凭证一键自动创建并绑定团队飞书多维表格（含「客户台账」与「ERP 报价单台账」双表），实现客户与报价实时双向沉淀。

![客户台账与飞书多维表同步](./docs/assets/07-customers-annotated.png)

---

## 三、技术架构与核心工程决策

本项目的核心设计原则是：**让大模型负责最擅长的意图理解、知识综合与外语润色，把算价公式、风控边界与数据主权全部锁进确定性代码里。**

![核心技术架构与数据边界](./docs/assets/tech-dataflow-infographic.png)

1. **AI 与确定性算价物理隔离**
   - 大模型仅负责会话摘要、需求要素提取与回复拟定；所有价格、阶梯折扣、单件/整单费拆账、内部毛利率与装箱 CBM 均由 `shared/erp-quote-rules.ts` 与 `shared/quote-engine.ts` 纯确定性代码计算，彻底消除大模型“算错账”的幻觉风险。
   - 统一 LLM 网关（`local-runtime/server-core/llm-gateway.ts`）支持 OpenAI 兼容协议、主备模型自动 Failover、长对话头尾折叠防超时以及 SSE 实时流式推送。
2. **飞书 Wiki 双路 Hybrid RAG（BM25 + 语义向量 + RRF）**
   - `server/wiki-rag/` 递归同步飞书知识空间文档并按 Markdown 标题感知切片；检索时并行执行 **BM25 精准关键词召回** 与 **256 维领域语义向量召回**，通过 **RRF（Reciprocal Rank Fusion）** 融合排序，约 60ms 返回 Top-4 权威片段与原文链接，直接注入工作台回复上下文。
3. **真实 OSINT 证据链（零编造约束）**
   - `server/due-diligence/` 并行执行 `libphonenumber-js` 号码解析、Node `dns.resolveMx` 邮箱域名校验、IETF RDAP 注册年限查询与 `Jina Reader / Firecrawl` 官网正文抓取，先拿到真实网页信号再交由大模型研判，缺失信号明确提示，严禁编造企业背景。
4. **防串号防封号采集 + 零 Docker 嵌入式本地架构**
   - Chrome MV3 插件采用 `WAWebCollections` + DOM 双轨采集，严格绑定 `conversationKey` / JID 并在切窗时中止旧任务；坚持只回填发送框、不自动发送，规避 WhatsApp 账号风控。
   - 后端采用单进程 **NestJS + React SPA + 嵌入式 PostgreSQL（PGlite）**，无需安装 Docker 或外部数据库，即可将敏感聊天记录与工厂底价私有落盘在本地 `data/pgdata/`，同时通过飞书 OpenAPI / `lark-cli` 与企业飞书生态双向打通。

---

## 四、项目目录结构

```text
whatsapp-sales-workbench-local/
├── client/                     # React + Vite + Tailwind + shadcn/ui 前端工作台
│   └── src/pages/
│       ├── captures/           # 销售工作台、客户台账、客户背调、ERP 核价、知识库与设置页
│       ├── archive/            # 聊天全量档案与智能纪要
│       └── samples/            # 3D 样衣库、AI 自然语言找款、详情与改款页
├── server/                     # NestJS 后端业务模块
│   ├── captures/               # 会话抓取、工作台状态、飞书多维表双向同步
│   ├── due-diligence/          # 真实 OSINT + LLM 客户背调服务
│   ├── wiki-rag/               # 飞书 Wiki 递归同步与 Hybrid RAG 检索引擎
│   ├── archive/                # 会话幂等归档、纪要生成与飞书文档导出
│   └── samples/                # 样衣库本地存储与识图/生图能力路由
├── shared/                     # 前后端共享类型、16 套服装 ERP BOM 规则与确定性算价引擎
├── local-runtime/              # 本地独立运行时（嵌入式 PGlite、LLM 网关、能力适配层）
├── extension/                  # Chrome MV3 WhatsApp 四合一悬浮插件（含 34 项单元测试）
├── data/                       # 本地持久化数据（含 16 款 3D 样衣棚拍图，pgdata 已 gitignore）
├── docs/assets/                # 文档信息图与标注版实机截图
├── scripts/                    # 本地启动脚本（start-local.cjs）与打包脚本
└── .env.example                # 环境变量配置模板
```

---

## 五、本地快速启动（零 Docker）

### 1. 环境要求
- **Node.js 20+**（Windows / macOS / Linux 均可，无需 Docker，无需单独安装 PostgreSQL）
- **浏览器**：Chrome / Microsoft Edge / Ego Browser（用于加载 WhatsApp 悬浮插件）

### 2. 安装依赖、构建并启动

```bash
# 1. 克隆仓库并进入目录
git clone https://github.com/cc072699/whatsapp-apparel-ai-workbench.git
cd whatsapp-apparel-ai-workbench

# 2. 复制环境变量模板（按需填入大模型 Key）
cp .env.example .env

# 3. 安装依赖
npm install --legacy-peer-deps

# 4. 构建前端与 NestJS 服务端
npm run build

# 5. 单进程启动本地协同工作台（默认 http://127.0.0.1:3100）
npm start
```

> 启动后浏览器访问 **http://127.0.0.1:3100/** 即可使用完整工作台，也可以在左侧「模型与配置」页面可视化填写并热保存各项 Key（无需手工改 `.env`）。

### 3. 环境变量说明（`.env`）

| 变量名 | 是否必填 | 说明 |
| --- | --- | --- |
| `PORT` | 否 | 本地服务端口，默认 `3100` |
| `LLM_API_KEY` | **推荐** | OpenAI 兼容大模型 API Key（支持 SenseNova / DeepSeek / Moonshot / OpenAI 等） |
| `LLM_BASE_URL` | **推荐** | 模型网关地址，例如 `https://api.deepseek.com/v1` |
| `LLM_FAST_MODEL` | 否 | 日常回复与检索模型名（默认 `sensenova-6.8-flash-lite`） |
| `LLM_STRONG_MODEL` | 否 | 复杂背调研判与多模态识图模型名（默认 `sensenova-6.8-flash`） |
| `LLM_FALLBACK_API_KEY` / `BASE_URL` / `MODEL` | 否 | 备用模型网关，主模型限流或异常时自动无缝 Failover |
| `IMAGE_API_KEY` / `IMAGE_BASE_URL` / `IMAGE_MODEL` | 否 | 独立图片模型网关（用于样衣「AI 智能改款 / 抠图」，未配置不影响浏览与找款） |
| `JINA_API_KEY` / `TAVILY_API_KEY` | 否 | 客户背调联网增强 Key（不填也可使用免费通道与官网直抓） |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | 否 | 飞书自建应用凭证（若本机已登录 `lark-cli auth login`，可直接免密打通飞书 Wiki 与多维表） |

### 4. 加载 Chrome MV3 扩展插件
1. 打开浏览器扩展管理页：`chrome://extensions/`（或 `edge://extensions/`）。
2. 开启右上角 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选择本项目的 `extension/` 目录即可（默认自动连接 `http://127.0.0.1:3100/`）。
4. 打开 [WhatsApp Web](https://web.whatsapp.com/) 并点选任意联系人，右侧将自动展开四合一 AI 销售协同抽屉。

---

## 六、测试与质量验证

```bash
# 运行 Chrome 扩展 34 项自动化单元测试（采集、防串号、报价、背调交互）
node --test extension/tests/*.test.mjs

# 前后端 TypeScript 类型检查
npm run type:check

# 查看本地运行健康状态（PGlite / LLM / Wiki RAG / 样衣库 / 飞书绑定）
curl http://127.0.0.1:3100/api/local-capabilities/health
```

---

## License

MIT License
