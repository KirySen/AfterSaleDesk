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
