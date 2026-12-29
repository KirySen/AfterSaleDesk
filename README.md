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
- [x] 品牌商城内容管理与完整线上交易：购物车、下单即原子预占库存 15 分钟、超时自动释放、模拟支付、运费/满包邮规则、收货地址、发货物流、确认收货、退款与订单管理；受书面合规结论与平台开关双重约束
- [x] 消费者邮箱验证码注册（租户内邮箱唯一、哈希验证码、过期/尝试次数/冷却/限流/一次性消费、RLS 挑战表）与手机号 + 密码登录互通
- [x] 品牌商城管理端修复（Element Plus 弹窗/开关/标签页/加载指令等补全与失败回退提示）及 H5/工单详情响应式样式整改、最小浏览器回归测试
- [ ] AI 效果评测脚本（需配置模型提供方并补充真实评测；管理端工单详情与消费者 H5 已接入知识库问答）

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
- 消费者：从当前品牌商城（店铺 slug/上下文，无需填写商户 ID）使用邮箱、手机号、密码和邮箱验证码注册，或使用手机号 + 密码登录；服务端按手机号和密码自动匹配唯一商户账户，只能访问本人数据。消费者登录响应与 `/customer/auth/me` 不返回 `tenantId`。如果多个商户下同手机号且同密码对应多个账户，系统会拒绝登录而不猜测账户。
- Access Token 短期有效；Refresh Token 服务端仅存哈希并支持轮换/撤销。
- 登录按账号维度限流；邮箱验证码按租户+邮箱和 IP 限流，并有发送冷却与尝试次数上限；Compose 使用 Redis，普通本地开发未配置 Redis 时回退到进程内限流。

员工认证接口：`POST /api/v1/auth/login`、`POST /api/v1/auth/refresh`、
`POST /api/v1/auth/logout`、`GET /api/v1/auth/me`。
消费者认证接口：`POST /api/v1/customer/auth/login|refresh|logout`、`GET /api/v1/customer/auth/me`；
邮箱注册接口：`POST /api/v1/storefront/:tenantRef/customer/auth/email-code`、`POST /api/v1/storefront/:tenantRef/customer/auth/register`。

### 消费者邮箱注册与邮件配置

- `Customer` 增加规范化邮箱与 `emailVerifiedAt`，邮箱在租户内唯一；历史账户邮箱保持可空，不伪造回填。
- 邮箱验证码只保存基于 `EMAIL_VERIFICATION_SECRET`（未配置时回退 `JWT_ACCESS_SECRET`）的 HMAC 哈希，不保存或返回明文；默认 10 分钟有效、60 秒发送冷却、最多 5 次尝试、使用后一次性消费失效，重放不会创建重复账户。
- 新增 `CustomerEmailVerification` 挑战表（带 `tenantId`），迁移授予 `aftersale_rls_app` 权限并启用 PostgreSQL RLS `tenant_isolation` 策略。
- 邮件发送通过 `MailService` 抽象：生产使用 `MAIL_DRIVER=smtp` 配置 `SMTP_HOST/SMTP_PORT/SMTP_SECURE/SMTP_USER/SMTP_PASSWORD/MAIL_FROM`；发件人显示名通过 `MAIL_FROM_NAME` 设置，默认是“山岚手作”。`MAIL_DRIVER=fake` 仅用于本地/测试且在生产环境会直接启动失败，fake 只写入内存 outbox，不通过任何 HTTP 接口暴露验证码。
- 生产未配置邮件服务时，发送验证码明确返回 `503 MAIL_NOT_CONFIGURED`，不会创建未验证消费者账户。
- H5 服务页提供“登录 / 邮箱注册”切换；注册表单错误靠近对应字段，发送按钮带发送中、重发倒计时、过期/已注册/尝试过多等状态提示，注册成功后自动登录。

```env
MAIL_DRIVER=smtp
MAIL_FROM=noreply@example.com
MAIL_FROM_NAME=山岚手作
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
EMAIL_VERIFICATION_SECRET=
EMAIL_CODE_TTL_SECONDS=600
EMAIL_CODE_COOLDOWN_SECONDS=60
EMAIL_CODE_MAX_ATTEMPTS=5
```

### 消费者物流跟踪

