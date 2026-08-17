import test from 'node:test';
import assert from 'node:assert/strict';

import GameEngine, { FACTION, ROLE } from '../js/game/engine.js';
import { chooseMimicTarget } from '../js/game/npc-brain.js';
import Random from '../js/game/random.js';
import { CAST, getRoleMeta } from '../js/game/content.js';
import { buildNpcView } from '../js/ai/ai-client.js';

function reachNight(engine) {
  engine.advance();
  engine.advance();
  assert.equal(engine.getState().phase, 'night');
}

function chooseTarget(engine, faction) {
  return engine.getState().players.find((character) => character.alive && character.id !== 'player' && (!faction || character.faction === faction));
}

function autoFinish(engine, maxSteps = 80) {
  let steps = 0;
  while (engine.getState().phase !== 'end' && steps < maxSteps) {
    const state = engine.getState();
    if (['intro', 'role', 'dawn', 'voteResult'].includes(state.phase)) {
      engine.advance();
    } else if (state.phase === 'night') {
      const prompt = engine.getNightPrompt();
      if (prompt.kind === 'hunt') engine.performNightAction('hunt', prompt.targets[0].id);
      else if (prompt.kind === 'inspect') engine.performNightAction('inspect', prompt.targets[0].id);
      else if (prompt.kind === 'protect') engine.performNightAction('protect', prompt.targets[0].id);
      else if (prompt.kind === 'medic' && prompt.canRescue) engine.performNightAction('rescue');
      else engine.performNightAction('wait');
    } else if (state.phase === 'inquiry') {
      engine.advance();
    } else if (state.phase === 'vote') {
      const player = engine.getPlayer();
      const desiredFaction = player.faction === FACTION.HUMAN ? FACTION.MIMIC : FACTION.HUMAN;
      const target = chooseTarget(engine, desiredFaction) || chooseTarget(engine);
      engine.castVote(target ? target.id : null);
    } else {
      throw new Error(`Unhandled phase: ${state.phase}`);
    }
    steps += 1;
  }
  return steps;
}

test('role deck always contains two mimics and five humans', () => {
  const engine = new GameEngine({ seed: 'deck-check' });
  const roles = engine.debugRoles();
  assert.equal(roles.filter((item) => item.faction === FACTION.MIMIC).length, 2);
  assert.equal(roles.filter((item) => item.faction === FACTION.HUMAN).length, 5);
});

test('same seed produces the same role assignment', () => {
  const left = new GameEngine({ seed: 'repeatable' }).debugRoles();
  const right = new GameEngine({ seed: 'repeatable' }).debugRoles();
  assert.deepEqual(left, right);
});

test('ten-character pool deterministically selects six NPCs per match', () => {
  assert.equal(CAST.length, 10);
  const left = new GameEngine({ seed: 'cast-pool' }).getState().players.slice(1).map((item) => item.id);
  const right = new GameEngine({ seed: 'cast-pool' }).getState().players.slice(1).map((item) => item.id);
  assert.equal(left.length, 6);
  assert.deepEqual(left, right);
  assert.equal(new Set(left).size, 6);
});

test('AI NPC context does not expose other players hidden roles', () => {
  const engine = new GameEngine({ seed: 'ai-knowledge' });
  const state = engine.getState();
  const humanNpc = state.players.find((character) => !character.isPlayer && character.faction === FACTION.HUMAN);
  const view = buildNpcView(state, humanNpc.id);
  assert.equal(view.privateKnowledge.teammateIds.length, 0);
  assert.ok(view.publicState.participants.every((participant) => !Object.hasOwn(participant, 'role')));
  assert.ok(view.publicState.participants.every((participant) => !Object.hasOwn(participant, 'faction')));
});

test('player inspector receives a private faction result', () => {
  const engine = new GameEngine({ seed: 'inspect', playerRole: ROLE.INSPECTOR });
  reachNight(engine);
  const target = engine.getNightPrompt().targets[0];
  engine.performNightAction('inspect', target.id);
  assert.equal(typeof engine.getState().playerKnowledge[target.id], 'boolean');
  const interfered = engine.getState().night.interferedId === 'player';
  assert.equal(engine.getState().playerKnowledge[target.id], (target.faction === FACTION.MIMIC) !== interfered);
});

