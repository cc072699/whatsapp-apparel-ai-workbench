# 多维表格同步设计（客户台账 / 报价记录）

> 状态：已实施并完成线上写入验收
> 适用应用：`app_17hehnq30t9`（客户租户 `icnokrxuxiqu`）
> 说明：Base 已创建并共享给应用；当前客户表已有 2 条真实客户，未写入任何演示数据。

## 1. 现状结论

- 客户 Base 已创建：`服装业务 · 外贸客户台账`，并已共享给客户 CLI 应用 `cli_aa63537cf9389d28`。
- `客户台账`（`tblgZFmW3Jq3GUAP`，19 个字段）与 `报价记录`（`tblQyurkljSkv9N9`，22 个字段）均已建好；客户表当前 2 条真实记录，报价表当前 0 条记录。
- 后端已接入真实 Bitable API，删除假的 `rec_xxx` 生成逻辑；同步失败会保留错误摘要，不再伪造成功。
- 线上真实客户 2 条（`cc`、`Liam Carter · 英国服饰品牌`），演示客户 2 条（`cust-sample-*`）与演示报价 2 条（`hq-001`、`hq-002`）不写入正式 Base。
- 线上验收已通过：服务端应用身份可读写客户 Base，真实客户同步、演示数据跳过、重复同步幂等均已验证。

## 2. 设计假设

以下为默认方案，若与实际业务不符需在实施前调整：

1. Base 建在陈超华（客户租户）云空间根目录，共享给实际使用该应用的销售成员。
2. 第一期只同步两类业务流水：客户台账、报价记录。
3. 同步方向为单向 App → Base；Base 中的手工修改会在下次同步时被应用数据覆盖。
4. 保存客户时自动同步，同时保留手动“同步全部”；报价保存后同样自动同步。
5. 聊天档案、知识库文档、核价规则不进入 Base。

## 3. Base 结构

### 3.1 Base

