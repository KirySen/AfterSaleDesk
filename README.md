# AfterSale Desk

多租户 SaaS 售后工单系统，覆盖消费者 H5、员工管理后台和 NestJS API。

## 当前进度

- [x] NestJS API 基础结构与健康检查
- [x] Prisma 核心数据模型初版（同租户关联由复合外键约束）
- [x] 工单状态机及单元测试
- [x] 员工登录、JWT 认证、租户上下文与角色守卫基础
- [x] 员工管理端：登录、看板、工单列表/详情、分配/接单、消息、状态、审计和附件
- [x] 消费者身份、提单、本人进度、公开附件和确认关闭
- [x] 消费者 H5 与员工 Web 工作台
- [x] Refresh Token 哈希持久化、轮换、撤销（员工和消费者）
- [x] SLA 首响/解决指标、数据库聚合看板和历史时间线
- [x] 附件 API（图片/PDF）、员工内部附件隔离、后台/H5 上传、预览和下载
- [x] Swagger DTO、统一异常处理、请求日志和参数校验
- [x] PostgreSQL 迁移、独立 E2E 测试库和备份/恢复脚本
- [x] GitHub Actions CI 工作流配置、Docker Compose 全栈编排
- [x] Redis 登录限流、WebSocket 实时工单消息（内部备注只发给员工）
- [x] BullMQ 异步 SLA 超时检查（延迟任务、重试、幂等审计事件）
- [x] 全栈 Docker 镜像构建与 Compose 冒烟验证（H5 / Admin / API / Swagger / 登录 / 看板）
- [x] PostgreSQL Row Level Security（非 owner 受限角色 + 每请求租户事务）
- [x] AI 售后助手后端：知识库 FAQ 检索与引用、回复草稿、工单摘要、优先级建议（规则兜底）
- [x] 第一版：ERP 只读订单同步（Mock / 通用 HTTP 适配器）、订单中心、售后处理流程、客户 360 与内部备注、人工回访任务、扩展运营报表
- [x] 自有品牌移动端商品展示 H5：公告轮播、主推/精选/热销商品、分类导览、搜索、商品详情、本地收藏、人工服务与售后入口
- [x] 品牌商城内容管理：租户隔离的商品、分类、公告与店铺设置；线上交易受书面合规结论与平台开关双重约束，默认关闭
- [ ] AI 效果评测脚本、H5 FAQ 交互界面（需配置模型提供方并补充真实评测；管理端工单详情已接入草稿/摘要/优先级建议）

详细架构、ER 图和一致性设计见 [`docs/architecture.md`](docs/architecture.md)。

## 技术栈

- NestJS 11、TypeScript
- Prisma、PostgreSQL 16
- Vue 3、Vite、Element Plus、Pinia
- Jest、Supertest、Redis、BullMQ、Socket.IO、Caddy

## 本地开发

需要 Node.js 20+ 和 Docker。

macOS 若终端未找到 Docker CLI，可先运行：
`export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"`。

```bash
npm install
cp .env.docker.example .env
cp apps/api/.env.example apps/api/.env
```

在 `apps/api/.env` 中设置三个至少 12 个字符的演示密码：
`SEED_ADMIN_PASSWORD`、`SEED_AGENT_PASSWORD`、`SEED_CUSTOMER_PASSWORD`。
开发用密钥和 `.env.docker.example` 中的数据库凭证只适合本地，不可部署到生产。

```bash
docker compose -p aftersale-desk up -d db
npm run db:deploy
npm run db:seed
npm run dev
```

另外打开两个终端分别运行 `npm run dev:admin` 和 `npm run dev:h5`：

- 管理后台：`http://localhost:5174`
- 消费者 H5：`http://localhost:5173`
- API 健康检查：`http://localhost:3000/api/v1/health`
- Swagger：`http://localhost:3000/api/docs`

## Compose 全栈启动

复制 `.env.docker.example` 为根目录 `.env`，设置数据库/JWT 密钥和至少 12 个字符的 Seed 密码后，运行：

```bash
docker compose -p aftersale-desk up --build -d
docker compose -p aftersale-desk exec api ../../node_modules/.bin/prisma db seed
```

