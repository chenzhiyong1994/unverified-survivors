import Random from './random.js';
import {
  CAST,
  FACTION,
  ROLE,
  ROLE_META,
  STORY,
  getFaction,
  getRoleMeta,
} from './content.js';
import {
  applyIsolationKnowledge,
  chooseGuardTarget,
  chooseInspectionTarget,
  chooseMedicAction,
  chooseMimicTarget,
  chooseVote,
  createMind,
  describeNpcReasoning,
} from './npc-brain.js';

const ROLE_DECK = [
  ROLE.MIMIC,
  ROLE.MIMIC,
  ROLE.INSPECTOR,
  ROLE.MEDIC,
  ROLE.GUARD,
  ROLE.LISTENER,
  ROLE.SURVIVOR,
];

function alive(players, predicate) {
  return players.filter((player) => player.alive && (!predicate || predicate(player)));
}

function playerById(state, id) {
  return state.players.find((player) => player.id === id);
}

function countVotes(votes) {
  return Object.keys(votes).reduce((result, voterId) => {
    const targetId = votes[voterId];
    if (targetId) result[targetId] = (result[targetId] || 0) + 1;
    return result;
  }, {});
}

function livingNeighbors(state, characterId) {
  const index = state.players.findIndex((character) => character.id === characterId);
  if (index < 0) return [];
  const neighbors = [];
  [-1, 1].forEach((direction) => {
    for (let offset = 1; offset < state.players.length; offset += 1) {
      const candidate = state.players[(index + direction * offset + state.players.length) % state.players.length];
      if (candidate.alive && candidate.id !== characterId) {
        neighbors.push(candidate);
        break;
      }
    }
  });
  return neighbors;
}

function assignRoles(rng, requestedRole) {
  if (!requestedRole) return rng.shuffle(ROLE_DECK);
  const remaining = ROLE_DECK.slice();
  const index = remaining.indexOf(requestedRole);
  if (index === -1) throw new Error(`Unsupported player role: ${requestedRole}`);
  remaining.splice(index, 1);
  return [requestedRole].concat(rng.shuffle(remaining));
}

function assignClaimedRoles(rng, players) {
  const covers = rng.shuffle([
    ROLE.INSPECTOR,
    ROLE.MEDIC,
    ROLE.GUARD,
    ROLE.LISTENER,
    ROLE.SURVIVOR,
  ]);
  let coverIndex = 0;
  return players.reduce((claims, character) => {
    if (character.isPlayer) return claims;
    claims[character.id] = character.faction === FACTION.MIMIC
      ? covers[coverIndex++ % covers.length]
      : character.role;
    return claims;
  }, {});
}

export default class GameEngine {
  constructor(options) {
    this.options = options || {};
    this.restart(this.options);
  }

