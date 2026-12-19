# 聊天档案

## 数据边界

`wa_captures` 继续保存最近一次会话快照，供销售分析与回复使用。

`wa_conversation` 和 `wa_message` 保存独立的全量档案：

- 一位联系人在 `wa_conversation` 中只有一行。
- 一条 WhatsApp 消息在 `wa_message` 中只有一行。
- 按账号标识和 WhatsApp JID/联系人名称生成稳定的 `conversation_key`。
- 按 `conversation_id + wa_message_id` 幂等去重；编辑过的消息更新原记录。
- 只保存文本、真实发送时间、方向、消息类型，以及图片/语音/文件等媒体占位标记。
- 不保存原始 JSON、不重复保存附件、不触发 AI，也不自动下载媒体原件。

## 接口

- `POST /api/archive/ingest`：按批写入，每批最多 300 条、90000 字。
- `GET /api/archive/summary`：联系人、累计消息、今日新增、最近归档。
- `GET /api/archive/conversations?q=`：联系人列表与搜索。
- `GET /api/archive/conversations/:id/messages`：按时间游标、关键词和日期范围读取。
- `GET /api/archive/conversations/:id/export?format=csv|jsonl`：导出某个联系人的全部已归档消息。

## 前端重构入口

UI 重构时可以替换 `client/src/pages/archive/ArchivePanel.tsx` 的页面壳，不需要改数据层：

- `client/src/api/archive.ts`：后端接口封装。
- `client/src/hooks/use-archive-bridge.ts`：扩展启动、停止和进度桥接。
- `client/src/pages/archive/ArchivePanel.tsx`：当前页面容器。
- `client/src/hooks/use-capture-bridge.ts`：实时会话同时写入分析快照与聊天档案。
- `extension/wa-main-hook.js`：读取本机 WhatsApp Web 内存中已加载的会话。

## 已生效的逐用户隔离

两张表均启用 RLS，按 `owner.user_id = current_setting('app.user_id')` 隔离；每位登录成员只能读取和写入自己的聊天档案。

## 当前限制

- “归档已有聊天”覆盖 WhatsApp Web 本机已加载到内存中的历史，不等于手机端全部历史。
- 若要覆盖更早记录，需要后续验证逐联系人滚动加载，或增加 WhatsApp 官方聊天导出文件导入补档。
- 妙搭数据库是唯一实时主副本；CSV/JSONL 是用户按需导出的第二份备份，不是自动准实时双写。

## 聊天目录与飞书文档（2026-11-12）

本次用户确认仅发布聊天目录，文档权限暂缓。目录子表已在现有 Base 内创建：`tblQx9zZI7LZuaKV`。
线上环境变量 `FEISHU_BASE_ARCHIVE_TABLE_ID` 指向该子表；页面可直接打开目录。
文档按钮仅在文档配置具备时显示；本次不设置 `FEISHU_ARCHIVE_FOLDER_TOKEN`，不启用云文档导出。
客户云空间已准备文件夹 `JvWvfJvK3lstG8dJycdcpAdOn0g` 并共享给原客户应用，供后续启用文档功能使用。

- 页面新增「同步聊天目录」：仅同步当前登录用户选中的联系人，不上传消息正文。
- 复用共享配置中的现有 Base（`N83XbyxrUajMWusFi0OcC7NXnfT`），首次操作时在其中查找或创建「聊天目录」子表；不会创建新的 Base，也不修改客户台账、报价记录子表。
- 目录字段：归档标识、联系人、账号、归属用户、会话类型、消息数、首条消息时间、最近消息时间、最近归档时间、同步时间、聊天文档。
- 幂等键为 `SHA256(owner + ':' + conversationId)`；重复同步更新同一行。旧文档链接在普通目录同步时保留。
- 「生成飞书文档」按需导出当前联系人的全部已归档文本，保留时间、方向、类型；不是搜索筛选后的部分消息。每次主动生成一个带导出时间的新快照。
- 先配置服务端 `FEISHU_ARCHIVE_FOLDER_TOKEN`，指向客户租户已授权应用编辑的文件夹。文档放在该文件夹并继承其权限；应用内按用户隔离不会自动转成飞书文件权限。
- 超过单篇 2000 个文本块时，在创建文档之前拒绝，提示改用 CSV/JSONL 完整导出。每批写入最多 50 个文本块。
- 文档内容写入失败时返回不完整标志与文档链接，不写入目录；文档成功但目录失败时单独提示，保留文档链接。
- 手动同步目录和生成文档互相独立；归档操作仍只写应用数据库，不会自动向共享 Base 或文件夹发布正文。

新增接口：

- `GET /api/archive/collaboration/status`：返回配置是否具备，不代表权限已实测。
- `POST /api/archive/conversations/:id/sync-directory`：同步选中联系人目录。
- `POST /api/archive/conversations/:id/document`：生成飞书聊天快照文档并回填目录链接。

上线需验证：

1. 恢复客户 CLI `旧部署标识（见源码）`，核对应用 `<YOUR_FEISHU_APP_ID>` 与客户租户。
2. 核对应用身份具有 Base 读写、记录检索、子表创建权限，以及 `docx:document:create`、`docx:document:write_only`；文档文件夹已授权应用。
3. 发布代码后验证目录仅在原 Base 内新增一张子表；连续同步不新增重复行。
4. 客户实际账号打开生成文档，核对正文条数、最后消息、文件夹权限；故障场景不得假报成功。
5. 当前同联系人操作锁与建表锁在单进程内生效；多实例同时首次建表及同时同步仍需线上并发验收。
