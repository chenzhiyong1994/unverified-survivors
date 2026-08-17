import test from 'node:test';
import assert from 'node:assert/strict';

import AIClient from '../js/ai/ai-client.js';
import GameEngine, { ROLE } from '../js/game/engine.js';

function reachNight(engine) {
  engine.advance();
  engine.advance();
}

function firstTarget(data) {
  if (Array.isArray(data.availableTargets) && data.availableTargets.length) return data.availableTargets[0].id;
  const npcId = data.context.npc.id;
  const participant = data.context.publicState.participants.find((item) => item.alive && item.id !== npcId);
  return participant && participant.id;
}

function responseFor(data) {
  const targetId = firstTarget(data);
  if (data.task === 'npc_night') {
    const role = data.context.npc.role;
    if (role === '救护员') return { kind: 'wait', targetId: null, reasoning: '测试中保留药品' };
    return {
      kind: role === '伪人' ? 'hunt' : role === '辨识者' ? 'inspect' : 'protect',
      targetId,
      reasoning: '测试夜间选择',
    };
  }
  if (data.task === 'npc_vote') return { targetId, reasoning: '测试投票依据' };
  return {
    targetId: data.addressedNpcId || targetId,
    type: data.task === 'npc_answer' ? 'answer' : 'accuse',
    tone: '测试口吻',
    text: data.groundingClaim
      ? `“我只确认这一点：${data.groundingClaim.fact}其余的我不乱猜。”`
      : `${data.context.npc.name}根据自己的现场记忆给出了一段足够自然且可验证的回答。`,
    reasoning: '测试行为依据',
  };
}

function createWxRequestMock(requests) {
  return {
    request(options) {
      if (options.method === 'GET') {
        queueMicrotask(() => options.success({ statusCode: 200, data: { ok: true, configured: true } }));
        return;
      }
      requests.push(options.data);
      queueMicrotask(() => options.success({ statusCode: 200, data: responseFor(options.data) }));
    },
  };
}

function createFlakyWxRequestMock(requests, shouldFail) {
  let index = 0;
  return {
    request(options) {
      const requestIndex = index;
      index += 1;
      requests.push(options.data);
      queueMicrotask(() => {
        if (shouldFail(requestIndex, options.data)) {
          options.fail({ errMsg: 'request:fail simulated rate limit' });
        } else {
          options.success({ statusCode: 200, data: responseFor(options.data) });
        }
      });
    },
  };
}

test('AI client drives night, grounded inquiry and advisory votes through the relay contract', async () => {
  const requests = [];
  globalThis.wx = createWxRequestMock(requests);
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'ai-contract', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });

  reachNight(engine);
  const nightActions = await client.decideNightActions(engine.getState());
  const nightRequests = requests.filter((item) => item.task === 'npc_night');
  assert.equal(nightRequests.length, 4, 'one mimic leader plus three special-role NPCs should act');
  assert.equal(Object.keys(nightActions).length, 4);
  assert.ok(nightRequests.every((item) => item.context.npc && item.context.privateKnowledge));

  engine.performNightAction('wait', null, nightActions);
  engine.advance();
  const target = engine.getState().players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'action');
  const narration = await client.narrateInquiry(engine.getState(), record);
  engine.replaceInquiryNarration(record.id, narration);
  assert.equal(requests.filter((item) => item.task === 'npc_answer').length, 1);
  assert.equal(requests.find((item) => item.task === 'npc_answer').groundingClaim.fact, record.fact);

  engine.advance();
  const votes = await client.decideVotes(engine.getState());
  const livingNpcs = engine.getState().players.filter((character) => character.alive && !character.isPlayer);
  assert.equal(requests.filter((item) => item.task === 'npc_vote').length, livingNpcs.length);
  assert.equal(Object.keys(votes).filter((key) => key !== 'reasoning').length, livingNpcs.length);
  livingNpcs.forEach((npc) => assert.ok(votes.reasoning[npc.id]));
});

