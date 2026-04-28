/**
 * AgentForge 后端服务
 * 多模型协作编排引擎 — 支持 SSE 流式输出
 * 
 * API 端点:
 *  GET  /              — 前端页面
 *  GET  /api/models     — 可用模型列表
 *  POST /api/chat       — 单 Agent 对话（SSE 流式）
 *  POST /api/dispatch   — Leader 调度 + 并行执行（SSE 流式）
 *  GET  /api/config     — 获取后端预配的 API Key 状态（不暴露 key 本身）
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3210;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// ===== 前端静态文件 =====
const HTML_PATH = path.resolve(__dirname, '..', 'agent-forge-ui.html');
app.get('/', (req, res) => {
  if (fs.existsSync(HTML_PATH)) {
    res.sendFile(HTML_PATH);
  } else {
    res.status(404).send('前端文件未找到，请确保 agent-forge-ui.html 存在');
  }
});

// ===== 模型 Provider 配置 =====
const PROVIDERS = {
  'MiniMax-M2.7-highspeed': {
    id: 'MiniMax-M2.7-highspeed',
    name: 'MiniMax-M2.7 HighSpeed',
    provider: 'minimax',
    model: 'MiniMax-M2.7-highspeed',
    baseUrl: () => process.env.MINIMAX_BASE_URL || 'https://api.minimaxi.com/v1',
    apiKey: () => process.env.MINIMAX_API_KEY,
    supportsToolCall: true,
    supportsImages: false,
    supportsReasoning: true,
  },
  'doubao-seed-2.0-pro': {
    id: 'doubao-seed-2.0-pro',
    name: 'doubao-seed-2.0-pro',
    provider: 'volcengine',
    model: 'doubao-seed-2.0-pro',
    baseUrl: () => process.env.VOLCENGINE_BASE_URL || 'https://ark.cn-beijing.volces.com/api/coding/v3',
    apiKey: () => process.env.VOLCENGINE_API_KEY,
    supportsToolCall: true,
    supportsImages: true,
    supportsReasoning: true,
  },
  'doubao-seed-2.0-code': {
    id: 'doubao-seed-2.0-code',
    name: 'doubao-seed-2.0-code',
    provider: 'volcengine',
    model: 'doubao-seed-2.0-code',
    baseUrl: () => process.env.VOLCENGINE_BASE_URL || 'https://ark.cn-beijing.volces.com/api/coding/v3',
    apiKey: () => process.env.VOLCENGINE_API_KEY,
    supportsToolCall: true,
    supportsImages: false,
    supportsReasoning: true,
  },
  'glm-5.1': {
    id: 'glm-5.1',
    name: 'glm-5.1',
    provider: 'volcengine',
    model: 'glm-5.1',
    baseUrl: () => process.env.VOLCENGINE_BASE_URL || 'https://ark.cn-beijing.volces.com/api/coding/v3',
    apiKey: () => process.env.VOLCENGINE_API_KEY,
    supportsToolCall: true,
    supportsImages: true,
    supportsReasoning: true,
  },
  'kimi-k2.6': {
    id: 'kimi-k2.6',
    name: 'kimi-k2.6',
    provider: 'volcengine',
    model: 'kimi-k2.6',
    baseUrl: () => process.env.VOLCENGINE_BASE_URL || 'https://ark.cn-beijing.volces.com/api/coding/v3',
    apiKey: () => process.env.VOLCENGINE_API_KEY,
    supportsToolCall: true,
    supportsImages: false,
    supportsReasoning: true,
  },
  'qwen3.6-plus': {
    id: 'qwen3.6-plus',
    name: 'qwen3.6-plus',
    provider: 'bailian',
    model: 'qwen3.6-plus',
    baseUrl: () => process.env.BAILIAN_BASE_URL || 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    apiKey: () => process.env.BAILIAN_API_KEY,
    supportsToolCall: true,
    supportsImages: true,
    supportsReasoning: true,
  },
};

// ===== GET /api/models — 可用模型列表 =====
app.get('/api/models', (req, res) => {
  const models = Object.entries(PROVIDERS).map(([id, p]) => ({
    id,
    name: p.name,
    provider: p.provider,
    configured: !!p.apiKey(),
    supportsToolCall: p.supportsToolCall ?? false,
    supportsImages: p.supportsImages ?? false,
    supportsReasoning: p.supportsReasoning ?? false,
  }));
  res.json({ models });
});

// ===== GET /api/config — 后端预配状态 =====
app.get('/api/config', (req, res) => {
  const status = {};
  for (const [id, p] of Object.entries(PROVIDERS)) {
    status[id] = {
      configured: !!p.apiKey(),
      hasEndpoint: !!p.baseUrl(),
      supportsToolCall: p.supportsToolCall ?? false,
      supportsImages: p.supportsImages ?? false,
      supportsReasoning: p.supportsReasoning ?? false,
    };
  }
  res.json(status);
});

// ===== LLM 调用核心 — 流式 SSE =====
async function* streamLLM({ modelId, apiKey, baseUrl, messages, customModel, temperature = 0.7, maxTokens = 4096 }) {
  const provider = PROVIDERS[modelId];
  if (!provider && !baseUrl) throw new Error(`未知模型: ${modelId}`);

  const key = apiKey || (provider && provider.apiKey());
  if (!key) throw new Error(`模型 ${modelId} 未配置 API Key（后端 .env 或前端传入均缺失）`);

  const base = baseUrl || (provider && provider.baseUrl());
  const model = customModel || (provider && provider.model) || modelId;

  const url = `${base}/chat/completions`;

  const body = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: true,
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API 错误 [${resp.status}]: ${errText.slice(0, 500)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return;

      try {
        const json = JSON.parse(data);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch (e) {
        // 跳过解析异常的行
      }
    }
  }
}

// ===== POST /api/chat — 单 Agent 流式对话 =====
app.post('/api/chat', async (req, res) => {
  const { modelId, messages, apiKey, baseUrl, customModel, temperature, maxTokens, agentId } = req.body;

  if (!modelId && !baseUrl) {
    return res.status(400).json({ error: '缺少 modelId 或 baseUrl' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  let tokenCount = 0;

  try {
    for await (const chunk of streamLLM({ modelId, apiKey, baseUrl, messages, customModel, temperature, maxTokens })) {
      tokenCount += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId, content: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: 'done', agentId, tokens: tokenCount })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ type: 'error', agentId, error: err.message })}\n\n`);
  }

  res.end();
});

// ===== POST /api/dispatch — Leader 调度 + 并行执行 =====
app.post('/api/dispatch', async (req, res) => {
  const { task, agents, rankOrder } = req.body;

  if (!task) {
    return res.status(400).json({ error: '缺少 task' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  // ---- Phase 1: Leader 分析任务 ----
  const leaderConfig = agents?.leader || {};
  const leaderModelId = leaderConfig.modelId || 'glm-5.1';
  const leaderKey = leaderConfig.apiKey;
  const leaderBase = leaderConfig.baseUrl;

  const leaderMessages = [
    { role: 'system', content: leaderConfig.prompt || '你是团队 Leader，负责分析用户需求、制定策略、调度团队、汇总结果。' },
    { role: 'user', content: `请分析以下任务需求，制定执行策略，并将子任务分配给团队成员。\n\n任务：${task}\n\n团队成员（按优先级排序）：\n${(rankOrder || []).map((id, i) => `${i + 1}. ${id}`).join('\n')}\n\n请输出：\n1. 任务分析\n2. 执行策略\n3. 给每个成员的具体指令（JSON格式：{"agentId": "指令内容"}）\n\n最后用 ===DISPATCH=== 标记后面跟 JSON 分配指令。` }
  ];

  let leaderFull = '';
  let leaderTokens = 0;

  try {
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'leader', status: 'running' })}\n\n`);

    for await (const chunk of streamLLM({
      modelId: leaderModelId,
      apiKey: leaderKey,
      baseUrl: leaderBase,
      messages: leaderMessages,
      customModel: leaderConfig.customModel,
    })) {
      leaderFull += chunk;
      leaderTokens += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId: 'leader', content: chunk })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'done', agentId: 'leader', tokens: leaderTokens })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ type: 'error', agentId: 'leader', error: err.message })}\n\n`);
    res.end();
    return;
  }

  // ---- 解析 Leader 的分配指令 ----
  let dispatchMap = {};
  try {
    const marker = '===DISPATCH===';
    const idx = leaderFull.indexOf(marker);
    if (idx >= 0) {
      const jsonStr = leaderFull.slice(idx + marker.length).trim();
      // 尝试提取 JSON 块
      const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        dispatchMap = JSON.parse(jsonMatch[0]);
      }
    }
  } catch (e) {
    console.warn('[dispatch] 解析分配指令失败，使用默认分配:', e.message);
  }

  // 如果 Leader 没给分配指令，默认给每个 Agent 分配完整任务
  const workerIds = (rankOrder || ['executor', 'coder', 'secretary', 'reviewer']).filter(id => id !== 'leader');
  if (Object.keys(dispatchMap).length === 0) {
    workerIds.forEach(id => { dispatchMap[id] = task; });
  }

  // ---- Phase 2: 并行执行 ----
  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'workers', status: 'running', agents: workerIds })}\n\n`);

  const workerPromises = workerIds.map(async (agentId) => {
    const agentConf = agents?.[agentId] || {};
    const instruction = dispatchMap[agentId] || task;

    const workerMessages = [
      { role: 'system', content: agentConf.prompt || `你是 ${agentId} 角色，请认真完成分配给你的任务。` },
      { role: 'user', content: instruction }
    ];

    let fullText = '';
    let tokens = 0;

    try {
      for await (const chunk of streamLLM({
        modelId: agentConf.modelId || agentId,
        apiKey: agentConf.apiKey,
        baseUrl: agentConf.baseUrl,
        messages: workerMessages,
        customModel: agentConf.customModel,
      })) {
        fullText += chunk;
        tokens += chunk.length;
        res.write(`data: ${JSON.stringify({ type: 'chunk', agentId, content: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ type: 'done', agentId, tokens })}\n\n`);
      return { agentId, text: fullText, tokens, error: null };
    } catch (err) {
      res.write(`data: ${JSON.stringify({ type: 'error', agentId, error: err.message })}\n\n`);
      return { agentId, text: fullText, tokens, error: err.message };
    }
  });

  const workerResults = await Promise.all(workerPromises);

  // ---- Phase 3: Leader 汇总 ----
  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'summary', status: 'running' })}\n\n`);

  const summaryInput = workerResults
    .filter(r => !r.error)
    .map(r => `【${r.agentId}】:\n${r.text}`)
    .join('\n\n---\n\n');

  const summaryMessages = [
    { role: 'system', content: '你是团队 Leader，请汇总各成员的工作成果，输出最终结论。要简洁、有条理。' },
    { role: 'user', content: `原始任务：${task}\n\n各成员输出：\n${summaryInput}\n\n请汇总为最终结论。` }
  ];

  try {
    let summaryTokens = 0;
    for await (const chunk of streamLLM({
      modelId: leaderModelId,
      apiKey: leaderKey,
      baseUrl: leaderBase,
      messages: summaryMessages,
    })) {
      summaryTokens += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId: 'leader-summary', content: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: 'done', agentId: 'leader-summary', tokens: summaryTokens })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ type: 'error', agentId: 'leader-summary', error: err.message })}\n\n`);
  }

  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'complete', status: 'done' })}\n\n`);
  res.end();
});

// ===== 启动 =====
app.listen(PORT, () => {
  console.log(`\n⚡ AgentForge Server 运行在 http://localhost:${PORT}`);
  console.log(`   前端页面: http://localhost:${PORT}`);
  console.log(`   API 文档: http://localhost:${PORT}/api/models\n`);

  // 检查已配置的模型
  const configured = Object.entries(PROVIDERS).filter(([, p]) => p.apiKey()).map(([, p]) => p.name);
  const unconfigured = Object.entries(PROVIDERS).filter(([, p]) => !p.apiKey()).map(([, p]) => p.name);
  if (configured.length) console.log(`   ✅ 已配置: ${configured.join(', ')}`);
  if (unconfigured.length) console.log(`   ⚠️  未配置: ${unconfigured.join(', ')}（请在 .env 中填入 API Key）`);
  console.log('');
});