  restart(options) {
    const settings = options || {};
    const seed = settings.seed || `rain-${Date.now()}`;
    this.rng = new Random(seed);
    const roles = assignRoles(this.rng, settings.playerRole);
    const player = {
      id: 'player',
      name: '你',
      age: null,
      occupation: '最后进入避难层的乘客',
      bio: '你的记忆停在列车急刹的那一刻。',
      memoryAnchor: '你记得自己进门时，门禁屏上短暂闪过了数字 5。',
      portrait: -1,
      color: '#d6b06e',
      personality: { logic: 0.7, empathy: 0.6, nerve: 0.65, deception: 0.62, conformity: 0.4, initiative: 0.7 },
      voice: 'player',
      isPlayer: true,
      role: roles[0],
      faction: getFaction(roles[0]),
      alive: true,
      wounded: false,
      cause: null,
    };
    const activeCast = this.rng.shuffle(CAST).slice(0, ROLE_DECK.length - 1);
    const npcs = activeCast.map((character, index) => ({
      ...character,
      isPlayer: false,
      role: roles[index + 1],
      faction: getFaction(roles[index + 1]),
      alive: true,
      wounded: false,
      cause: null,
    }));
    const players = [player].concat(npcs);
    const minds = {};
    npcs.forEach((npc) => {
      minds[npc.id] = createMind(npc, players, this.rng);
    });
    const credibility = {};
    players.forEach((character) => {
      credibility[character.id] = character.isPlayer ? 0.55 : 0.48 + character.personality.logic * 0.12;
    });
    const claimedRoles = assignClaimedRoles(this.rng, players);

    this.state = {
      seed,
      story: STORY,
      phase: 'intro',
      round: 0,
      danger: 0,
      maxDanger: 4,
      maxRounds: 4,
      players,
      minds,
      credibility,
      playerKnowledge: {},
      playerItems: { rescue: true, sedative: true },
      playerLastProtectedId: null,
      night: null,
      dawn: null,
      vote: null,
      winner: null,
      victoryReason: null,
      publicLog: [],
      caseFile: {
        roleDistribution: ROLE_DECK.reduce((distribution, role) => {
          distribution[role] = (distribution[role] || 0) + 1;
          return distribution;
        }, {}),
        claimedRoles,
        records: [],
        interferenceHistory: [],
        marks: players.reduce((marks, character) => {
          if (!character.isPlayer) marks[character.id] = 'unknown';
          return marks;
        }, {}),
        revealedRoles: {},
      },
      inquiry: null,
      ai: {
        enabled: Boolean(settings.aiEnabled),
        configured: Boolean(settings.aiConfigured),
        pending: false,
        status: settings.aiEnabled ? '等待模型接管' : '本地人格引擎',
        error: null,
      },
    };
    return this.state;
  }

  getState() {
    return this.state;
  }

  getPlayer() {
    return playerById(this.state, 'player');
  }

  getPlayerRoleMeta() {
    return getRoleMeta(this.getPlayer().role);
  }

  setAiMode(enabled, configured) {
    this.state.ai.enabled = Boolean(enabled);
    this.state.ai.configured = Boolean(configured);
    this.state.ai.pending = false;
    this.state.ai.error = null;
    this.state.ai.status = enabled
      ? (configured ? 'AI 已接管 NPC' : 'AI 端点待配置')
      : '本地人格引擎';
    return this.state.ai;
  }

  setAiPending(pending, status) {
    this.state.ai.pending = Boolean(pending);
    if (status) this.state.ai.status = status;
  }

  setAiError(message) {
    this.state.ai.pending = false;
    this.state.ai.error = message || null;
    this.state.ai.status = message ? 'AI 暂时失联，已回退本地人格' : 'AI 已接管 NPC';
  }

  advance() {
    const phase = this.state.phase;
    if (phase === 'intro') {
      this.state.phase = 'role';
    } else if (phase === 'role') {
      this.prepareNight();
    } else if (phase === 'dawn') {
      if (this.state.winner) this.finishGame();
      else this.prepareInquiry();
    } else if (phase === 'inquiry') {
      this.state.phase = 'vote';
    } else if (phase === 'voteResult') {
      if (this.state.winner) this.finishGame();
      else this.prepareNight();
    }
    return this.state;
  }

  prepareInquiry() {
    const maxQuestions = this.getPlayer().alive ? 3 : 0;
    this.state.inquiry = {
      maxQuestions,
      remainingQuestions: maxQuestions,
      asked: {},
      currentRecordId: null,
    };
    this.state.phase = 'inquiry';
    return this.state;
  }

