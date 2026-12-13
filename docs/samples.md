# 独立样衣库

后台「资料协同 → 样衣库」提供样衣入库、人工标签维护、自然语言检索、AI 改款、历史方案和图片工具。不关联客户、聊天、报价，扩展代码不变。

客户数据存放在现有 Base `N83XbyxrUajMWusFi0OcC7NXnfT`：

| 表 | ID |
| --- | --- |
| 样衣素材库 | tblEzFk3eTo3tDOw |
| AI 改款记录 | tbljiGDeePx4qP39 |

没有迁入个人租户历史数据。附件保存在客户表中，读取时刷新临时地址。生成结果继续作为 AI 入参时，经登录接口 `/api/samples/image-url` 从所属 bucket 签出有效链接；只接受当前应用存储路径。

六个 capability 配置位于 `server/capabilities`，沿用源应用实例 ID，在客户应用内重新定义，两个 Base 实例绑定客户表。新增插件：`ai-image-to-json@1.0.18`、`ai-image-to-image@1.0.23`、`ai-image-matting@1.0.9`、`feishu-bitable@1.0.22`。

调用合同：识图 `imageToJson` 输入 `clothing_image`，返回标签字段；搜索 `textToJson` 输入 `search_text`，返回各维度数组；改款 `imageToImage` 输入 `images`、`modification_requirements`、`output_ratio`，返回 `images`；抠图 `imageMatting` 输入 `image_url`、`matting_type`、可选 `custom_requirement`，返回 `images`。以上均为 unary，前端直接调用并显示处理中，正式入库必须人工点击确认。

检索基于真实标签匹配，不是视觉向量检索。照片不能证实成分或克重；AI 改款仅为效果图，不是可直接生产的纸样。保存响应不明时按原编号读回，不自动重复新增。
