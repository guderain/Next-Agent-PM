# Next Agent PM (Redis + PostgreSQL + Milvus)

基于 Next.js 单体架构的单 Agent 项目，支持登录鉴权、多用户多会话隔离、任务单导出，以及 trim + rolling summary + budget 上下文治理。

## 1. 安装

```bash
cd D:\next-agent-pm
npm install
```

## 2. 环境变量

复制 `.env.example` 为 `.env` 并填写：

```env
OPENAI_API_KEY=your_api_key
OPENAI_MODEL=gpt-4o-mini
OPENAI_BASE_URL=https://api.openai.com/v1

DATABASE_URL="postgresql://postgres:postgres@localhost:5432/next_agent_pm"
REDIS_URL="redis://localhost:6379/0"

MILVUS_ADDRESS=localhost:19530
MILVUS_TOKEN=
MILVUS_COLLECTION=session_memory

AUTH_SECRET=replace_with_long_random_secret
DEMO_USER_EMAIL=demo@local.dev
DEMO_USER_PASSWORD=12345678
```

## 3. 初始化数据库

```bash
npm run prisma:generate
npm run prisma:push
```

## 3.1 一键启动子服务（推荐）

在 `next-agent-pm` 目录执行：

```bash
docker compose up -d
```

这会启动以下子服务：
1. `next-agent-pg`（PostgreSQL）
2. `next-agent-redis`（Redis）
3. `next-agent-milvus-etcd` + `next-agent-milvus-minio` + `next-agent-milvus`（Milvus 依赖栈）

如需停止：

```bash
docker compose down
```

## 4. 启动

```bash
npm run dev
```

打开 `http://localhost:3000`

## 5. 已实现能力

1. Next 单体：UI + API + Agent 同仓同框架。
2. 鉴权：基于 JWT HttpOnly Cookie 的登录态。
3. 多租户隔离：按 `userId + sessionId` 查询与落库。
4. 数据层：PostgreSQL（会话/消息/任务单）+ Redis（滚动摘要缓存）+ Milvus（会话记忆向量检索）。
5. 安全：Prompt 防注入、输入/输出内容安全审核。
6. 上下文治理：trim + rolling summary + budget。
7. 导出：任务单 Markdown 导出下载。

## 6. API

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/sessions`
- `POST /api/sessions`
- `POST /api/agent`
- `GET /api/tickets`
- `GET /api/tickets/export?ticketId=...`
