/**
 * AgentForge 后端服务
 * 多模型协作编排引擎 — 支持 SSE 流式输出
 * 
 * API 端点:
 *  GET  /              — 前端页面
 *  GET  /api/models     — 可用模型列表
 *  GET  /api/config     — 后端预配的 API Key 状态（不暴露 key 本身）
 *  POST /api/chat       — 单 Agent 对话（SSE 流式）
 *  POST /api/dispatch   — Leader 调度 + 并行执行（SSE 流式）
 * 
 * 安全特性:
 *  - 速率限制（每 IP 每分钟最多 N 次请求）
 *  - LLM 请求超时保护（AbortController）
 *  - 客户端断连自动取消流式请求
 *  - 请求 ID 追踪
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// 速率限制
let rateLimit;
try {
  rateLimit = require('express-rate-limit');
} catch (e) {
  console.warn('[AgentForge] express-rate-limit 未安装，速率限制已禁用。安装: npm install express-rate-limit');
}

const app = express();
const PORT = process.env.PORT || 3210;
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || '60', 10);
const LLM_TIMEOUT_MS = parseInt(process.env.LLM_TIMEOUT_MS || '120000', 10);

// ===== 结构化日志 =====
const logger = {
  _ts() { return new Date().toISOString(); },
  info(msg, data) {
    const entry = { ts: this._ts(), level: 'info', msg };
    if (data) entry.data = data;
    console.log(JSON.stringify(entry));
  },
  warn(msg, data) {
    const entry = { ts: this._ts(), level: 'warn', msg };
    if (data) entry.data = data;
    console.warn(JSON.stringify(entry));
  },
  error(msg, data) {
    const entry = { ts: this._ts(), level: 'error', msg };
    if (data) entry.data = data;
    console.error(JSON.stringify(entry));
  }
};

// ===== 中间件 =====
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// 请求 ID 追踪
app.use((req, res, next) => {
  req.id = crypto.randomUUID().slice(0, 8);
  res.setHeader('X-Request-Id', req.id);
  next();
});

// 速率限制
if (rateLimit) {
  const limiter = rateLimit({
    windowMs: 60 * 1000, // 1 分钟
    max: RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // 使用默认 keyGenerator 以兼容 IPv6
    handler: (req, res) => {
      logger.warn('rate_limit_exceeded', { ip: req.ip, requestId: req.id });
      res.status(429).json({ error: '请求过于频繁，请稍后再试', retryAfter: 60 });
    }
  });
  app.use(limiter);
}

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
  'deepseek-v4-pro': {
    id: 'deepseek-v4-pro',
    name: 'deepseek-v4-pro',
    provider: 'deepseek',
    model: 'deepseek-v4-pro',
    baseUrl: () => process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
    apiKey: () => process.env.DEEPSEEK_API_KEY,
    supportsToolCall: true,
    supportsImages: false,
    supportsReasoning: true,
  },
  'deepseek-v4-flash': {
    id: 'deepseek-v4-flash',
    name: 'deepseek-v4-flash',
    provider: 'deepseek',
    model: 'deepseek-v4-flash',
    baseUrl: () => process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
    apiKey: () => process.env.DEEPSEEK_API_KEY,
    supportsToolCall: true,
    supportsImages: false,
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

// ===== LLM 调用核心 — 流式 SSE（支持超时和断连检测） =====
async function* streamLLM({ 
  modelId, apiKey, baseUrl, messages, customModel, 
  temperature = 0.7, maxTokens = 4096, 
  signal, // AbortSignal for cancellation
}) {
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

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  // 合并外部 signal 和内部 timeout signal
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(signal?.aborted ? '客户端已断开连接' : `LLM 请求超时（${LLM_TIMEOUT_MS / 1000}秒）`);
    }
    throw err;
  }

  clearTimeout(timeoutId);

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API 错误 [${resp.status}]: ${errText.slice(0, 500)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let apiTokens = null; // 从 API 返回的 usage 中提取真实 token 数

  try {
    while (true) {
      // 检查是否被取消（包括客户端断连）
      if (signal?.aborted) {
        reader.cancel();
        throw new Error('客户端已断开连接');
      }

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
          
          // 提取真实 token usage（如果 API 在流中返回）
          if (json.usage) {
            apiTokens = json.usage;
          }
          
          if (delta) yield delta;
        } catch (e) {
          // 跳过解析异常的行
        }
      }
    }
  } finally {
    // 确保 reader 被正确关闭
    try { reader.cancel(); } catch (e) { /* ignore */ }
  }

  // 流结束后，尝试从最后一帧提取 usage
  // 注意：某些 provider 在流的最后一帧返回 usage
  return apiTokens;
}

