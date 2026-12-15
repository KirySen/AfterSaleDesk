# AfterSale Desk

多租户 SaaS 售后工单系统。当前从 V1 后端基础开始，按“先业务闭环、再工程化”的顺序迭代。

## 当前进度

- [x] NestJS API 基础结构与健康检查
- [x] Prisma 核心数据模型初版（同租户关联由复合外键约束）
- [x] 工单状态机及单元测试
- [x] 员工登录、JWT 认证、租户上下文与角色守卫基础
- [x] 员工端工单列表、详情、分配/接单、消息和状态接口
- [x] 消费者身份、提单和本人进度查询
- [x] 消费者 H5 页面
- [x] 完整 E2E 链路运行验证（独立 PostgreSQL 测试库）

## 技术栈

- NestJS 11、TypeScript
- Prisma、PostgreSQL 16
- Jest

## 本地启动

需要 Node.js 20+ 和 Docker。

macOS 若终端未找到 Docker CLI，可先运行：
`export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"`。

```bash
npm install
cp apps/api/.env.example apps/api/.env
docker compose -p aftersale-desk up -d db
npm run db:migrate -- --name init
npm run db:seed
npm run dev
```

H5 另开终端启动：`npm run dev:h5`（默认 `http://localhost:5173`）。

健康检查：`GET http://localhost:3000/api/v1/health`（会检查 PostgreSQL 连接）

首次启动前，在 `apps/api/.env` 中设置至少 12 个字符的
`SEED_ADMIN_PASSWORD` 和 `SEED_CUSTOMER_PASSWORD`。Seed 会创建演示租户、
管理员和消费者账号，并输出 `tenantId`。员工用租户 ID、管理员邮箱和密码登录；
消费者用租户 ID、`SEED_CUSTOMER_PHONE` 和消费者密码登录。
开发用 JWT 密钥不可用于生产环境。

已实现员工认证接口：

- `POST /api/v1/auth/login`：按租户 ID 和邮箱登录。
- `GET /api/v1/auth/me`：返回当前员工资料，需要 `Authorization: Bearer <token>`。
- 员工状态、租户状态和角色会在请求鉴权时从数据库重新确认。

消费者接口使用独立 Customer 身份，JWT 不可用于员工 API：

- `POST /api/v1/customer/auth/login`、`GET /api/v1/customer/auth/me`
- `POST /api/v1/customer/tickets`：提单并原子创建首条公开消息和审计记录。
- `GET /api/v1/customer/tickets`、`GET /api/v1/customer/tickets/:id`：只查本人工单，服务端过滤内部备注。
- `POST /api/v1/customer/tickets/:id/messages`：补充信息；待补充/已解决工单会重新进入处理中。
- `PATCH /api/v1/customer/tickets/:id/close`：消费者确认关闭已解决工单。

员工工单接口均需 JWT：

- `GET /api/v1/tickets`：筛选、分页；客服仅看待分配和分配给自己的工单。
- `GET /api/v1/tickets/:id`：租户范围内查看工单与员工时间线。
- `POST /api/v1/tickets/:id/assign`：管理员分配，需 `assigneeId` 和 `expectedVersion`。
- `POST /api/v1/tickets/:id/claim`：客服接单，需 `expectedVersion`。
- `POST /api/v1/tickets/:id/messages`：员工公开回复或内部备注。
- `PATCH /api/v1/tickets/:id/status`：按状态机变更状态，需 `expectedVersion`。

分配、状态变更和消息均写操作审计；版本条件更新用于拒绝并发覆盖。

运行检查：

```bash
npm test
npm run build
npm run build:h5
```

本地 Compose 数据库使用的账号仅用于开发，不可用于生产环境。

E2E 使用隔离的测试库，先执行（测试库迁移需要与开发库分别应用）：

```bash
docker compose -p aftersale-desk up -d db-test
DATABASE_URL="postgresql://aftersale:aftersale_dev@localhost:5433/aftersale_test?schema=public" npm run db:migrate -- --name init
npm run test:e2e
```

H5 提供登录、提单、本人进度、公开沟通和确认关闭流程。员工内部备注不会出现在消费者端。