- 名称：`服装业务 · 外贸客户台账`
- App Token：`N83XbyxrUajMWusFi0OcC7NXnfT`
- URL：`[原部署地址省略]
- 时区：`Asia/Shanghai`
- 客户表：`tblgZFmW3Jq3GUAP`
- 报价表：`tblQyurkljSkv9N9`

### 3.2 表一：客户台账

字段全部来自现有 `CustomerRecord`，不新增业务字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| 客户编号 | 文本（主字段） | 直接使用真实的 `customer.id`，不再派生 `HLKH-...` |
| 客户名称 | 文本 | `customerName` |
| 公司/品牌 | 文本 | `company` |
| 国家/地区 | 文本 | `country` |
| 联系方式 | 文本 | `contactHandle`，保留 `+44` 等原始格式 |
| 询盘品类 | 文本 | `category` |
| 规格要求 | 多行文本 | `specSummary` |
| 意向数量 | 数字（整数） | `targetQty`；缺失或为 0 时不写入，避免把未知数量写成 0 |
| 目标价 | 文本 | `targetPrice`，保留 `USD 4.50 / pc` 这类原文 |
| 贸易条款 | 单选 | EXW / FOB / CIF / DDP |
| 跟进阶段 | 单选 | 需求沟通 / 询价待报 / 打样开发 / 异议洽谈 / 大货跟单 / 售后跟进 |
| 优先级 | 单选 | A级重点 / B级常规 / C级培育 |
| 核心需求 | 多行文本 | `coreDemand` |
| 待确认项 | 多行文本 | `missingPoints` |
| 下一步动作 | 多行文本 | `nextAction` |
| 负责人 | 文本 | 由服务端从当前登录人写入 |
| 最近更新 | 日期时间 | `updatedAt` |
| 应用记录ID | 文本 | `customer.id`，同步幂等键 |
| 同步时间 | 日期时间 | 最后一次成功同步时间 |

### 3.3 表二：报价记录

字段来自现有 `HistoricalQuote`：

| 字段 | 类型 | 说明 |
|---|---|---|
| 报价单号 | 文本（主字段） | `quote.id` |
| 客户名称 | 文本 | `customerName` |
| 客户标识 | 文本 | `conversationKey`，用于关联客户 |
| 公司/品牌 | 文本 | `company` |
| 产品/品类 | 文本 | `productName` |
| 规格明细 | 多行文本 | `specDetail` |
| 数量 | 数字（整数） | `quantity` |
| 币种 | 单选 | USD / CNY / EUR |
| 单价 | 数字（2 位小数） | `unitPrice` |
| 总金额 | 数字（2 位小数） | `totalAmount` |
| 贸易条款 | 单选 | EXW / FOB / CIF / DDP |
| 打样费 | 数字（2 位小数） | `sampleFee` |
| 交期（天） | 数字（整数） | `leadTimeDays` |
| 付款方式 | 文本 | `paymentTerm` |
| 报价状态 | 单选 | 草稿待发 / 已发报价 / 客户议价 / 已确认价格 / 历史归档 |
| 报价时间 | 日期时间 | `quotedAt` |
| 中文话术 | 多行文本 | `quoteTextZh` |
| 英文话术 | 多行文本 | `quoteTextEn` |
| 备注 | 多行文本 | `remarks` |
| 负责人 | 文本 | 当前登录人 |
| 应用报价ID | 文本 | `quote.id`，同步幂等键 |
| 同步时间 | 日期时间 | 最后一次成功同步时间 |

### 3.4 视图

客户台账：

- `全部客户`：默认表格视图。
- `按阶段`：按「跟进阶段」分组。
- `待推进`：筛选「下一步动作」不为空，按最近更新倒序。

报价记录：

- `全部报价`：按报价时间倒序。
- `最近 30 天`：报价时间在最近 30 天内。
- `待确认`：报价状态为「已发报价」或「客户议价」。

## 4. 同步架构

### 4.1 写入身份

服务端使用应用身份（tenant access token）写入，不依赖浏览器登录态：

- 环境变量：`FEISHU_BASE_APP_ID`、`FEISHU_BASE_APP_SECRET`。
- 令牌接口：`POST /open-apis/auth/v3/tenant_access_token/internal`。
- 令牌内存缓存，提前 5 分钟刷新；遇到失效码时强制刷新一次再重试。
- 应用机器人必须被加入 Base 协作者并授予可编辑权限。
- 未配置凭证时，同步接口返回“未配置多维表凭证”，前端显示未连接，不伪造成功。
- 应用身份必须开通以下 tenant scopes，并在开放平台发布后生效：
  `base:record:read`、`base:record:retrieve`、`base:record:create`、`base:record:update`、`base:field:read`、`base:table:read`、`base:app:read`。
- `records/search` 查询使用 `base:record:retrieve`，不能只用 `base:record:read` 代替。
- 权限申请入口：
  `https://open.feishu.cn/page/scope-apply?clientID=cli_aa63537cf9389d28&scopes=base%3Arecord%3Aread%2Cbase%3Arecord%3Aretrieve%2Cbase%3Arecord%3Acreate%2Cbase%3Arecord%3Aupdate%2Cbase%3Afield%3Aread%2Cbase%3Atable%3Aread%2Cbase%3Aapp%3Aread`
- 仅授权用户身份（`--as user`）不会让服务端 tenant token 获得权限；两者必须分开核对。
- 2026-11-06 已使用客户应用身份完成验证：客户表成功写入 2 条真实客户，`cust-sample-*` 未写入；报价表仅有演示报价 `hq-001/hq-002`，同步时正确跳过；重复同步后客户记录数不变。

### 4.2 幂等与更新

- 客户唯一键：`应用记录ID = customer.id`。
- 报价唯一键：`应用报价ID = quote.id`。
- 已保存 `bitableRecordId` 时直接按记录 ID 更新；只有收到 404 / `1254041`（记录不存在）才回退为按唯一键查找，找不到则重建。
- 权限错误、字段错误、限流错误、网络错误不得触发重建，避免产生重复行。
- 首次同步按唯一键过滤查询（`page_size=1`），存在则更新，不存在则创建。
- 同一用户的同步任务串行执行，避免双击产生重复行。

### 4.3 批量与限流

- 单次批量最多处理 200 条，按顺序提交，批次间隔 100ms。
- 遇到限流码 `1254291` 时指数退避重试 3 次（0.5s / 1s / 2s）。
- 单条失败不回滚整批，返回成功/失败清单。
- 批量结果结构：`{ total, synced, failed, errors: [{ id, name, message }] }`。

### 4.4 失败与状态

在现有三种状态上增加 `failed`：

| 状态 | 含义 | 触发 |
|---|---|---|
| `unsynced` | 未同步 | 新记录或从未成功同步 |
| `synced` | 已同步 | 最近一次同步成功 |
| `updated` | 待更新 | 应用内修改后尚未再次同步 |
| `failed` | 同步失败 | 接口报错，保留错误摘要 |

