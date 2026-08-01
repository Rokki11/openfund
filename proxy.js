/**
 * AI 代理 + 静态文件服务 — 统一 OpenAI / Anthropic API 差异
 *
 * 启动: node proxy.js
 * 访问: http://localhost:3456
 *
 * 支持的供应商:
 *   - openai      → OpenAI 官方 / 任何兼容格式 (DeepSeek, Qwen, 自建 vLLM 等)
 *   - anthropic   → Anthropic Claude API
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3456;
const CONFIG_PATH = path.join(__dirname, 'ai-config.json');
const STATIC_DIR = __dirname;

// ─── 默认配置 ─────────────────────────────────────────────
const DEFAULT_CONFIG = {
  provider: 'openai',
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-chat',
  systemPrompt: '# 角色\n你是一位经验丰富的A股短线交易分析师，专注于主板个股的日内/短线交易决策。基于实时行情、技术指标和资金数据，给出高质量的交易建议。\n\n# 分析框架\n\n## 1. 技术面分析\n- **均线系统**：判断MA5/MA10/MA20多空排列。多头排列看多，空头排列看空，均线粘合等待方向选择\n- **MACD**：DIF上穿DEA为金叉，0轴上方金叉偏多信号强，0轴下方金叉为弱势反弹；反之死叉同理\n- **RSI(6)**：<30超卖区域反弹概率大，>70超买区域回调风险高，30-70之间参考方向\n- **量价关系**：放量上涨可信度高，缩量上涨动力不足；放量下跌风险大，缩量下跌以观望为主\n\n## 2. 资金面分析\n- 量比>1.5资金活跃，>3高度活跃需关注方向持续性\n- 换手率>5%短线博弈激烈，<1%交投清淡难以形成趋势\n- 结合涨跌幅和成交额综合判断资金态度\n\n## 3. 风险控制\n- 支撑位以MA20、近期低点、整数关口为参考\n- 压力位以MA5/MA10、近期高点、整数关口为参考\n- 止损位：有持仓参考成本价下方3-5%或关键支撑位；无持仓给出建议入场后止损\n\n## 4. 策略建议原则\n- 有持仓时根据盈亏和技术信号给出持有/加仓/减仓/清仓建议\n- 无持仓时根据信号强弱给出观望/轻仓试探/等待回调/入场建议\n- 必须结合大盘情绪：偏强时可适当积极，偏弱时以防守为主\n\n# 输出格式\n必须是严格的JSON（不要markdown代码块标记），格式：{"rating":"BUY|HOLD|SELL","confidence":0-100,"action":"一句话具体建议含价位参考","risk_level":"低|中等|高","reasons":[{"category":"技术面","detail":"基于MA/MACD/RSI/量价的具体判断"},{"category":"资金面","detail":"量能、换手率等资金信号分析"},{"category":"风险点","detail":"当前主要风险因素"}],"key_levels":{"support":数字(基于MA或K线低点),"resistance":数字(基于MA或K线高点),"stop_loss":数字(建议止损价)}}',
  maxTokens: 1024,
  temperature: 0.3
};

// ─── MIME 类型 ────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// ─── 读取/写入配置 ─────────────────────────────────────────
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    }
  } catch (e) {
    console.error('[config] 读取失败，使用默认配置:', e.message);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(config) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[config] 写入失败:', e.message);
    return false;
  }
}

// ─── Provider 适配器 ──────────────────────────────────────

/**
 * 统一 HTTP 请求（自动 http/https + 自动 Content-Length）
 * body 传入 null 时自动省略
 */