- H5 服务页的本人已发货订单详情可按需查询并展示物流轨迹；API 校验订单所属租户和消费者后，再向快递100实时查询接口请求轨迹。
- 配置 `KUAIDI100_CUSTOMER` 和 `KUAIDI100_KEY` 后启用。快递100账号和实时查询服务需先在[快递100 API 开放平台](https://api.kuaidi100.com/)申请/开通；凭据只放在本机 `apps/api/.env` 或 Compose 根 `.env`，不可提交到代码库。
- 目前识别顺丰、中通、圆通、申通、韵达、极兔、京东、邮政/EMS、德邦、百世和跨越等常见名称；未知承运商会提示商家核对名称。顺丰和中通查询仅向快递100发送收件手机号末四位。
- 尚未配置快递100凭据时，订单详情仍显示承运公司、物流单号与发货时间，点击轨迹查询会提示服务尚未配置。

### 飞鸟烟草堂商品图片导入

- 已授权图片归档工具：`node scripts/import-asuka-leaf-images.mjs --dry-run` 检查来源数据；移除 `--dry-run` 后将图片与来源映射保存在 `imports/asuka-leaf/`。图片文件约 0.8 GiB，归档目录不进入 Git。
- `node scripts/import-asuka-catalog.mjs` 先预览目标租户的导入计划；确认后使用 `node scripts/import-asuka-catalog.mjs --apply --tenant=demo-store` 导入公开商品、分类与本地图片引用。只有逐项审核获批后，才显式添加 `--approve-online-sale`。
- 导入会把旧演示商品/分类保留但停用；导入商品展示状态设为 `IN_STOCK`（现货展示）并默认库存 100，且商户线上销售总开关保持关闭。审核获批时，`--approve-online-sale` 才会将导入商品 `onlineSaleEligible` 设为 `true`；该标记本身不会开启商户交易总开关。
- 图片由本地媒体目录通过 `GET /api/v1/storefront-media/:filename` 提供，使用内容哈希文件名和长期缓存；Compose 需持久保留 `imports/asuka-leaf/images/` 目录。
- 管理端商品编辑支持上传 JPEG、PNG、WebP 图片（单张最大 5 MB）；图片保存到同一媒体目录并自动加入商品图集，需管理员登录。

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

## 品牌商城、购物车与完整线上交易

移动端 H5 提供自有品牌商城、购物车、在线下单、模拟支付、配送地址与会员售后中心：

- 首页：公告栏与弹窗轮播、主推商品、交易与配送说明、服务亮点、分类导览、精选/热销商品卡片、营业/服务时间与客服入口。
- 商品：分类筛选、品牌筛选（品牌较多时默认折叠，可展开全部/收起）、关键词搜索、商品详情与同分类推荐、账号收藏（登录后保存在消费者账号并在不同设备同步）；线上交易开启时，有库存且可购买的商品（有销售价、非售罄/仅咨询且库存大于 0）支持加入购物车，商品卡片与详情展示库存。
- 购物车与结算（需登录消费者账户）：数量输入框可直接输入并配合加减按钮调整、每次增减立即校验实时库存（超出库存的已有数量仍可减少以恢复合法数量）、移除/清空、商品小计、运费/满额包邮计算、收货人/手机号/收货地址、提交订单。本地开发环境在 mock 支付下默认启用个人学习模式，可用有价格且可售的全部商品练习购物和模拟付款，不会真实扣款；生产环境及支付宝真实支付会强制要求商品逐件显式标记为非烟草且获准线上销售。提交订单时直接创建待付款订单并原子预占库存 15 分钟；任一商品库存不足则整单失败，不创建订单、不扣减任何库存且保留购物车，并明确提示商品、需求数量和可用数量。
- 订单与配送：新订单状态流转 `PENDING_PAYMENT → PAID → SHIPPED → COMPLETED`（待付款时可 `CANCELLED`，已付款后可 `REFUNDED`），不再需要客服确认。下单即按固定商品顺序用数据库条件更新原子预占库存；15 分钟内支付成功则确认预占、不再重复扣库存；用户取消或超时未付款由定时任务自动取消并释放预占库存，释放操作幂等且只执行一次。管理员可登记物流公司/单号发货（发货不再重复扣库存）、标记完成、执行模拟退款；消费者可在 H5 服务页查看订单详情、付款倒计时、支付记录、物流轨迹并确认收货。
- 管理端「品牌商城」：商品管理（上下架、精选、销售单价、库存、规格、标签）、分类管理、公告管理、品牌首屏、配送与运费设置、合规交易设置，所有写操作记录审计日志。商品库存默认为 0，库存为 0 时不可加购；结算预占与取消/超时释放均记录在订单上，重复支付确认、重复取消或重复释放不会多加或重复扣减库存。

交易门禁与支付边界：

- 商户开启线上交易必须填写目标市场与书面合规结论编号/存档引用，且平台运行时开关 `STOREFRONT_ONLINE_SALES_ENABLED=true`；两者同时满足时公开首页返回 `onlineSales.enabled=true` 与 `checkoutAvailable=true`，才开放购物车、下单、支付与配送流程。任一条件不满足时保持展示模式（`checkoutAvailable=false`），公开接口不返回合规引用编号。
- 支付当前使用可替换的 `PaymentGateway` 抽象与本地沙箱适配器 `MockPaymentGateway`（`PAYMENT_DRIVER=mock`）：实现支付单 PENDING/PAID/FAILED/CANCELLED/REFUNDED、幂等确认、失败重试与退款，但**不会产生真实扣款**。生产上线前必须替换为真实支付渠道适配器并完成目标市场合规确认。
- 运费由店铺设置中的统一运费与满额包邮门槛计算；订单保存收货人、手机号、收货地址、物流公司/单号与发货/完成时间，发货后 H5 订单详情显示物流信息并可查询快递100轨迹。
- 管理端「品牌商城」已补齐 Element Plus 弹窗、开关、标签页、数字输入、日期选择与加载指令/样式；编辑/删除/上下架/精选以服务端返回值为准，失败时回退开关并显示具体错误，分类下仍有商品时删除提示先移走或删除商品（保留 409 `CATEGORY_HAS_PRODUCTS`，不级联删除商品）。结算库存不足返回 409 `INSUFFICIENT_STOCK` 与逐项需求/可用数量明细，整单回滚。
- 公开接口仅返回已上架且所属分类启用的商品、启用的分类与公告；不返回合规引用或跨租户敏感字段。
- `StorefrontSetting`、`ProductCategory`、`Product`、`StorefrontAnnouncement`、`CartItem`、`Payment` 均带 `tenantId` 并启用 PostgreSQL RLS；订单、支付与购物车操作按消费者本人和租户隔离。

主要接口：

- 公开：`GET /api/v1/storefront/:tenantRef/home`、`GET /api/v1/storefront/:tenantRef/categories`、`GET /api/v1/storefront/:tenantRef/products`、`GET /api/v1/storefront/:tenantRef/products/:slugOrId`（`tenantRef` 支持租户 slug 或 ID）。
- 消费者购物车与交易（需消费者 Bearer 登录）：`GET/DELETE /api/v1/storefront/:tenantRef/customer/cart`、`POST/PATCH/DELETE /api/v1/storefront/:tenantRef/customer/cart/items[...]`、`POST /api/v1/storefront/:tenantRef/customer/orders`、`POST .../orders/:id/payments`、`POST .../orders/:id/payments/:paymentId/confirm`、`POST .../orders/:id/cancel`、`POST .../orders/:id/confirm-receipt`。下单直接返回 `PENDING_PAYMENT` 订单与 15 分钟库存保留截止时间；仅未过期的 `PENDING_PAYMENT` 状态允许创建或确认支付单，超时返回 409 `ORDER_EXPIRED` 并由后台任务释放库存。
- 库存预占释放任务：API 启动后按 `STOREFRONT_STOCK_RELEASE_INTERVAL_MS`（默认 30000 毫秒，设为 0 可关闭）周期扫描 `PENDING_PAYMENT` 且预占到期的订单，批量取消并幂等恢复库存；支付宝验签通知也会在到账前校验预占是否过期。
- 支付宝异步通知：`POST /api/v1/storefront/payments/alipay/notify`；服务端验签并核对订单号、金额后才会将订单置为已支付，消费者不能通过前端接口伪造付款成功；真实支付成功只确认订单与支付状态，不重复扣减库存。
- 管理员：`GET/PATCH /api/v1/storefront-admin/settings`，`GET/POST/PATCH/DELETE /api/v1/storefront-admin/categories|products|announcements`，`POST /api/v1/storefront-admin/orders/:id/ship|complete|refund`。
- 消费者订单查询：`GET /api/v1/customer/orders`、`GET /api/v1/customer/orders/:id`（含支付、配送、物流字段）。
- 消费者物流轨迹：`GET /api/v1/storefront/:tenantRef/customer/orders/:orderId/tracking`（需消费者 Bearer 登录；仅可查询本人已发货订单）。

本地 H5 默认使用 `demo-store` 演示租户，可通过 `?tenant=<slug>` 或页面租户入口切换；种子数据会幂等创建「山岚手作」品牌、3 个分类、8 个商品与 3 条公告，并在本地演示环境默认开启线上交易（演示合规引用 `DEMO-SANDBOX-2026`；生产请替换为真实合规结论与支付适配器）。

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
- 消费者：`POST /api/v1/customer/ai/faq`（仅检索本租户知识库，不能读取工单内部备注）；H5 服务页已提供带引用的自助问答入口，模型不可用时提示转人工售后。

FAQ 检索当前使用租户内关键词/中文二元词检索（最多 3 篇引用），不是向量检索；生产接入模型后应按固定脱敏评测集评估召回率和引用准确率，再决定是否升级为 pgvector 混合检索。

## 质量检查

```bash
npm run lint
npm test
npm run test:e2e
npm run build
npm run build:h5
npm run build:admin
npm run test:ui
```

- 浏览器回归测试（`npm run test:ui`）使用 Playwright + 本机 Google Chrome（不额外下载浏览器内核），自动启动本地 API（主库）、Admin 与 H5 Vite 服务，覆盖：管理端商品/分类/公告编辑后刷新持久化、删除后消失、Slug 冲突表单错误提示、分类非空删除提示；有库存直接下单并显示付款倒计时、模拟支付、管理员发货与模拟退款；H5 登录、加入购物车、数量/运费结算、收货地址下单、直接付款、确认收货。运行前需有已迁移/Seed 的主库和 `apps/api/.env` 中的管理员/消费者凭证；可通过 `E2E_TENANT_SLUG`、`E2E_ADMIN_EMAIL`、`E2E_ADMIN_PASSWORD`、`E2E_ADMIN_TENANT_ID`、`E2E_CUSTOMER_PHONE`、`E2E_CUSTOMER_PASSWORD` 覆盖。
- 支付宝实收需在 `apps/api/.env` 配置 `PAYMENT_DRIVER=alipay`、支付宝应用 ID/应用私钥/支付宝公钥、HTTPS 异步通知 URL 和 H5 返回 URL。签约、网站备案与收款结算账户须由商户在支付宝开放平台完成审核和绑定；本项目不会也不能将个人账户强行设为收款账户。未完整配置支付宝时服务启动失败，不会以 mock 假冒真实收款。退款操作调用支付宝接口。
- 本地个人学习模式仅在非生产、非测试环境且 `PAYMENT_DRIVER=mock` 时生效；设置 `STOREFRONT_LEARNING_MODE=false` 可关闭。`NODE_ENV=production` 或支付宝真实支付会自动关闭该模式并恢复商品资格限制。
- 视觉/响应式核验：在本地 API、H5、Admin 运行时执行 `node scripts/browser-visual-check.cjs`（Compose 可通过 `H5_URL=http://localhost ADMIN_URL=http://localhost/admin API_URL=http://localhost/api/v1` 指向容器），会检查 H5 首页/商品详情/注册/购物车/结算页在 320/375/430px、商城与工单详情在 1280/768/375px 的横向溢出、重叠、弹窗高度、字段/按钮可见性并生成 `docs/verification/browser-verification.md` 与截图（含 H5 购物车、结算截图）。
- 邮件行为由单测覆盖无配置失败、fake outbox、生产禁用 fake、SMTP 配置与错误脱敏；注册流程 E2E 使用 fake mailer 内存 sink 验证哈希存储、冷却、过期、尝试次数、重放、租户隔离与多租户同手机号安全登录。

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