test('the day opens a limited structured inquiry before isolation', () => {
  const engine = new GameEngine({ seed: 'structured-inquiry', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();

  const state = engine.getState();
  assert.equal(state.phase, 'inquiry');
  assert.equal(state.inquiry.remainingQuestions, 3);

  const target = state.players.find((character) => character.alive && !character.isPlayer);
  const record = engine.askNpc(target.id, 'identity');
  assert.equal(record.speakerId, target.id);
  assert.equal(record.topic, 'identity');
  assert.ok(record.claimedRole);
  assert.ok(record.fact);
  assert.equal(state.inquiry.remainingQuestions, 2);
  assert.throws(() => engine.askNpc(target.id, 'identity'), /already asked/i);

  engine.advance();
  assert.equal(state.phase, 'vote');
});

test('the match enters the first blackout without a generic upgrade draft', () => {
  const engine = new GameEngine({ seed: 'no-upgrade-draft', playerRole: ROLE.SURVIVOR });
  engine.advance();
  assert.equal(engine.getState().phase, 'role');
  engine.advance();
  assert.equal(engine.getState().phase, 'night');
  assert.equal(engine.getState().round, 1);
});

test('the listener receives a private count for the two adjacent seats', () => {
  const engine = new GameEngine({ seed: 'listener-reading', playerRole: ROLE.LISTENER });
  reachNight(engine);
  engine.performNightAction('wait');

  const state = engine.getState();
  const neighbors = [state.players.at(-1), state.players[1]];
  const expected = neighbors.filter((character) => character.faction === FACTION.MIMIC).length;
  assert.deepEqual(state.dawn.signalReading.neighborIds, neighbors.map((character) => character.id));
  assert.equal(state.dawn.signalReading.count, expected);
});

test('an inquiry records a listener claim as comparable names and a count', () => {
  const engine = new GameEngine({ seed: 'listener-testimony', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();

  const state = engine.getState();
  const listener = state.players.find((character) => !character.isPlayer && character.role === ROLE.LISTENER);
  const record = engine.askNpc(listener.id, 'action');
  assert.equal(record.claimedRole, ROLE.LISTENER);
  assert.equal(record.data.kind, 'neighbor-signal');
  assert.equal(record.data.neighborIds.length, 2);
  assert.ok(record.data.count >= 0 && record.data.count <= 2);
  assert.match(record.fact, /相邻席位/);
});

test('hidden signal interference can corrupt an information role without revealing the target', () => {
  let engine = null;
  for (let index = 0; index < 40; index += 1) {
    const candidate = new GameEngine({ seed: `interference-${index}`, playerRole: ROLE.INSPECTOR });
    reachNight(candidate);
    if (candidate.getState().night.interferedId === 'player') {
      engine = candidate;
      break;
    }
  }
  assert.ok(engine, 'expected a deterministic seed that interferes with the player');

  const target = engine.getNightPrompt().targets[0];
  engine.performNightAction('inspect', target.id);
  assert.equal(engine.getState().playerKnowledge[target.id], target.faction !== FACTION.MIMIC);
  assert.equal(Object.hasOwn(engine.getState().dawn, 'interferedId'), false);
});

test('player dossier marks are persistent and do not consume inquiry questions', () => {
  const engine = new GameEngine({ seed: 'dossier-marks', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const state = engine.getState();
  const target = state.players.find((character) => !character.isPlayer && character.alive);

  assert.equal(state.caseFile.marks[target.id], 'unknown');
  assert.equal(engine.cycleMark(target.id), 'trusted');
  assert.equal(engine.cycleMark(target.id), 'suspect');
  assert.equal(engine.cycleMark(target.id), 'critical');
  assert.equal(engine.cycleMark(target.id), 'unknown');
  assert.equal(state.inquiry.remainingQuestions, 3);
});

test('the player can defer isolation to collect another night of evidence', () => {
  const engine = new GameEngine({ seed: 'defer-isolation', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  engine.advance();
  assert.equal(engine.getState().phase, 'vote');

  engine.castVote(null);
  assert.equal(engine.getState().vote.isolatedId, null);
  assert.match(engine.getState().vote.summary, /暂缓隔离/);
  assert.equal(engine.getState().phase, 'voteResult');
});

test('an isolated identity turns earlier claims into resolved evidence', () => {
  const engine = new GameEngine({ seed: 'resolved-claim', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const state = engine.getState();
  const mimic = state.players.find((character) => !character.isPlayer && character.faction === FACTION.MIMIC);
  const record = engine.askNpc(mimic.id, 'identity');
  engine.advance();
  engine.castVote(mimic.id);

  assert.equal(state.caseFile.revealedRoles[mimic.id], ROLE.MIMIC);
  assert.equal(record.resolution, 'contradiction');
  assert.equal(state.vote.revealedRole, ROLE.MIMIC);
});

test('identity, action and nomination become separate comparable records', () => {
  const engine = new GameEngine({ seed: 'three-inquiry-topics', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  const state = engine.getState();
  const target = state.players.find((character) => character.alive && !character.isPlayer);

  const records = ['identity', 'action', 'nomination'].map((topic) => engine.askNpc(target.id, topic));
  assert.deepEqual(records.map((record) => record.topic), ['identity', 'action', 'nomination']);
  assert.ok(records.every((record) => record.data && record.fact));
  assert.equal(state.inquiry.remainingQuestions, 0);
  assert.throws(() => engine.askNpc(state.players.find((character) => character.alive && !character.isPlayer && character.id !== target.id).id, 'identity'), /No inquiry questions/);
});

test('a mimic keeps the same cover identity across multiple rounds', () => {
  const engine = new GameEngine({ seed: 'stable-cover', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  const state = engine.getState();
  const mimic = state.players.find((character) => character.alive && !character.isPlayer && character.faction === FACTION.MIMIC);
  const guard = state.players.find((character) => !character.isPlayer && character.role === ROLE.GUARD);
  const medic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MEDIC);
  const attackTarget = state.players.find((character) => !character.isPlayer && character.faction === FACTION.HUMAN && character.id !== guard.id && character.id !== medic.id);
  const overrides = {
    [mimic.id]: { kind: 'hunt', targetId: attackTarget.id, reasoning: '测试固定夜袭' },
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '测试固定保护' },
    [medic.id]: { kind: 'wait', targetId: null, reasoning: '测试保留药品' },
  };
  engine.performNightAction('wait', null, overrides);
  engine.advance();
  const first = engine.askNpc(mimic.id, 'identity');
  engine.advance();
  engine.castVote(null);
  engine.advance();
  engine.performNightAction('wait', null, overrides);
  engine.advance();
  const second = engine.askNpc(mimic.id, 'identity');
  assert.equal(second.claimedRole, first.claimedRole);
  assert.equal(second.fact, first.fact);
});

test('action inquiries describe the current night instead of cumulative ability use', () => {
  const engine = new GameEngine({ seed: 'current-night-action', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  const state = engine.getState();
  const mimic = state.players.find((character) => !character.isPlayer && character.faction === FACTION.MIMIC);
  const guard = state.players.find((character) => !character.isPlayer && character.role === ROLE.GUARD);
  const medic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MEDIC);
  const attackTarget = state.players.find((character) => !character.isPlayer && character.faction === FACTION.HUMAN && character.id !== guard.id && character.id !== medic.id);

  engine.performNightAction('wait', null, {
    [mimic.id]: { kind: 'hunt', targetId: attackTarget.id, reasoning: '测试固定夜袭' },
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '测试固定保护' },
    [medic.id]: { kind: 'rescue', targetId: attackTarget.id, reasoning: '第一晚使用急救' },
  });
  engine.advance();
  engine.advance();
  engine.castVote(null);
  engine.advance();
  engine.performNightAction('wait', null, {
    [mimic.id]: { kind: 'hunt', targetId: attackTarget.id, reasoning: '测试固定夜袭' },
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '测试固定保护' },
    [medic.id]: { kind: 'wait', targetId: null, reasoning: '第二晚保留行动' },
  });
  engine.advance();

  const record = engine.askNpc(medic.id, 'action');
  assert.equal(record.data.kind, 'medical');
  assert.equal(record.data.used, false);
  assert.match(record.fact, /本轮没有动用/);
});

test('validated AI vote overrides are applied by the rules engine', () => {
  const engine = new GameEngine({ seed: 'ai-votes', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  engine.performNightAction('wait');
  engine.advance();
  engine.advance();
  const state = engine.getState();
  const target = state.players.find((character) => character.alive && character.id !== 'player');
  const overrides = { reasoning: {} };
  state.players.filter((character) => character.alive && !character.isPlayer).forEach((npc) => {
    const validTarget = npc.id === target.id
      ? state.players.find((character) => character.alive && character.id !== npc.id)
      : target;
    overrides[npc.id] = validTarget.id;
    overrides.reasoning[npc.id] = '测试投票依据';
  });
  engine.castVote(target.id, overrides);
  Object.keys(overrides).filter((id) => id !== 'reasoning').forEach((npcId) => {
    assert.equal(engine.getState().vote.votes[npcId], overrides[npcId]);
  });
  assert.deepEqual(engine.getState().vote.reasoning, overrides.reasoning);
});

test('validated AI night choices feed into deterministic resolution', () => {
  const engine = new GameEngine({ seed: 'ai-night', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  const state = engine.getState();
  const mimic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MIMIC);
  const inspector = state.players.find((character) => !character.isPlayer && character.role === ROLE.INSPECTOR);
  const guard = state.players.find((character) => !character.isPlayer && character.role === ROLE.GUARD);
  const medic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MEDIC);
  const inspectTarget = state.players.find((character) => character.alive && character.id !== inspector.id);
  const overrides = {
    [mimic.id]: { kind: 'hunt', targetId: 'player', reasoning: '玩家的公开影响力最高' },
    [inspector.id]: { kind: 'inspect', targetId: inspectTarget.id, reasoning: '当前嫌疑最高' },
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '先保证能力存续' },
    [medic.id]: { kind: 'wait', targetId: null, reasoning: '保留有限药品' },
  };
  engine.performNightAction('wait', null, overrides);
  assert.equal(engine.getState().night.attackedId, 'player');
  assert.equal(typeof engine.getState().minds[inspector.id].verified[inspectTarget.id], 'boolean');
  assert.equal(engine.getState().night.protectedId, guard.id);
  assert.equal(engine.getState().night.reasoning[mimic.id], '玩家的公开影响力最高');
});

test('mimics cannot select targets by reading hidden human roles', () => {
  const left = new GameEngine({ seed: 'fair-targeting', playerRole: ROLE.SURVIVOR });
  const right = new GameEngine({ seed: 'fair-targeting', playerRole: ROLE.SURVIVOR });
  const humanNpcs = right.getState().players.filter((character) => !character.isPlayer && character.faction === FACTION.HUMAN);
  const temporaryRole = humanNpcs[0].role;
  humanNpcs[0].role = humanNpcs[1].role;
  humanNpcs[1].role = temporaryRole;
  const leftTarget = chooseMimicTarget(left.getState(), new Random('same-choice'));
  const rightTarget = chooseMimicTarget(right.getState(), new Random('same-choice'));
  assert.equal(leftTarget.id, rightTarget.id);
});

test('a surviving mimic still hunts after the player mimic is removed', () => {
  const engine = new GameEngine({ seed: 'mimic-continuity', playerRole: ROLE.MIMIC });
  engine.getPlayer().alive = false;
  engine.prepareNight();
  assert.ok(engine.getState().night.attackedId);
  assert.equal(engine.getNightPrompt().kind, 'wait');
});

test('night attacks wound a stable target before removing them', () => {
  const engine = new GameEngine({ seed: 'wound-first', playerRole: ROLE.SURVIVOR });
  reachNight(engine);
  const state = engine.getState();
  const mimic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MIMIC);
  const guard = state.players.find((character) => !character.isPlayer && character.role === ROLE.GUARD);
  const medic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MEDIC);
  engine.performNightAction('wait', null, {
    [mimic.id]: { kind: 'hunt', targetId: 'player', reasoning: '测试夜袭' },
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '不保护玩家' },
    [medic.id]: { kind: 'wait', targetId: null, reasoning: '不使用急救' },
  });
  assert.equal(engine.getPlayer().alive, true);
  assert.equal(engine.getPlayer().wounded, true);
  assert.deepEqual(state.dawn.woundedIds, ['player']);
  assert.equal(state.danger, 1);
});

test('a night death publicly reveals the exact role and resolves its earlier records', () => {
  const engine = new GameEngine({ seed: 'night-role-reveal', playerRole: ROLE.MIMIC });
  reachNight(engine);
  const state = engine.getState();
  const guard = state.players.find((character) => !character.isPlayer && character.role === ROLE.GUARD);
  const medic = state.players.find((character) => !character.isPlayer && character.role === ROLE.MEDIC);
  const target = engine.getNightPrompt().targets.find((character) => character.id !== guard.id && character.id !== medic.id);
  target.wounded = true;
  engine.performNightAction('hunt', target.id, {
    [guard.id]: { kind: 'protect', targetId: guard.id, reasoning: '测试保护' },
    [medic.id]: { kind: 'wait', targetId: null, reasoning: '测试保留药品' },
  });
  assert.equal(state.caseFile.revealedRoles[target.id], target.role);
  assert.equal(state.dawn.revealedRoles[target.id], target.role);
  assert.match(state.dawn.message, new RegExp(getRoleMeta(target.role).name));
});

test('a complete match always reaches a faction ending', () => {
  const rounds = [];
  for (let index = 0; index < 40; index += 1) {
    const engine = new GameEngine({ seed: `simulation-${index}` });
    const steps = autoFinish(engine, 160);
    assert.ok(steps < 80, `simulation ${index} did not terminate`);
    assert.ok([FACTION.HUMAN, FACTION.MIMIC].includes(engine.getState().winner));
    assert.equal(engine.getState().phase, 'end');
    rounds.push(engine.getState().round);
  }
  const averageRounds = rounds.reduce((sum, value) => sum + value, 0) / rounds.length;
  assert.ok(averageRounds >= 2, `expected at least two rounds on average, got ${averageRounds}`);
  assert.ok(Math.max(...rounds) <= 4);
});
