# AfterSale Desk

多租户售后服务与品牌商城全栈项目，包含消费者 H5、员工管理后台和业务 API。项目覆盖售后工单、订单协同、客户运营与商城交易，可通过 Docker Compose 本地部署。

## 页面截图

### 消费者 H5

![山岚手作消费者 H5 首页](docs/verification/screenshots/project-h5.png)

### 员工管理端

![山岚手作员工管理端品牌商城页面](docs/verification/screenshots/project-admin.png)

以上为本地演示环境实际页面截图。

## 功能概览

### 消费者 H5

- 浏览品牌首页、公告、商品与分类；支持关键词和品牌筛选、商品详情及账号收藏。
- 登录或注册消费者账号，管理购物车、收货信息和本人订单。
- 在线交易开启时，可下单并使用模拟支付；查看付款时限、配送信息和物流轨迹。
- 提交售后工单、关联本人订单、查看处理进度；支持知识库问答与人工服务入口。

### 员工管理后台

- 工单分配、接单、沟通、附件、内部备注、状态跟踪及 SLA 看板。
- 订单与售后协同、客户资料和内部备注、回访任务、ERP 只读订单同步。
- 管理商城商品、分类、库存、公告、配送规则与交易开关。
- 查看运营指标、同步记录和操作审计。

### API 与业务保障

- NestJS REST API，使用 Prisma 与 PostgreSQL 持久化业务数据。
- 多租户数据隔离：租户上下文、复合关联约束与 PostgreSQL RLS；员工和消费者身份分离。
- Redis、BullMQ 支持限流与异步 SLA 任务；Socket.IO 提供实时工单消息。
- 下单在数据库事务内原子预占库存 15 分钟；库存不足时整单回滚，取消和超时释放幂等处理。
- 支付通过网关抽象接入；默认 Mock 支付仅供开发演示，不产生真实扣款。
- 可选 AI 售后助手：FAQ 知识库引用、回复草稿、摘要和优先级建议；模型不可用时部分能力使用本地规则兜底。

## 技术栈

- **前端**：Vue 3、TypeScript、Vite、Pinia、Element Plus
- **后端**：Node.js、NestJS、Prisma、PostgreSQL、Redis、BullMQ、Socket.IO
- **工程与测试**：Docker Compose、Caddy、GitHub Actions、Jest、Supertest、Playwright

## 本地开发

需要 Node.js 20+ 和 Docker。首次启动前准备本地环境文件，并在 API 环境中配置至少 12 个字符的演示账号密码：

```bash
npm install
cp .env.docker.example .env
cp apps/api/.env.example apps/api/.env
```

启动数据库、迁移并初始化演示数据：

```bash
docker compose -p aftersale-desk up -d db
npm run db:deploy
npm run db:seed
```

分别运行 API、管理端和 H5：

```bash
npm run dev
npm run dev:admin
npm run dev:h5
```

- H5：<http://localhost:5173>
- 管理端：<http://localhost:5174>
- API 健康检查：<http://localhost:3000/api/v1/health>
- Swagger：<http://localhost:3000/api/docs>

全栈 Docker Compose 部署说明及环境变量见 [`.env.docker.example`](.env.docker.example) 和 [`docker-compose.yml`](docker-compose.yml)。生产环境需自行配置安全密钥、邮件服务、合规设置及真实支付渠道；默认 Mock 支付不可用于收款。

## 测试与构建

```bash
npm test                 # API 单元测试
npm run test:e2e          # API E2E
npm run test:ui           # Playwright 浏览器回归
npm run build             # API 构建
npm run build:h5          # H5 构建
npm run build:admin       # 管理端构建
```

## 项目结构与文档

```text
apps/api/     NestJS API、Prisma Schema 与迁移
apps/h5/      消费者 H5
apps/admin/   员工管理后台
scripts/      数据导入及数据库维护脚本
docs/         架构、计划和验证资料
```

- [系统架构与数据隔离设计](docs/architecture.md)
- [API 文档](http://localhost:3000/api/docs)（本地 API 启动后访问）