新增字段：

- `lastSyncError`：最近一次错误摘要，最多 300 字。
- 报价记录补齐 `bitableSyncStatus / bitableRecordId / lastSyncedAt / lastSyncError`。

失败时不得写入 `synced`，也不得生成占位记录 ID。

## 5. 接口设计

在现有 `captures` 控制器下新增：

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/bitable/status` | 返回是否配置、Base 链接、最近同步时间、待同步数量 |
| POST | `/bitable/test` | 校验凭证与表可访问性，返回表名 |
| POST | `/bitable/sync/customers` | 同步全部或指定客户 `{ ids?: string[] }` |
| POST | `/bitable/sync/quotes` | 同步全部或指定报价 `{ ids?: string[] }` |

现有 `PUT /customers/:id?sync=1` 改为调用真实同步服务；`saveQuoteRecord` 增加可选 `sync` 参数。

## 6. 前端设计

### 6.1 客户台账

- 「飞书多维表配置」改为「多维表连接」：
  - 已连接：显示 Base 名称、打开链接、最近同步时间、「测试连接」「同步全部」。
  - 未连接：显示“尚未连接多维表”，提供配置入口；不再展示空的 URL / Token 输入框作为主界面。
  - 原始 `App Token / Table ID` 收进「高级设置」，仅管理员可见。
- 状态标签：已同步（绿）、待更新（琥珀）、未同步（灰）、同步失败（红，悬停显示错误）。
- 批量同步后显示结果条：成功 X 条、失败 Y 条；失败可展开查看。

### 6.2 商机与核价

- 未连接时删除“飞书多维表协同”文案，改为“本地报价档案”。
- 已连接时，历史报价表增加同步状态列与「同步报价」操作。

### 6.3 销售工作台

- 「同步多维表」按钮走真实接口；未配置时禁用并提示先完成连接。
- 保存成功后按真实结果显示“已同步”或“已保存，待同步”。

## 7. 数据迁移

- 种子客户 `cust-sample-01 / cust-sample-02` 标记为演示数据，不写入客户 Base。
- 现有真实客户（cc、Liam Carter 350 件）首次同步时创建 Base 行。
- 假 `rec_` 记录 ID 全部清空，状态重置为 `unsynced`。
- 历史报价当前 2 条：Sofia 一条为种子演示数据，不迁移；BJ001-Liam 需确认来源后再决定是否迁移。
- 删除或归档演示客户前需用户确认，避免误删真实数据。

## 8. 权限与安全

- App Secret 只写入服务端在线环境变量，不进入代码、日志或前端。
- Base 共享范围应与应用成员范围一致；由于应用数据按用户隔离，Base 为共享台账，需增加「负责人」列区分归属。
- Base 链接可展示；`appToken / tableId` 不作为机密，但也不在普通界面暴露。
- 所有同步接口要求登录，并使用当前登录人作为负责人。

## 9. 测试与验收

1. 单测：字段映射、单选值映射、令牌缓存、查找/创建/更新分支、错误码映射。
2. 集成：在正式 Base 中验证新建、更新、重复同步不新增行、批量 100 条。
3. 异常：错误凭证、机器人无权限、表被删除、限流重试。
4. 回归：`npm run type:check`、`npx vite build --config vite.config.ts`、`npx nest build` 全部通过。
5. 线上验收：保存客户 → Base 出现一行；修改客户 → 同一行更新；重复点击同步 → 行数不变；报价保存 → 报价表新增一行。

## 10. 实施顺序

1. ✅ 创建 Base、两张表、字段与视图。
2. ✅ 将应用机器人加入 Base 协作者，配置服务端环境变量。
3. ✅ 后端实现真实同步服务与接口，移除假 `rec_` 逻辑。
4. ✅ 前端接入连接状态、批量同步、报价同步与失败提示。
5. ✅ 开通 tenant scopes 并重启线上应用。
6. ✅ 测试、发布、线上写入验收。

## 11. 后续维护

1. 报价表当前只有演示报价，产生正式报价后再验收报价同步。
2. Base 为单向同步目标，手工修改会在下次同步时被应用数据覆盖。
3. 开放平台应用版本 `1.0.1` 仍由企业管理员审核；当前应用身份调用已验证可用。
