# AfterSale Desk 架构说明

## 系统架构

```mermaid
flowchart TD
  H5[消费者 H5\nVue 3 + Socket.IO] --> Caddy[Caddy 反向代理]
  Admin[员工管理后台\nVue 3 + Element Plus + Pinia] --> Caddy
  Caddy --> API[NestJS API]
  Caddy --> StaticH5[H5 静态资源]
  Caddy --> StaticAdmin[Admin 静态资源]
  API --> PG[(PostgreSQL 16\nRLS)]
  API --> Redis[(Redis 7\n限流 / BullMQ)]
  API --> Uploads[(上传目录 Volume)]
```

## 关键后端模块

| 模块 | 职责 |
|---|---|
| `auth` | 员工登录、Access/Refresh Token 签发、轮换、撤销、角色守卫 |
| `customer` | 消费者独立身份、提单、本人进度、回复、确认关闭 |
| `ticket` | 状态机、分配/接单、消息、时间线、乐观锁、WebSocket、SLA 队列 |
| `dashboard` | 租户内数据库聚合的工单与 SLA 指标 |
| `audit` | 租户操作审计查询 |
| `attachment` | 图片上传/下载、文件签名验证、内部附件隔离 |
| `user` | 管理员查询同租户可分配客服 |
| `ai` | 知识库 FAQ 检索、回复草稿、摘要、优先级建议（仅建议，不直接写工单） |

## 数据模型（简化 ER）

```mermaid
erDiagram
  Tenant ||--o{ User : has
  Tenant ||--o{ Customer : has
  Tenant ||--o{ Order : has
  Tenant ||--o{ Ticket : has
  Tenant ||--o{ AuditLog : has
  Customer ||--o{ Order : places
  Customer ||--o{ Ticket : submits
  Order ||--o{ Ticket : relates
  User ||--o{ Ticket : assigned
  User ||--o{ RefreshToken : owns
  Customer ||--o{ CustomerRefreshToken : owns
  Ticket ||--o{ TicketMessage : contains
  Ticket ||--o{ Attachment : contains
```

## 关键一致性设计

- **工单状态机**：合法转移集中在 `ticket/domain/ticket-status.ts`，后端拒绝非法转移。
- **并发控制**：状态更新带 `expectedVersion` 和当前状态条件；受影响行数不为 1 返回 409。
- **事务**：创建工单与首条消息、状态变更与审计、消息与首次响应时间等写入同一事务。
- **多租户隔离**：应用层查询必须带 `tenantId`；复合外键保证关联对象同租户；PostgreSQL RLS 作为第二层防线。
- **消息可见性**：内部备注在员工查询中可见，在消费者查询中由 Prisma 查询条件过滤。
- **实时消息**：Socket.IO 握手验证 JWT，按租户/工单/用户划分房间；内部备注不广播给消费者。
- **异步任务**：BullMQ 延迟任务检查 SLA 超时，条件更新保证同一工单只写一次超时审计事件。

## 认证与租户上下文

1. 员工和消费者使用不同的 JWT payload 类型与守卫。
2. 员工/消费者状态及租户状态在每次 HTTP 请求时重新读取，禁用账号立即失效。
3. `TenantContextInterceptor` 把带租户的 HTTP 请求包在 Prisma 事务中：
   `set_config('app.tenant_id', tenantId, true)` 后 `SET LOCAL ROLE aftersale_rls_app`。
4. RLS 策略依据 `current_setting('app.tenant_id')` 过滤所有租户业务表；无上下文时默认拒绝。
5. Refresh Token 只保存 SHA-256 哈希；轮换后旧令牌重放会撤销该账号剩余会话。