  askNpc(targetId, topic) {
    if (this.state.phase !== 'inquiry') throw new Error('Inquiry is not available now.');
    if (!this.getPlayer().alive) throw new Error('The player can no longer conduct inquiries.');
    const target = playerById(this.state, targetId);
    if (!target || target.isPlayer || !target.alive) throw new Error('Inquiry target is unavailable.');
    const selectedTopic = topic || 'identity';
    const key = `${targetId}:${selectedTopic}`;
    if (this.state.inquiry.asked[key]) throw new Error('This question was already asked this round.');
    if (this.state.inquiry.remainingQuestions <= 0) throw new Error('No inquiry questions remain.');

    const claimedRole = this.state.caseFile.claimedRoles[targetId];
    const meta = getRoleMeta(claimedRole);
    const claim = this.buildInquiryClaim(target, claimedRole, selectedTopic);
    const record = {
      id: `r${this.state.round}-q${this.state.caseFile.records.length + 1}`,
      round: this.state.round,
      speakerId: targetId,
      topic: selectedTopic,
      claimedRole,
      fact: claim.fact,
      data: claim.data,
      text: claim.text || `“${claim.fact}”`,
      source: '当事人自述',
      aiGenerated: false,
    };
    this.state.caseFile.records.push(record);
    this.state.inquiry.asked[key] = true;
    this.state.inquiry.remainingQuestions -= 1;
    this.state.inquiry.currentRecordId = record.id;
    return record;
  }

  cycleMark(targetId) {
    const target = playerById(this.state, targetId);
    if (!target || target.isPlayer) throw new Error('Dossier target is unavailable.');
    const marks = ['unknown', 'trusted', 'suspect', 'critical'];
    const current = this.state.caseFile.marks[targetId] || marks[0];
    const next = marks[(marks.indexOf(current) + 1) % marks.length];
    this.state.caseFile.marks[targetId] = next;
    return next;
  }

  replaceInquiryNarration(recordId, narration) {
    const record = this.state.caseFile.records.find((item) => item.id === recordId);
    if (!record) throw new Error('Inquiry record is unavailable.');
    record.text = String(narration && narration.text || record.text).slice(0, 180);
    record.reasoning = String(narration && narration.reasoning || '').slice(0, 100);
    record.aiGenerated = Boolean(narration && narration.aiGenerated);
    return record;
  }

  buildInquiryClaim(target, claimedRole, topic) {
    const meta = getRoleMeta(claimedRole);
    if (topic === 'identity') {
      return {
        fact: `${target.name}自称本轮职能是“${meta.name}”。`,
        data: { kind: 'role-claim', role: claimedRole },
        text: `“我负责的是${meta.name}。${meta.short}”`,
      };
    }

    if (topic === 'action') {
      const truthful = target.faction === FACTION.HUMAN;
      const claimRng = new Random(`${this.state.seed}:claim:${this.state.round}:${target.id}:${topic}`);
      if (claimedRole === ROLE.LISTENER) {
        const neighbors = livingNeighbors(this.state, target.id);
        const actual = this.state.night.signalReadings[target.id]
          || { neighborIds: neighbors.map((character) => character.id), count: 0 };
        const count = truthful ? actual.count : (actual.count + 1 + claimRng.integer(0, 1)) % 3;
        const names = actual.neighborIds.map((id) => playerById(this.state, id).name);
        return {
          fact: `${target.name}称相邻席位${names.join('、')}中有 ${count} 个拟态信号。`,
          data: { kind: 'neighbor-signal', neighborIds: actual.neighborIds.slice(), count },
        };
      }
      if (claimedRole === ROLE.INSPECTOR) {
        const report = truthful ? this.state.night.actionReports[target.id] : null;
        const fallbackTargets = alive(this.state.players, (character) => character.id !== target.id);
        const selected = report && report.targetId
          ? playerById(this.state, report.targetId)
          : claimRng.pick(fallbackTargets);
        const isMimic = report && report.kind === 'inspect'
          ? report.isMimic
          : selected && selected.faction !== FACTION.MIMIC;
        return {
          fact: selected
            ? `${target.name}称核验了${selected.name}，结果为${isMimic ? '拟态反应' : '人类反应'}。`
            : `${target.name}称辨识器没有留下有效读数。`,
          data: { kind: 'faction-check', targetId: selected ? selected.id : null, isMimic: Boolean(isMimic) },
        };
      }
      if (claimedRole === ROLE.GUARD) {
        const guardCandidates = alive(this.state.players, (character) => character.id !== target.id);
        const fabricatedTarget = claimRng.pick(guardCandidates);
        const report = this.state.night.actionReports[target.id];
        const protectedId = truthful
          ? report && report.targetId
          : fabricatedTarget && fabricatedTarget.id;
        const protectedTarget = playerById(this.state, protectedId);
        return {
          fact: protectedTarget
            ? `${target.name}称本轮封闭了${protectedTarget.name}所在的休息室。`
            : `${target.name}称封闭门没有成功启动。`,
          data: { kind: 'protection', targetId: protectedTarget ? protectedTarget.id : null },
        };
      }
      if (claimedRole === ROLE.MEDIC) {
        const report = this.state.night.actionReports[target.id];
        const used = truthful && report && ['rescue', 'sedate'].includes(report.kind);
        return {
          fact: used
            ? `${target.name}称本轮动用了医疗箱，封条已经破坏。`
            : `${target.name}称本轮没有动用医疗箱。`,
          data: { kind: 'medical', used: Boolean(used) },
        };
      }
      return {
        fact: `${target.name}提供了一条现场记忆：${target.sceneMemory}`,
        data: { kind: 'scene-memory', text: target.sceneMemory },
      };
    }

    const mind = this.state.minds[target.id];
    const candidates = alive(this.state.players, (character) => character.id !== target.id);
    const ranked = candidates.sort((left, right) => (mind.suspicion[right.id] || 0) - (mind.suspicion[left.id] || 0));
    const suspect = target.faction === FACTION.MIMIC
      ? ranked.find((character) => character.faction === FACTION.HUMAN) || ranked[0]
      : ranked[0];
    return {
      fact: suspect
        ? `${target.name}要求优先核对${suspect.name}的记录。`
        : `${target.name}暂时拒绝点名。`,
      data: { kind: 'nomination', targetId: suspect ? suspect.id : null },
    };
  }