本地入口为 `http://localhost`（消费者 H5）和 `http://localhost/admin/`（员工后台）。
生产部署时把 `SITE_ADDRESS` 设置为实际域名并提供 HTTPS 所需的 DNS/网络条件。
Compose 不向公网发布 PostgreSQL 端口；上传目录和 Caddy 证书数据使用持久化卷。

Seed 会创建管理员、客服和消费者账号，并输出租户 ID。员工和消费者使用相互隔离的身份/JWT：

- 管理员、客服：租户 ID + 邮箱 + 密码登录，访问员工工单和管理后台。
- 消费者：租户 ID + `SEED_CUSTOMER_PHONE` + 密码登录，只能访问本人工单。
- Access Token 短期有效；Refresh Token 服务端仅存哈希并支持轮换/撤销。
- 登录按租户和账号维度限流；Compose 使用 Redis，普通本地开发未配置 Redis 时回退到进程内限流。

员工认证接口：`POST /api/v1/auth/login`、`POST /api/v1/auth/refresh`、
`POST /api/v1/auth/logout`、`GET /api/v1/auth/me`。
消费者认证接口位于 `/api/v1/customer/auth/*`，支持 login/refresh/logout/me。

员工工单 API 包含列表、详情、`/:id/timeline`、管理员分配、客服接单、
状态变更、公开回复和内部备注。`GET /api/v1/users/agents` 只允许管理员列出本租户客服。
附件支持 JPEG/PNG/WebP 图片和 PDF（最大 5 MB）；管理端与 H5 支持站内预览（PDF 使用浏览器内置查看器）与下载。员工附件可标记为内部，消费者端只可访问公开附件；本地开发与 Compose 共享根目录 `uploads/`。

SLA 统计口径：首响为创建工单至客服首次公开回复（内部备注和消费者消息不计）；
解决时长为创建工单至首次进入已解决状态；消费者重新打开后不重置首次解决时间。
默认目标为普通 8 小时、高优先级 2 小时、紧急 30 分钟、低优先级 24 小时。

工单实时更新使用 Socket.IO：员工/消费者令牌需通过服务端验证后才能加入工单房间；
员工内部备注只广播给当前仍有权限的员工，不发送到消费者房间。断线或 Access Token 过期后需重新连接认证。

PostgreSQL RLS：迁移创建 NOLOGIN 的受限角色 `aftersale_rls_app` 并为所有租户相关表启用策略。
API 的每个带租户上下文的请求在事务中执行 `set_config('app.tenant_id', ..., true)` 和 `SET LOCAL ROLE aftersale_rls_app`，
因此即使业务查询遗漏 `tenantId` 条件，数据库也只返回/修改当前租户行。Refresh Token 首次哈希查找和测试清理使用 owner 连接。
迁移账号需要能将 `aftersale_rls_app` 授予给 API 连接使用的角色；生产环境请按最小权限原则配置。

配置 Redis 后，创建工单或重新回到待分配状态时会投递一个延迟 SLA 检查任务；
到期仍未解决且尚未预警的工单会写入 `TICKET_SLA_BREACHED` 审计事件。
队列使用幂等条件更新防重复，投递失败不会回滚已提交的工单，看板实时聚合仍是 SLA 指标来源。
本地无 Redis 或测试环境可设置 `SLA_QUEUE_ENABLED=false` 关闭后台任务。

## 订单、售后与客户运营（第一版）

本版本范围边界：

- 系统**只读**接入一个 ERP，不修改 ERP 的库存、发货和支付信息；每个租户第一版仅支持配置一个 ERP 连接。
- 系统不执行真实退款、扣款、发货或补发，只记录售后处理结果、员工备注和 ERP 外部处理单号。
- 系统不自动向消费者发送营销或回访消息；回访任务仅供员工手动执行并记录结果。
- 不包含 SaaS 套餐收费与在线支付。
- 所有订单、售后、客户、回访数据都带 `tenantId` 并启用 PostgreSQL RLS；消费者只能查看本人订单、本人工单及公开售后进度，内部备注、内部事件、内部附件和 ERP 敏感字段不会返回给消费者。

ERP 适配器：

