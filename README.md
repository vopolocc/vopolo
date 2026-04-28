# AgentForge 🦾

多模型协作编排引擎 — 支持 Leader 调度 + Worker 并行 + 汇总输出的多 Agent 协作系统。

## 架构

```
┌──────────────────┐     ┌──────────────────────┐
│  agent-forge-ui  │────▶│  agent-forge-server   │
│  (前端 HTML)      │     │  (Express + SSE)      │
└──────────────────┘     └──────────────────────┘
                                │
                    ┌───────────┼───────────┐
                    ▼           ▼           ▼
               MiniMax      Qwen      DeepSeek ...
```

## 功能

- **多模型支持**：GLM / MiniMax / Kimi / Doubao / Qwen / DeepSeek / Claude / GPT / Gemini
- **Leader 调度**：自动分析任务，分配子任务给最合适的模型
- **并行执行**：多个 Worker 同时处理子任务
- **SSE 流式**：实时流式输出 Leader 分析 → Worker 并行 → 汇总结果
- **手动指派**：支持单独指定某个 Agent 执行任务
- **优先级排序**：拖拽调整模型优先级
- **双 Key 策略**：前端 localStorage 配置 + 后端 .env 预配，前端优先

## 快速开始

```bash
# 1. 安装依赖
cd agent-forge-server
npm install

# 2. 配置 API Key（至少配一个）
cp .env.example .env
# 编辑 .env 填入你的 API Key

# 3. 启动服务
npm start
# 或开发模式
npm run dev

# 4. 打开浏览器
# http://localhost:3210
```

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/` | 前端页面 |
| GET | `/api/models` | 可用模型列表 |
| GET | `/api/config` | 后端预配状态 |
| POST | `/api/chat` | 单 Agent 流式对话 |
| POST | `/api/dispatch` | Leader 调度 + 并行执行（SSE 流式） |

## 技术栈

- **前端**：原生 HTML/CSS/JS，三栏可拖拽布局
- **后端**：Node.js + Express + SSE
- **模型接口**：OpenAI 兼容格式

## License

MIT
