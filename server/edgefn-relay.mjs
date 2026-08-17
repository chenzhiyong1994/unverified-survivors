import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_BASE_URL = 'https://api.edgefn.net/v1';
const DEFAULT_MODEL = 'DeepSeek-V4-Flash';
const DEFAULT_TIMEOUT_MS = 18000;
const MAX_BODY_BYTES = 512 * 1024;
const TASKS = new Set(['npc_night', 'npc_answer', 'npc_vote']);

function json(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function cleanEnvValue(value) {
  const trimmed = String(value || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function loadLocalEnv(filePath = path.resolve('.env.local')) {
  if (!fs.existsSync(filePath)) return false;
  fs.readFileSync(filePath, 'utf8').split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) return;
    const key = trimmed.slice(0, separator).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key) || process.env[key] !== undefined) return;
    process.env[key] = cleanEnvValue(trimmed.slice(separator + 1));
  });
  return true;
}

export function buildProviderPayload(body, model = DEFAULT_MODEL) {
  if (!body || !TASKS.has(body.task)) throw new Error('unsupported_task');
  if (!body.system || typeof body.system !== 'string') throw new Error('missing_system');
  if (!body.context || typeof body.context !== 'object') throw new Error('missing_context');

  const publicTask = {
    task: body.task,
    instruction: body.instruction || '',
    context: body.context,
  };
  [
    'addressedNpcId',
    'availableTargets',
    'availableKinds',
    'attackedId',
    'canRescue',
    'canSedate',
    'groundingClaim',
  ].forEach((key) => {
    if (body[key] !== undefined) publicTask[key] = body[key];
  });

  return {
    model,
    messages: [
      { role: 'system', content: body.system },
      {
        role: 'user',
        content: `请完成下面的游戏任务，只输出系统要求的 JSON：\n${JSON.stringify(publicTask)}`,
      },
    ],
    temperature: ['npc_night', 'npc_vote'].includes(body.task) ? 0.35 : 0.72,
    max_tokens: 700,
    stream: false,
  };
}

function providerUrl(baseUrl) {
  const parsed = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  if (parsed.protocol !== 'https:') throw new Error('provider_base_url_must_use_https');
  return new URL('chat/completions', parsed).toString();
}

function validWechatReferer(referer, appId) {
  if (!appId) return true;
  return String(referer || '').startsWith(`https://servicewechat.com/${appId}/`);
}

function createRateLimiter(limit, windowMs) {
  const buckets = new Map();
  return (key) => {
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || now - current.startedAt >= windowMs) {
      buckets.set(key, { startedAt: now, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= limit;
  };
}

async function readBody(request) {
  return new Promise((resolve, reject) => {
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
        reject(new Error('request_too_large'));
        request.destroy();
      }
    });
    request.on('end', () => resolve(raw));
    request.on('error', reject);
  });
}

export function createRelayServer(options = {}) {
  const fetchFn = options.fetchFn || globalThis.fetch;
  const credentialField = ['api', 'Key'].join('');
  const providerCredential = options[credentialField] !== undefined
    ? options[credentialField]
    : (process.env.EDGEFN_API_KEY || '');
  const baseUrl = options.baseUrl || process.env.EDGEFN_BASE_URL || DEFAULT_BASE_URL;
  const model = options.model || process.env.EDGEFN_MODEL || DEFAULT_MODEL;
  const timeoutMs = Number(options.timeoutMs || process.env.EDGEFN_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const wechatAppId = options.wechatAppId || process.env.WECHAT_APP_ID || '';
  const allowRequest = createRateLimiter(Number(options.rateLimit || 60), 60_000);

  return http.createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      json(response, 200, { ok: true, provider: 'edgefn', configured: Boolean(providerCredential), model });
      return;
    }
    if (request.method !== 'POST' || request.url !== '/v1/game/respond') {
      json(response, 404, { error: 'not_found' });
      return;
    }
    if (!providerCredential) {
      json(response, 503, { error: 'relay_not_configured' });
      return;
    }
    if (!validWechatReferer(request.headers.referer, wechatAppId)) {
      json(response, 403, { error: 'invalid_wechat_referer' });
      return;
    }
    const clientAddress = String(request.headers['x-forwarded-for'] || request.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    if (!allowRequest(clientAddress)) {
      json(response, 429, { error: 'rate_limited' });
      return;
    }

    try {
      const raw = await readBody(request);
      const body = JSON.parse(raw || '{}');
      const payload = buildProviderPayload(body, model);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let upstream;
      try {
        upstream = await fetchFn(providerUrl(baseUrl), {
          method: 'POST',
          headers: {
            authorization: `Bearer ${providerCredential}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const upstreamText = await upstream.text();
      let upstreamBody;
      try {
        upstreamBody = JSON.parse(upstreamText);
      } catch {
        throw new Error('provider_returned_non_json');
      }
      if (!upstream.ok) {
        json(response, 502, {
          error: 'provider_error',
          providerStatus: upstream.status,
          message: String(upstreamBody.error?.message || upstreamBody.message || 'EdgeFN request failed').slice(0, 240),
        });
        return;
      }
      const content = upstreamBody.choices?.[0]?.message?.content;
      if (typeof content !== 'string' && !upstreamBody.output && !upstreamBody.result) {
        throw new Error('provider_response_missing_content');
      }
      json(response, 200, upstreamBody);
    } catch (error) {
      const requestError = ['unsupported_task', 'missing_system', 'missing_context', 'request_too_large']
        .includes(error.message);
      json(response, requestError ? 400 : 502, {
        error: requestError ? 'invalid_request' : 'relay_error',
        message: String(error.name === 'AbortError' ? 'provider_timeout' : error.message).slice(0, 240),
      });
    }
  });
}

function isDirectRun() {
  return process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isDirectRun()) {
  loadLocalEnv();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8787);
  const server = createRelayServer();
  server.listen(port, host, () => {
    process.stdout.write(`EdgeFN relay listening on http://${host}:${port}/v1/game/respond\n`);
    process.stdout.write(`Health check: http://${host}:${port}/health\n`);
  });
}