  prepareNight() {
    this.state.round += 1;
    const player = this.getPlayer();
    this.state.night = {
      attackedId: null,
      protectedId: null,
      rescuedId: null,
      sedatedId: null,
      inspectedId: null,
      signalReadings: {},
      actionReports: {},
      interferedId: null,
      playerAction: null,
      reasoning: {},
    };

    const livingMimics = alive(this.state.players, (character) => character.faction === FACTION.MIMIC);
    if (livingMimics.length) {
      const interferenceRng = new Random(`${this.state.seed}:interference:${this.state.round}`);
      const interferenceTarget = interferenceRng.pick(alive(this.state.players, (character) => character.faction === FACTION.HUMAN));
      this.state.night.interferedId = interferenceTarget ? interferenceTarget.id : null;
    }

    if (livingMimics.length && (player.role !== ROLE.MIMIC || !player.alive)) {
      const target = chooseMimicTarget(this.state, this.rng);
      this.state.night.attackedId = target ? target.id : null;
    }
    this.state.phase = 'night';
    return this.state;
  }

  getNightPrompt() {
    const player = this.getPlayer();
    if (!player.alive) {
      return { kind: 'wait', title: '监控旁听', description: '你已经失去行动能力，只能等待应急照明恢复。', targets: [] };
    }
    const possibleTargets = alive(this.state.players, (character) => character.id !== player.id);
    if (player.role === ROLE.MIMIC) {
      return {
        kind: 'hunt',
        title: '选择狩猎对象',
        description: '同伴会服从你的决定。避开最容易被保护的人。',
        targets: possibleTargets.filter((character) => character.faction !== FACTION.MIMIC),
      };
    }
    if (player.role === ROLE.INSPECTOR) {
      return {
        kind: 'inspect',
        title: '核验一人',
        description: '检测结果只有你知道。何时公开，同样重要。',
        targets: possibleTargets,
      };
    }
    if (player.role === ROLE.GUARD) {
      return {
        kind: 'protect',
        title: '封闭休息室',
        description: '不能连续保护同一个人。你也可以保护自己。',
        targets: alive(this.state.players, (character) => character.id !== this.state.playerLastProtectedId),
      };
    }
    if (player.role === ROLE.MEDIC) {
      const attacked = playerById(this.state, this.state.night.attackedId);
      return {
        kind: 'medic',
        title: '检查医疗箱',
        description: attacked ? `生命监测显示：${attacked.name}正在失去意识。` : '今晚没有明确的求救信号。',
        attacked,
        canRescue: Boolean(attacked && this.state.playerItems.rescue),
        canSedate: this.state.playerItems.sedative,
        targets: possibleTargets,
      };
    }
    if (player.role === ROLE.LISTENER) {
      return {
        kind: 'wait',
        title: '监听拟态脉冲',
        description: '设备会在照明恢复时报告相邻两席的拟态信号总数，但干扰可能让读数失真。',
        targets: [],
      };
    }
    return { kind: 'wait', title: '保持安静', description: '黑暗中有人移动。记住声音来自哪个方向。', targets: [] };
  }