// ===== POST /api/chat — 单 Agent 流式对话 =====
app.post('/api/chat', async (req, res) => {
  const { modelId, messages, apiKey, baseUrl, customModel, temperature, maxTokens, agentId } = req.body;

  if (!modelId && !baseUrl) {
    return res.status(400).json({ error: '缺少 modelId 或 baseUrl' });
  }

  logger.info('chat_request', { requestId: req.id, modelId, agentId, msgCount: messages?.length });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  // 创建 AbortSignal 用于客户端断连检测
  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
    logger.info('client_disconnected', { requestId: req.id, endpoint: 'chat', agentId });
  });

  let tokenCount = 0;

  try {
    for await (const chunk of streamLLM({ 
      modelId, apiKey, baseUrl, messages, customModel, temperature, maxTokens,
      signal: controller.signal 
    })) {
      tokenCount += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId, content: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: 'done', agentId, tokens: tokenCount })}\n\n`);
    logger.info('chat_complete', { requestId: req.id, modelId, agentId, charCount: tokenCount });
  } catch (err) {
    logger.error('chat_error', { requestId: req.id, modelId, agentId, error: err.message });
    res.write(`data: ${JSON.stringify({ type: 'error', agentId, error: err.message })}\n\n`);
  }

  res.end();
});

// ===== POST /api/dispatch — Leader 调度 + 并行执行 =====
app.post('/api/dispatch', async (req, res) => {
  const { task, agents, rankOrder, mode } = req.body;

  if (!task) {
    return res.status(400).json({ error: '缺少 task' });
  }

  // mode: 'auto' | 'direct' | 'dispatch'
  // auto: Leader 先判断复杂度，简单直接答，复杂走调度
  // direct: Leader 直接回答（跳过调度）
  // dispatch: 强制走完整调度流程
  const dispatchMode = mode || 'auto';

  logger.info('dispatch_request', { requestId: req.id, taskLen: task.length, mode: dispatchMode, agentCount: Object.keys(agents || {}).length });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  // 客户端断连检测
  const controller = new AbortController();
  req.on('close', () => {
    controller.abort();
    logger.info('client_disconnected', { requestId: req.id, endpoint: 'dispatch' });
  });

  // ---- Phase 0: 智能路由（auto 模式下 Leader 先判断任务复杂度） ----
  const leaderConfig = agents?.leader || {};
  const leaderModelId = leaderConfig.modelId || 'glm-5.1';
  const leaderKey = leaderConfig.apiKey;
  const leaderBase = leaderConfig.baseUrl;

  let shouldDispatch = dispatchMode === 'dispatch'; // 强制调度模式直接走

  if (dispatchMode === 'auto') {
    // Leader 快速判断：这个任务需要调度团队还是自己直接回答？
    const routeMessages = [
      { role: 'system', content: '判断此任务复杂度。如果需要编程/开发/架构/设计/多步骤/多角色协作，回复YES；如果只是简单问答/闲聊/计算/解释，回复NO。只回复YES或NO。' },
      { role: 'user', content: task }
    ];

    try {
      let routeResult = '';
      for await (const chunk of streamLLM({
        modelId: leaderModelId,
        apiKey: leaderKey,
        baseUrl: leaderBase,
        messages: routeMessages,
        temperature: 0.1,
        maxTokens: 10,
        signal: controller.signal,
      })) {
        routeResult += chunk;
      }
      // 去除推理模型可能输出的 <think>...</think> 标签
      routeResult = routeResult.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/༚[\s\S]*?‫/g, '').trim();
      // 取最后一个字作为判断结果（模型可能在"简"或"复"前输出其他内容）
      const lastChar = routeResult.slice(-1);
      shouldDispatch = lastChar === '复' || routeResult.includes('复');
      logger.info('route_decision', { requestId: req.id, routeResult: routeResult.slice(-20), lastChar, shouldDispatch });
    } catch (err) {
      // 路由判断失败时，默认走调度（安全降级）
      shouldDispatch = true;
      logger.warn('route_error_fallback', { requestId: req.id, error: err.message });
    }
  }

  // 通知前端路由结果
  res.write(`data: ${JSON.stringify({ type: 'route', mode: shouldDispatch ? 'dispatch' : 'direct' })}\n\n`);

  // ---- 直接回复模式（简单任务） ----
  if (!shouldDispatch) {
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'leader', status: 'running' })}\n\n`);

    const directMessages = [
      { role: 'system', content: leaderConfig.prompt || '你是团队 Leader，直接回答用户的问题。简洁、准确、有条理。' },
      { role: 'user', content: task }
    ];

    let directText = '';
    let directTokens = 0;

    try {
      for await (const chunk of streamLLM({
        modelId: leaderModelId,
        apiKey: leaderKey,
        baseUrl: leaderBase,
        messages: directMessages,
        customModel: leaderConfig.customModel,
        signal: controller.signal,
      })) {
        directText += chunk;
        directTokens += chunk.length;
        res.write(`data: ${JSON.stringify({ type: 'chunk', agentId: 'leader', content: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ type: 'done', agentId: 'leader', tokens: directTokens })}\n\n`);
    } catch (err) {
      logger.error('direct_error', { requestId: req.id, error: err.message });
      res.write(`data: ${JSON.stringify({ type: 'error', agentId: 'leader', error: err.message })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'complete', status: 'done' })}\n\n`);
    res.end();
    logger.info('direct_complete', { requestId: req.id, charCount: directTokens });
    return;
  }

  // ---- Phase 1: Leader 分析任务（复杂任务走完整调度） ----
  // leaderConfig/leaderModelId/leaderKey/leaderBase 已在 Phase 0 声明

  const leaderMessages = [
    { role: 'system', content: leaderConfig.prompt || '你是团队 Leader。简洁分析任务，快速分配工作。不要冗长分析，直接给出执行方案和分配。' },
    { role: 'user', content: `任务：${task}\n\n团队成员：${(rankOrder || []).map((id, i) => `${i + 1}. ${id}`).join('、')}\n\n请简洁地：\n1. 用1-2句话说明执行方案\n2. 用 ===DISPATCH=== 后跟 JSON 分配每个成员的具体指令：{"agentId": "指令"}` }
  ];

  let leaderFull = '';
  let leaderTokens = 0;

  try {
    if (controller.signal.aborted) {
      throw new Error('客户端已断开连接');
    }

    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'leader', status: 'running' })}\n\n`);

    for await (const chunk of streamLLM({
      modelId: leaderModelId,
      apiKey: leaderKey,
      baseUrl: leaderBase,
      messages: leaderMessages,
      customModel: leaderConfig.customModel,
      signal: controller.signal,
    })) {
      leaderFull += chunk;
      leaderTokens += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId: 'leader', content: chunk })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({ type: 'done', agentId: 'leader', tokens: leaderTokens })}\n\n`);
    logger.info('dispatch_leader_complete', { requestId: req.id, leaderModelId, charCount: leaderTokens });
  } catch (err) {
    logger.error('dispatch_leader_error', { requestId: req.id, error: err.message });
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
      // 尝试提取 JSON 块（支持嵌套花括号）
      const jsonMatch = extractJSON(jsonStr);
      if (jsonMatch) {
        dispatchMap = JSON.parse(jsonMatch);
        logger.info('dispatch_parsed', { requestId: req.id, assignments: Object.keys(dispatchMap) });
      }
    }
  } catch (e) {
    logger.warn('dispatch_parse_failed', { requestId: req.id, error: e.message });
  }

  // 如果 Leader 没给分配指令，默认给每个 Agent 分配完整任务
  const workerIds = (rankOrder || ['executor', 'coder', 'secretary', 'reviewer']).filter(id => id !== 'leader');
  if (Object.keys(dispatchMap).length === 0) {
    workerIds.forEach(id => { dispatchMap[id] = task; });
    logger.info('dispatch_fallback', { requestId: req.id, workers: workerIds });
  }

  // ---- Phase 2: 并行执行 ----
  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'workers', status: 'running', agents: workerIds })}\n\n`);

  const workerPromises = workerIds.map(async (agentId) => {
    // 检查是否已取消
    if (controller.signal.aborted) {
      return { agentId, text: '', tokens: 0, error: '任务已取消' };
    }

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
        signal: controller.signal,
      })) {
        fullText += chunk;
        tokens += chunk.length;
        res.write(`data: ${JSON.stringify({ type: 'chunk', agentId, content: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ type: 'done', agentId, tokens })}\n\n`);
      logger.info('dispatch_worker_complete', { requestId: req.id, agentId, charCount: tokens });
      return { agentId, text: fullText, tokens, error: null };
    } catch (err) {
      logger.error('dispatch_worker_error', { requestId: req.id, agentId, error: err.message });
      res.write(`data: ${JSON.stringify({ type: 'error', agentId, error: err.message })}\n\n`);
      return { agentId, text: fullText, tokens, error: err.message };
    }
  });

  const workerResults = await Promise.all(workerPromises);

  // 检查是否所有 worker 都失败了
  const successfulResults = workerResults.filter(r => !r.error);
  if (successfulResults.length === 0) {
    logger.error('dispatch_all_workers_failed', { requestId: req.id });
    res.write(`data: ${JSON.stringify({ type: 'error', agentId: 'leader', error: '所有 Worker 执行失败，无法生成汇总' })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'complete', status: 'failed' })}\n\n`);
    res.end();
    return;
  }

  // ---- Phase 3: Leader 汇总 ----
  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'summary', status: 'running' })}\n\n`);

  const summaryInput = successfulResults
    .map(r => `【${r.agentId}】:\n${r.text}`)
    .join('\n\n---\n\n');

  const summaryMessages = [
    { role: 'system', content: '你是团队 Leader，请汇总各成员的工作成果，输出最终结论。要简洁、有条理。' },
    { role: 'user', content: `原始任务：${task}\n\n各成员输出：\n${summaryInput}\n\n请汇总为最终结论。${workerResults.some(r => r.error) ? '\n\n注意：部分成员执行失败，请基于成功的结果进行汇总。' : ''}` }
  ];

  try {
    let summaryTokens = 0;
    for await (const chunk of streamLLM({
      modelId: leaderModelId,
      apiKey: leaderKey,
      baseUrl: leaderBase,
      messages: summaryMessages,
      signal: controller.signal,
    })) {
      summaryTokens += chunk.length;
      res.write(`data: ${JSON.stringify({ type: 'chunk', agentId: 'leader-summary', content: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ type: 'done', agentId: 'leader-summary', tokens: summaryTokens })}\n\n`);
    logger.info('dispatch_summary_complete', { requestId: req.id, charCount: summaryTokens });
  } catch (err) {
    logger.error('dispatch_summary_error', { requestId: req.id, error: err.message });
    res.write(`data: ${JSON.stringify({ type: 'error', agentId: 'leader-summary', error: err.message })}\n\n`);
  }

  res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'complete', status: 'done' })}\n\n`);
  res.end();
  logger.info('dispatch_complete', { requestId: req.id, workers: workerIds.length, successCount: successfulResults.length });
});

/**
 * 从 LLM 输出中提取 JSON 对象（支持嵌套花括号）
 */
function extractJSON(text) {
  // 尝试找到最外层的 { 和对应的 }
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

// ===== 健康检查 =====
app.get('/health', (req, res) => {
  const configured = Object.entries(PROVIDERS).filter(([, p]) => p.apiKey()).length;
  res.json({ status: 'ok', modelsConfigured: configured, totalModels: Object.keys(PROVIDERS).length, uptime: process.uptime() });
});

// ===== 启动 =====
app.listen(PORT, () => {
  console.log('');
  console.log('⚡ AgentForge Server');
  console.log(`   地址:    http://localhost:${PORT}`);
  console.log(`   健康检查: http://localhost:${PORT}/health`);
  console.log(`   超时设置: ${LLM_TIMEOUT_MS / 1000}秒`);
  console.log(`   速率限制: 每分钟 ${RATE_LIMIT_MAX} 次请求${rateLimit ? '' : ' (未启用)'}`);
  console.log('');

  // 检查已配置的模型
  const configured = Object.entries(PROVIDERS).filter(([, p]) => p.apiKey()).map(([, p]) => p.name);
  const unconfigured = Object.entries(PROVIDERS).filter(([, p]) => !p.apiKey()).map(([, p]) => p.name);
  if (configured.length) console.log(`   ✅ 已配置: ${configured.join(', ')}`);
  if (unconfigured.length) console.log(`   ⚠️  未配置: ${unconfigured.join(', ')}（请在 .env 中填入 API Key）`);
  console.log('');
});