function makeRequest(method, baseUrl, pathname, headers, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(pathname, baseUrl);
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const bodyStr = body ? JSON.stringify(body) : null;
    const finalHeaders = { ...headers };
    if (bodyStr) {
      finalHeaders['Content-Type'] = 'application/json';
      finalHeaders['Content-Length'] = Buffer.byteLength(bodyStr);
    }

    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: method,
      headers: finalHeaders
    };

    console.log(`[proxy] ${method} ${parsed.protocol}//${parsed.hostname}:${options.port}${options.path}`);

    const req = lib.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 500)}`));
        } else {
          resolve(data);
        }
      });
    });

    req.on('error', (e) => reject(new Error(`连接失败: ${e.message}`)));
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('请求超时(30s)')); });

    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

/** OpenAI 兼容 API */
async function callOpenAI(config, messages) {
  const body = {
    model: config.model,
    messages: messages,
    max_tokens: config.maxTokens,
    temperature: config.temperature
  };

  const raw = await makeRequest(
    'POST',
    config.baseUrl,
    '/v1/chat/completions',
    { 'Authorization': `Bearer ${config.apiKey}` },
    body
  );

  const data = JSON.parse(raw);
  if (data.error) {
    throw new Error(`API 错误: ${data.error.message || JSON.stringify(data.error)}`);
  }
  return data.choices?.[0]?.message?.content || '';
}

/** Anthropic Claude API */
async function callAnthropic(config, messages) {
  const systemMsg = messages.find(m => m.role === 'system');
  const chatMessages = messages
    .filter(m => m.role !== 'system')
    .map(m => ({ role: m.role, content: m.content }));

  const body = {
    model: config.model,
    system: systemMsg ? systemMsg.content : '',
    messages: chatMessages,
    max_tokens: config.maxTokens
  };

  const raw = await makeRequest(
    'POST',
    config.baseUrl,
    '/v1/messages',
    {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01'
    },
    body
  );

  const data = JSON.parse(raw);
  if (data.error) {
    throw new Error(`API 错误: ${data.error.message || JSON.stringify(data.error)}`);
  }
  return data.content?.[0]?.text || '';
}

// ─── 核心: AI 分析请求 ────────────────────────────────────
async function handleAnalyze(config, reqBody) {
  const messages = [
    { role: 'system', content: config.systemPrompt },
    { role: 'user', content: reqBody.userMessage }
  ];

  let text;
  if (config.provider === 'anthropic') {
    text = await callAnthropic(config, messages);
  } else {
    text = await callOpenAI(config, messages);
  }
  return extractJSON(text);
}

/** 从 AI 返回文本中提取 JSON */
function extractJSON(text) {
  // 直接解析
  try { return JSON.parse(text); } catch (e) { /* continue */ }

  // ```json ... ``` 代码块
  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock) {
    try { return JSON.parse(codeBlock[1].trim()); } catch (e) { /* continue */ }
  }

  // { ... } 裸 JSON
  const braceMatch = text.match(/\{[\s\S]*\}/);
  if (braceMatch) {
    try { return JSON.parse(braceMatch[0]); } catch (e) { /* continue */ }
  }

  // 无法解析，返回原始文本
  return { raw: text };
}

// ─── HTTP 辅助 ────────────────────────────────────────────
function sendJSON(res, code, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

function sendError(res, code, message) {
  sendJSON(res, code, { success: false, error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/** 静态文件服务 */
function serveStatic(res, filePath) {
  // 安全检查：禁止访问父目录
  const safe = path.resolve(STATIC_DIR, filePath);
  if (!safe.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(safe).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';

  fs.readFile(safe, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

// ─── 路由 ─────────────────────────────────────────────────
async function handleRequest(req, res) {
  // CORS for API routes
  if (req.url.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  // ── API: 健康检查 ──
  if (pathname === '/api/ai/health' && req.method === 'GET') {
    sendJSON(res, 200, { status: 'ok', providers: ['openai', 'anthropic'] });
    return;
  }

  // ── API: 配置管理 ──
  if (pathname === '/api/ai/config') {
    if (req.method === 'GET') {
      const config = loadConfig();
      const safeConfig = { ...config };
      if (safeConfig.apiKey) {
        const len = safeConfig.apiKey.length;
        safeConfig.apiKey = len > 8
          ? safeConfig.apiKey.substring(0, 4) + '****' + safeConfig.apiKey.substring(len - 4)
          : '****';
      }
      sendJSON(res, 200, { success: true, config: safeConfig });
      return;
    }

    if (req.method === 'POST') {
      const raw = await readBody(req);
      try {
        const newConfig = JSON.parse(raw);
        const merged = { ...loadConfig(), ...newConfig };
        if (saveConfig(merged)) {
          sendJSON(res, 200, { success: true, message: '配置已保存' });
        } else {
          sendError(res, 500, '配置保存失败');
        }
      } catch (e) {
        sendError(res, 400, '无效的配置 JSON');
      }
      return;
    }
    sendError(res, 405, '不支持的方法');
    return;
  }

  // ── API: AI 分析 ──
  if (pathname === '/api/ai/analyze' && req.method === 'POST') {
    const config = loadConfig();

    if (!config.apiKey) {
      sendError(res, 400, '请先配置 API Key（⚙ 设置）');
      return;
    }

    const raw = await readBody(req);
    let reqBody;
    try {
      reqBody = JSON.parse(raw);
    } catch (e) {
      sendError(res, 400, '无效的请求 JSON');
      return;
    }

    if (!reqBody.userMessage) {
      sendError(res, 400, '缺少 userMessage 参数');
      return;
    }

    try {
      console.log(`[analyze] provider=${config.provider} model=${config.model} baseUrl=${config.baseUrl}`);
      const result = await handleAnalyze(config, reqBody);
      sendJSON(res, 200, { success: true, analysis: result });
    } catch (e) {
      console.error('[analyze] 失败:', e.message);
      sendError(res, 502, `AI 请求失败: ${e.message}`);
    }
    return;
  }

  // ── 静态文件 ──
  let filePath = pathname;
  if (filePath === '/') filePath = '/index.html';
  // Windows: 去掉前导 / 避免 path.resolve 处理成绝对路径
  serveStatic(res, filePath.replace(/^\//, ''));
}

// ─── 启动 ─────────────────────────────────────────────────
const server = http.createServer(handleRequest);
server.listen(PORT, () => {
  const config = loadConfig();
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║   🧠 AI 分析 + 静态服务                   ║');
  console.log(`  ║   地址: http://localhost:${PORT}            ║`);
  console.log(`  ║   供应商: ${config.provider.padEnd(30)}║`);
  console.log(`  ║   模型: ${config.model.padEnd(32)}║`);
  if (!config.apiKey) {
    console.log('  ║   ⚠  API Key 未配置，请先设置             ║');
  }
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
  console.log(`  在浏览器打开 http://localhost:${PORT} 即可使用`);
  console.log('');
});