  performNightAction(kind, targetId, npcActionOverrides) {
    if (this.state.phase !== 'night') throw new Error('Night action is not available now.');
    const player = this.getPlayer();
    const night = this.state.night;
    night.playerAction = { kind, targetId: targetId || null };

    if (player.alive) {
      if (kind === 'hunt' && player.role === ROLE.MIMIC) night.attackedId = targetId;
      if (kind === 'inspect' && player.role === ROLE.INSPECTOR) {
        night.inspectedId = targetId;
        const actual = playerById(this.state, targetId).faction === FACTION.MIMIC;
        this.state.playerKnowledge[targetId] = night.interferedId === player.id ? !actual : actual;
      }
      if (kind === 'protect' && player.role === ROLE.GUARD) {
        if (night.interferedId !== player.id) night.protectedId = targetId;
        this.state.playerLastProtectedId = targetId;
      }
      if (kind === 'rescue' && player.role === ROLE.MEDIC && this.state.playerItems.rescue) {
        if (night.interferedId !== player.id) night.rescuedId = night.attackedId;
        this.state.playerItems.rescue = false;
      }
      if (kind === 'sedate' && player.role === ROLE.MEDIC && this.state.playerItems.sedative) {
        if (night.interferedId !== player.id) night.sedatedId = targetId;
        this.state.playerItems.sedative = false;
      }
    }

    this.resolveNpcNightActions(npcActionOverrides);
    this.resolveNight();
    return this.state;
  }