- `MOCK`：按连接配置中的 `samplePrefix`、`customerPhone` 生成固定演示订单，便于开发与验收。
- `HTTP`：调用 `GET {baseUrl}/orders?updatedSince=...&cursor=...`，使用 `Authorization: Bearer <apiKey>`；
  返回 `{ "orders": [...], "nextCursor": "..." }`，订单字段包含 `externalId/orderNo/amount/status/placedAt/items` 等，适配真实 ERP 时按厂商 API 扩展该适配器即可。
- 凭证使用 AES-256-GCM 加密保存，优先使用环境变量 `ERP_CREDENTIAL_KEY`（至少 16 字符），未配置时回退到 `JWT_ACCESS_SECRET`；接口不会返回凭证或密文。
- 同步按 `tenantId + source + externalOrderId` 幂等 upsert，重复同步只更新订单与商品项，不产生重复订单；匹配客户优先按规范化手机号匹配本租户唯一客户，手机号重复时不会错误归属。
- 每次同步都会写入 `ErpSyncRun`，记录获取/新增/更新/失败数量与错误摘要。

主要接口：

- ERP（管理员）：`GET/POST/PATCH/DELETE /api/v1/erp/connections`、`POST /api/v1/erp/connections/:id/sync`、`GET /api/v1/erp/sync-runs`。
- 订单（员工）：`GET /api/v1/orders`、`GET /api/v1/orders/:id`。
- 订单（消费者本人）：`GET /api/v1/customer/orders`、`GET /api/v1/customer/orders/:id`。
- 工单：员工 `POST /api/v1/tickets` 可代客户建单，`PATCH /api/v1/tickets/:id/order` 可关联/解除同客户订单；消费者提单时传入的 `orderId` 必须属于本人。
- 售后处理：`GET/POST /api/v1/tickets/:ticketId/after-sales`、`GET/PATCH /api/v1/after-sales/:id`。
  状态流转为 `PENDING_REVIEW → PROCESSING/REJECTED`、`PROCESSING → WAITING_EXTERNAL/COMPLETED/REJECTED`、
  `WAITING_EXTERNAL → PROCESSING/COMPLETED/REJECTED`；售后事件可标记 `isInternal`，消费者端仅返回公开事件。
- 客户 CRM：`GET /api/v1/customers`、`GET /api/v1/customers/:id`、`POST /api/v1/customers/:id/notes`（内部备注）。
- 回访任务：`GET/POST /api/v1/follow-ups`、`GET/PATCH /api/v1/follow-ups/:id`；相同客户/工单/订单/标题的待处理任务会去重，客服仅能查看和操作自己的任务。
- 看板 `GET /api/v1/dashboard/summary` 在原有工单/SLA 指标基础上增加订单、客户、售后处理和待回访/逾期指标。

管理端新增入口：订单中心、客户管理（客户 360、内部备注、创建回访）、回访任务、ERP 连接；
工单详情支持维护关联订单、创建和推进售后处理；H5 支持从本人订单中选择关联订单，并展示订单信息与售后公开进度。
本地验收流程：管理员登录 → ERP 连接创建 `MOCK` 连接（客户手机号填演示消费者 `+15555550100`）→ 立即同步 → 订单中心查看订单
→ 消费者 H5 登录后看到本人订单 → 选择订单提交售后申请 → 管理员工单详情创建并推进售后、添加内部/公开事件
→ 客户详情添加内部备注并创建回访任务 → 客服完成任务、查看看板和同步记录。

## 品牌商品展示 H5 与内容管理

移动端 H5 已扩展为自有品牌商品展示 + 会员订单/售后中心，参考信息架构但不复制任何第三方商标、图片、文案或代码：

- 首页：公告栏与弹窗轮播、主推商品、展示与合规提示、服务亮点、分类导览、精选/热销商品卡片、营业/服务时间与客服入口。
- 商品：分类筛选、关键词搜索、商品详情与同分类推荐、本地收藏（仅保存在当前设备）。
- 服务：沿用消费者登录、本人订单、提交售后/咨询、工单消息、附件上传预览与公开售后进度；从商品详情或列表发起咨询会预填售后主题。
- 管理端新增「品牌商城」：商品管理（上下架、精选、参考展示价、规格、标签）、分类管理、公告管理、品牌首屏与合规设置，所有写操作记录审计日志。

合规前置条件与数据边界：