test('AI inquiry narration cannot replace the rules-engine fact packet', async () => {
  const requests = [];
  globalThis.wx = createWxRequestMock(requests);
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'grounded-inquiry', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const state = engine.getState();
  const target = state.players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'action');
  const originalFact = record.fact;
  const originalData = structuredClone(record.data);

  const narration = await client.narrateInquiry(state, record);
  engine.replaceInquiryNarration(record.id, narration);

  const request = requests.find((item) => item.task === 'npc_answer');
  assert.equal(request.groundingClaim.fact, originalFact);
  assert.deepEqual(request.groundingClaim.data, originalData);
  assert.equal(record.fact, originalFact);
  assert.deepEqual(record.data, originalData);
  assert.equal(record.aiGenerated, true);
});

test('AI inquiry narration falls back locally when it omits the exact fact anchor', async () => {
  globalThis.wx = {
    request(options) {
      queueMicrotask(() => options.success({
        statusCode: 200,
        data: {
          targetId: options.data.addressedNpcId,
          type: 'answer',
          tone: '闪烁其词',
          text: '我昨晚去了控制室，还看见另一个人改过口供。',
          reasoning: '模型擅自补写了不存在的现场事件。',
        },
      }));
    },
  };
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'rejected-ungrounded-inquiry', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const target = engine.getState().players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'identity');
  const originalText = record.text;

  const narration = await client.narrateInquiry(engine.getState(), record);

  assert.equal(narration.text, originalText);
  assert.equal(narration.aiGenerated, false);
  assert.match(narration.reasoning, /事实锚点/);
});

test('AI client accepts localhost only for the documented development simulator', () => {
  assert.equal(new AIClient({ endpoint: 'http://127.0.0.1:8787/v1/game/respond' }).isConfigured(), true);
  assert.equal(new AIClient({ endpoint: 'http://localhost:8787/v1/game/respond' }).isConfigured(), true);
  assert.equal(new AIClient({ endpoint: 'http://example.com/v1/game/respond' }).isConfigured(), false);
  assert.equal(new AIClient({ endpoint: 'https://example.com/v1/game/respond' }).isConfigured(), true);
});

test('AI client health check verifies the relay without calling a model task', async () => {
  const requests = [];
  globalThis.wx = createWxRequestMock(requests);
  const client = new AIClient({ endpoint: 'http://127.0.0.1:8787/v1/game/respond' });
  const health = await client.checkHealth();
  assert.equal(health.ok, true);
  assert.equal(requests.length, 0);
});

test('individual NPC vote failures preserve successful advisory votes', async () => {
  const requests = [];
  globalThis.wx = createFlakyWxRequestMock(requests, (index) => index % 2 === 1);
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'partial-ai-votes', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  engine.advance();

  const votes = await client.decideVotes(engine.getState());
  const livingNpcs = engine.getState().players.filter((character) => character.alive && !character.isPlayer);
  const successfulIds = Object.keys(votes).filter((key) => key !== 'reasoning');
  assert.ok(successfulIds.length > 0);
  assert.ok(successfulIds.length < livingNpcs.length);
  assert.equal(Object.keys(votes.reasoning).length, successfulIds.length);
});

test('a rate-limited inquiry keeps the local structured record intact', async () => {
  const requests = [];
  globalThis.wx = createFlakyWxRequestMock(requests, () => true);
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'failed-ai-inquiry', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const target = engine.getState().players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'action');
  const original = { fact: record.fact, data: structuredClone(record.data), text: record.text };
  await assert.rejects(() => client.narrateInquiry(engine.getState(), record), /simulated rate limit/);
  assert.equal(record.fact, original.fact);
  assert.deepEqual(record.data, original.data);
  assert.equal(record.text, original.text);
  assert.equal(record.aiGenerated, false);
});

test('an entirely unavailable relay is surfaced instead of silently pretending AI responded', async () => {
  const requests = [];
  globalThis.wx = createFlakyWxRequestMock(requests, () => true);
  const client = new AIClient({ endpoint: 'https://mock.example/v1/game/respond', model: 'contract-test' });
  const engine = new GameEngine({ seed: 'all-ai-failed', playerRole: ROLE.SURVIVOR, aiEnabled: true, aiConfigured: true });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const target = engine.getState().players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'identity');
  await assert.rejects(() => client.narrateInquiry(engine.getState(), record), /simulated rate limit/);
});