  resolveNpcNightActions(npcActionOverrides) {
    const night = this.state.night;
    const overrides = npcActionOverrides || {};
    const mimicAction = alive(this.state.players, (character) => !character.isPlayer && character.faction === FACTION.MIMIC)
      .map((npc) => ({ npc, action: overrides[npc.id] }))
      .find((entry) => entry.action && entry.action.kind === 'hunt');
    const playerMimicLeads = this.getPlayer().alive && this.getPlayer().faction === FACTION.MIMIC;
    if (mimicAction && !playerMimicLeads) {
      const target = playerById(this.state, mimicAction.action.targetId);
      if (target && target.alive && target.faction === FACTION.HUMAN) {
        night.attackedId = target.id;
        night.reasoning[mimicAction.npc.id] = mimicAction.action.reasoning || '';
      }
    }
    alive(this.state.players, (character) => !character.isPlayer).forEach((npc) => {
      const override = overrides[npc.id];
      if (npc.role === ROLE.INSPECTOR) {
        const requested = override && override.kind === 'inspect' ? playerById(this.state, override.targetId) : null;
        const target = requested && requested.alive && requested.id !== npc.id
          ? requested
          : chooseInspectionTarget(this.state, npc.id, this.rng);
        if (target) {
          const actual = target.faction === FACTION.MIMIC;
          const reported = night.interferedId === npc.id ? !actual : actual;
          this.state.minds[npc.id].verified[target.id] = reported;
          night.actionReports[npc.id] = { kind: 'inspect', targetId: target.id, isMimic: reported };
        }
        if (requested === target) night.reasoning[npc.id] = override.reasoning || '';
      }
      if (npc.role === ROLE.GUARD) {
        const requested = override && override.kind === 'protect' ? playerById(this.state, override.targetId) : null;
        const target = requested && requested.alive && requested.id !== this.state.minds[npc.id].lastProtectedId
          ? requested
          : chooseGuardTarget(this.state, npc.id, this.rng);
        if (target) {
          if (night.interferedId !== npc.id) night.protectedId = target.id;
          this.state.minds[npc.id].lastProtectedId = target.id;
          night.actionReports[npc.id] = { kind: 'protect', targetId: target.id };
          if (requested === target) night.reasoning[npc.id] = override.reasoning || '';
        }
      }
      if (npc.role === ROLE.MEDIC) {
        const requestedTarget = override ? playerById(this.state, override.targetId) : null;
        const validRescue = override && override.kind === 'rescue' && !this.state.minds[npc.id].usedRescue && night.attackedId;
        const validSedate = override && override.kind === 'sedate' && !this.state.minds[npc.id].usedSedative && requestedTarget && requestedTarget.alive && requestedTarget.id !== npc.id;
        const action = validRescue
          ? { kind: 'rescue', targetId: night.attackedId }
          : validSedate
            ? { kind: 'sedate', targetId: requestedTarget.id }
            : override && override.kind === 'wait'
              ? { kind: 'wait', targetId: null }
              : chooseMedicAction(this.state, npc.id, night.attackedId, this.rng);
        if (action.kind === 'rescue') {
          if (night.interferedId !== npc.id) night.rescuedId = action.targetId;
          this.state.minds[npc.id].usedRescue = true;
        }
        if (action.kind === 'sedate') {
          if (night.interferedId !== npc.id) night.sedatedId = action.targetId;
          this.state.minds[npc.id].usedSedative = true;
        }
        if (override && action.kind === override.kind) night.reasoning[npc.id] = override.reasoning || '';
        night.actionReports[npc.id] = { kind: action.kind, targetId: action.targetId || null };
      }
    });
  }

  resolveNight() {
    const night = this.state.night;
    const missing = [];
    const wounded = [];
    alive(this.state.players, (character) => character.role === ROLE.LISTENER).forEach((listener) => {
      const neighbors = livingNeighbors(this.state, listener.id);
      const reading = {
        neighborIds: neighbors.map((character) => character.id),
        count: neighbors.filter((character) => character.faction === FACTION.MIMIC).length,
      };
      if (night.interferedId === listener.id) {
        const interferenceRng = new Random(`${this.state.seed}:listener-noise:${this.state.round}:${listener.id}`);
        reading.count = (reading.count + 1 + interferenceRng.integer(0, 1)) % 3;
      }
      night.signalReadings[listener.id] = reading;
      night.actionReports[listener.id] = { kind: 'listen', ...reading };
      if (!listener.isPlayer) {
        const mind = this.state.minds[listener.id];
        mind.signalReadings = mind.signalReadings || {};
        mind.signalReadings[this.state.round] = reading;
      }
    });
    const protectedAttack = night.attackedId && night.protectedId === night.attackedId;
    const rescuedAttack = night.attackedId && night.rescuedId === night.attackedId;

    if (night.attackedId && !protectedAttack && !rescuedAttack) {
      const target = playerById(this.state, night.attackedId);
      if (target && target.alive) {
        if (target.wounded) {
          target.alive = false;
          target.cause = 'hunted';
          missing.push(target.id);
        } else {
          target.wounded = true;
          wounded.push(target.id);
        }
        this.state.danger = Math.min(this.state.maxDanger, this.state.danger + 1);
      }
    }
    if (rescuedAttack) {
      const rescued = playerById(this.state, night.attackedId);
      if (rescued && rescued.wounded) rescued.wounded = false;
    }
    if (night.sedatedId) {
      const target = playerById(this.state, night.sedatedId);
      if (target && target.alive) {
        target.alive = false;
        target.cause = 'sedated';
        missing.push(target.id);
      }
    }
    [...new Set(missing)].forEach((id) => {
      const character = playerById(this.state, id);
      if (character) this.revealIdentity(character);
    });

    const message = missing.length
      ? `${missing.map((id) => playerById(this.state, id).name).join('、')}失去生命信号。残留记录确认：${missing.map((id) => {
        const character = playerById(this.state, id);
        return `${character.name}为${getRoleMeta(character.role).name}`;
      }).join('，')}。`
      : wounded.length
        ? `${wounded.map((id) => playerById(this.state, id).name).join('、')}被发现时仍有呼吸，但已经受伤。出口供电又失守了一段。`
        : protectedAttack
          ? '门外传来抓挠声，但封闭门撑到了照明恢复。'
          : rescuedAttack
            ? '有人在黑暗中接受了急救。今晚无人失踪。'
            : '应急灯恢复。今晚无人失踪。';

    this.state.dawn = {
      missingIds: missing,
      woundedIds: wounded,
      message,
      protectedAttack,
      rescuedAttack,
      inspection: night.inspectedId
        ? { targetId: night.inspectedId, isMimic: this.state.playerKnowledge[night.inspectedId] }
        : null,
      signalReading: night.signalReadings.player || null,
      revealedRoles: [...new Set(missing)].reduce((roles, id) => {
        roles[id] = this.state.caseFile.revealedRoles[id];
        return roles;
      }, {}),
    };
    this.state.publicLog.push({ round: this.state.round, type: 'dawn', text: message });
    this.state.caseFile.interferenceHistory.push({
      round: this.state.round,
      targetId: night.interferedId,
    });
    this.raiseSurvivorStress(missing, wounded);
    this.checkVictory();
    this.state.phase = 'dawn';
  }