- 默认且当前版本仅展示商品，不提供购物车、下单、支付或配送承诺；交易 API 未开放。
- 商户开启线上交易必须填写目标市场与书面合规结论编号/存档引用；即使满足，还需平台运行时开关 `STOREFRONT_ONLINE_SALES_ENABLED=true` 才会在状态上标记为已记录合规结论，且 `checkoutAvailable` 仍为 `false`。
- 公开接口仅返回已上架且所属分类启用的商品、启用的分类与公告；不返回合规引用、内部 ID 之外的敏感字段或跨租户数据。
- 新增 `StorefrontSetting`、`ProductCategory`、`Product`、`StorefrontAnnouncement` 均带 `tenantId` 并启用 PostgreSQL RLS。

主要接口：

- 公开：`GET /api/v1/storefront/:tenantRef/home`、`GET /api/v1/storefront/:tenantRef/categories`、`GET /api/v1/storefront/:tenantRef/products`、`GET /api/v1/storefront/:tenantRef/products/:slugOrId`（`tenantRef` 支持租户 slug 或 ID）。
- 管理员：`GET/PATCH /api/v1/storefront-admin/settings`，`GET/POST/PATCH/DELETE /api/v1/storefront-admin/categories|products|announcements`。
- 消费者已有的登录、本人订单、工单/附件接口保持不变，H5 服务页直接复用。

本地 H5 默认使用 `demo-store` 演示租户，可通过 `?tenant=<slug>` 或页面租户入口切换；种子数据会幂等创建「山岚手作」品牌、3 个分类、8 个展示商品与 3 条公告。

## AI 售后助手（可选）

AI 只生成建议，不直接修改工单；回复草稿必须由客服确认后发送。未配置 `AI_API_KEY` 或模型不可用时，回复草稿、工单摘要和优先级建议会使用本地模板/规则兜底并返回 `source: LOCAL_FALLBACK / RULE_FALLBACK`；FAQ 需要模型，会返回 503 `AI_NOT_CONFIGURED`。

在 `apps/api/.env` 或 Compose 根 `.env` 中配置兼容 OpenAI Chat Completions 的服务：

```env
AI_API_KEY=your-key
AI_API_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
```

接口：

- 管理员：`GET/POST /api/v1/knowledge-articles` 管理本租户知识库。
- 员工：`POST /api/v1/ai/tickets/:id/reply-draft`、`POST /api/v1/ai/tickets/:id/summary`、`POST /api/v1/ai/tickets/:id/priority-suggestion`、`POST /api/v1/ai/faq`。
- 消费者：`POST /api/v1/customer/ai/faq`（仅检索本租户知识库，不能读取工单内部备注）。

FAQ 检索当前使用租户内关键词/中文二元词检索（最多 3 篇引用），不是向量检索；生产接入模型后应按固定脱敏评测集评估召回率和引用准确率，再决定是否升级为 pgvector 混合检索。

## 质量检查

```bash
npm run lint
npm test
npm run test:e2e
npm run build
npm run build:h5
npm run build:admin
```

本地 Compose 数据库使用的账号仅用于开发，不可用于生产环境。

E2E 使用单独数据库，先启动测试服务并应用迁移：

```bash
docker compose -p aftersale-desk --profile test up -d db-test
DATABASE_URL="postgresql://aftersale:aftersale_dev@localhost:5433/aftersale_test_clean?schema=public" npm run db:deploy
npm run test:e2e
```

## 备份与恢复

需安装 Docker Compose；备份会写入被 Git 忽略的 `backups/`：

```bash
npm run db:backup
```

恢复会覆盖目标 Compose 数据库对象，必须显式确认。建议先恢复到单独的临时数据库/测试实例并验证：

```bash
docker compose -p aftersale-desk --profile test exec -T db-test \
  createdb -U aftersale aftersale_restore
RESTORE_CONFIRM=YES DB_SERVICE=db-test RESTORE_DATABASE=aftersale_restore \
  npm run db:restore -- backups/<backup-file>.dump
```

`scripts/backup-db.cron.example` 提供每日备份的 cron 示例。生产环境还需把 `BACKUP_DIR`
指向持久化或异地存储，并设置保留周期；按需执行恢复演练。本地 Compose 凭证不能用于生产。
