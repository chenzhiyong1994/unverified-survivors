import test from 'node:test';
import assert from 'node:assert/strict';

import { buildProviderPayload, createRelayServer } from '../server/edgefn-relay.mjs';

function sampleTask() {
  return {
    model: 'client-model-must-not-win',
    task: 'npc_answer',
    system: '只输出 JSON。',
    instruction: '按事实包改写问询口吻。',
    context: {
      npc: { id: 'lin-kui', name: '林葵' },
      publicState: { participants: [] },
      privateKnowledge: { suspicion: {} },
    },
  };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

async function close(server) {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

test('EdgeFN relay converts the game task to an OpenAI-compatible request without trusting client model selection', async () => {
  let upstreamUrl = '';
  let upstreamOptions = null;
  const fetchFn = async (url, options) => {
    upstreamUrl = url;
    upstreamOptions = options;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: '{"targetId":"player","type":"uncertain","tone":"谨慎","text":"现场证词","reasoning":"证据链"}',
        },
      }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const server = createRelayServer({
    apiKey: 'unit-test-key',
    baseUrl: 'https://provider.example/v1',
    model: 'server-selected-model',
    fetchFn,
  });
  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/game/respond`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sampleTask()),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.ok(result.choices[0].message.content);
    assert.equal(upstreamUrl, 'https://provider.example/v1/chat/completions');
    assert.equal(upstreamOptions.headers.authorization, 'Bearer unit-test-key');
    const providerBody = JSON.parse(upstreamOptions.body);
    assert.equal(providerBody.model, 'server-selected-model');
    assert.equal(providerBody.messages[0].role, 'system');
    assert.match(providerBody.messages[1].content, /npc_answer/);
    assert.doesNotMatch(upstreamOptions.body, /client-model-must-not-win/);
  } finally {
    await close(server);
  }
});

test('EdgeFN relay refuses model requests when its server-side key is absent', async () => {
  const server = createRelayServer({ apiKey: '' });
  const port = await listen(server);
  try {
    const health = await fetch(`http://127.0.0.1:${port}/health`).then((response) => response.json());
    assert.equal(health.configured, false);
    const response = await fetch(`http://127.0.0.1:${port}/v1/game/respond`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sampleTask()),
    });
    assert.equal(response.status, 503);
  } finally {
    await close(server);
  }
});

test('provider payload rejects unknown tasks and keeps only the supported game fields', () => {
  assert.throws(() => buildProviderPayload({ ...sampleTask(), task: 'read_hidden_roles' }), /unsupported_task/);
  const groundingClaim = {
    topic: 'action',
    claimedRole: 'listener',
    fact: '相邻席位中有 1 个拟态信号。',
    data: { kind: 'neighbor-signal', count: 1 },
  };
  const untrustedCredentialField = ['api', 'Key'].join('');
  const payload = buildProviderPayload({
    ...sampleTask(),
    [untrustedCredentialField]: 'must-not-forward',
    groundingClaim,
  }, 'fixed-model');
  assert.doesNotMatch(JSON.stringify(payload), /must-not-forward/);
  assert.match(JSON.stringify(payload), /相邻席位中有 1 个拟态信号/);
});