  raiseSurvivorStress(missingIds, woundedIds = []) {
    Object.keys(this.state.minds).forEach((npcId) => {
      const npc = playerById(this.state, npcId);
      if (!npc || !npc.alive) return;
      const mind = this.state.minds[npcId];
      mind.stress = Math.min(100, mind.stress + (missingIds.length ? 13 : woundedIds.length ? 9 : 5));
      mind.emotion.fear = Math.min(1, mind.emotion.fear + (missingIds.length ? 0.18 : woundedIds.length ? 0.12 : 0.04));
      mind.emotion.grief = Math.min(1, mind.emotion.grief + missingIds.length * 0.14);
      missingIds.forEach((missingId) => {
        delete mind.suspicion[missingId];
      });
    });
  }

  revealIdentity(character) {
    this.state.caseFile.revealedRoles[character.id] = character.role;
    this.state.caseFile.records
      .filter((record) => record.speakerId === character.id)
      .forEach((record) => {
        if (record.topic === 'identity') {
          record.resolution = record.claimedRole === character.role ? 'confirmed' : 'contradiction';
        } else {
          record.resolution = character.faction === FACTION.HUMAN ? 'confirmed-source' : 'unreliable-source';
        }
      });
  }

  castVote(targetId, npcVoteOverrides) {
    if (this.state.phase !== 'vote') throw new Error('Voting is not available now.');
    const votes = {};
    const player = this.getPlayer();
    const authorizedTarget = targetId
      ? alive(this.state.players, (character) => !character.isPlayer).find((character) => character.id === targetId)
      : null;
    if (targetId && !authorizedTarget) throw new Error('Isolation target is unavailable.');
    if (player.alive) votes.player = authorizedTarget ? authorizedTarget.id : null;
    alive(this.state.players, (character) => !character.isPlayer).forEach((npc) => {
      const override = npcVoteOverrides && npcVoteOverrides[npc.id];
      const validOverride = override && alive(this.state.players, (character) => character.id !== npc.id)
        .some((character) => character.id === override);
      const target = validOverride ? playerById(this.state, override) : chooseVote(this.state, npc.id, this.rng);
      votes[npc.id] = target ? target.id : null;
    });
    const counts = countVotes(votes);
    const ranking = Object.keys(counts).sort((left, right) => counts[right] - counts[left]);
    const tie = ranking.length > 1 && counts[ranking[0]] === counts[ranking[1]];
    // 单机研判中 NPC 票是可见建议，玩家持有最终应急隔离授权。
    // 玩家失去行动能力后，才退回幸存 NPC 的多数决定。
    const isolatedId = player.alive
      ? (authorizedTarget ? authorizedTarget.id : null)
      : (ranking.length && !tie ? ranking[0] : null);
    const isolated = isolatedId ? playerById(this.state, isolatedId) : null;
    if (isolated) {
      isolated.alive = false;
      isolated.cause = 'isolated';
      applyIsolationKnowledge(this.state, isolated, votes);
      this.revealIdentity(isolated);
    }
    this.state.vote = {
      votes,
      counts,
      tie,
      isolatedId,
      revealedRole: isolated ? isolated.role : null,
      summary: isolated
        ? `${isolated.name}被锁入隔离舱。身份核验：${getRoleMeta(isolated.role).name}。`
        : player.alive
          ? '你选择暂缓隔离授权。本轮无人被锁入隔离舱。'
          : '幸存者意见未能形成多数，本轮无人被隔离。',
      reasoning: npcVoteOverrides && npcVoteOverrides.reasoning ? npcVoteOverrides.reasoning : {},
    };
    this.state.publicLog.push({ round: this.state.round, type: 'vote', text: this.state.vote.summary });
    this.checkVictory();
    this.state.phase = 'voteResult';
    return this.state;
  }

  checkVictory() {
    const livingMimics = alive(this.state.players, (character) => character.faction === FACTION.MIMIC).length;
    const livingHumans = alive(this.state.players, (character) => character.faction === FACTION.HUMAN).length;
    if (livingMimics === 0) {
      this.state.winner = FACTION.HUMAN;
      this.state.victoryReason = 'all-mimics-isolated';
    } else if (livingMimics > livingHumans) {
      this.state.winner = FACTION.MIMIC;
      this.state.victoryReason = 'outnumbered';
    } else if (this.state.danger >= this.state.maxDanger) {
      this.state.winner = FACTION.MIMIC;
      this.state.victoryReason = 'facility-breach';
    } else if (this.state.phase === 'vote' && this.state.round >= this.state.maxRounds) {
      this.state.winner = FACTION.MIMIC;
      this.state.victoryReason = 'exit-deadline';
    }
    return this.state.winner;
  }

  finishGame() {
    const player = this.getPlayer();
    const playerWon = player.faction === this.state.winner;
    this.state.phase = 'end';
    this.state.ending = {
      playerWon,
      title: this.state.winner === FACTION.HUMAN ? '出口通过核验' : '出口混入异常生命',
      description: this.state.winner === FACTION.HUMAN
        ? '最后一名伪人被隔离。清晨五点四十分，防灾门缓慢开启，雨声第一次从地面传来。'
        : this.state.victoryReason === 'exit-deadline'
          ? '第四次广播结束，排水系统强制开启出口。你们仍没能确认所有身份；走进雨幕的人里，至少有一张脸不属于人类。'
          : this.state.victoryReason === 'facility-breach'
            ? '备用供电彻底失守。出口在黑暗中被人从内侧打开，监控只留下几张走进雨幕的模糊面孔。'
            : '控制室失去回应。出口开启时，监控拍到几张熟悉的脸走进雨幕——其中至少一张不属于人类。',
      playerLine: playerWon ? '你活到了身份被确认的那一刻。' : '你判断错了某个关键的人。',
      reasoning: this.state.players
        .filter((character) => !character.isPlayer)
        .map((character) => describeNpcReasoning(this.state, character.id)),
    };
    return this.state;
  }

  getLivingTargets(includeSelf) {
    const player = this.getPlayer();
    return alive(this.state.players, (character) => includeSelf || character.id !== player.id);
  }

  debugRoles() {
    return this.state.players.map((character) => ({
      id: character.id,
      name: character.name,
      role: character.role,
      faction: character.faction,
      alive: character.alive,
    }));
  }
}

export { FACTION, ROLE, ROLE_META };
