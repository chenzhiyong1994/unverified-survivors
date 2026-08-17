import AI_CONFIG from './ai-config.js';
import { FACTION, ROLE, getRoleMeta } from '../game/content.js';

const SYSTEM_RULES = `你正在扮演《生者未明》中的一名避难者。这是逃生主题的隐藏身份推理游戏。
必须遵守：
1. 只使用 context 中给你的私人信息和公开记录，绝不能猜读其他人的隐藏身份。
2. 口吻必须像真实人在危急现场说话：短句、停顿、口头习惯和情绪都要符合人物资料，不要写分析报告。
3. 人类要诚实推理；伪人可以撒谎、甩锅、保护同类，但不能直接泄露自己是伪人。
4. 所有名字和术语只能使用逃生/伪人世界观，不得出现狼人杀相关名词。
5. 发言必须先说具体发生了什么，再解释这件事为什么改变判断，最后提出带保留的猜想、担保或追问。禁止只说“某人有问题”“我觉得可疑”这类裸结论，也不能凭空声称别人改过口供。
6. 区分观察、推断和结论强度；间接痕迹不能说成实锤，紧张、停顿、呼吸变化不能单独作为身份判断。
7. context 或 groundingClaim 没有给出的事件一律视为未知，不得补写“某人当时站在哪里/做过什么”。职业只能影响观察方式，不能推导出“学生物就懂线路”一类额外能力。
8. 如果请求包含 groundingClaim，你只能把其中的 fact 和 data 改写成角色口吻，不能增删、替换或否定这些结构化事实。
9. 输出严格 JSON，不要 Markdown。发言任务输出 {"targetId":"id","type":"accuse|defend|uncertain|answer","tone":"四字以内","text":"60到130字口语发言","reasoning":"20到60字证据链摘要"}；投票任务输出 {"targetId":"id","reasoning":"20到50字依据"}；夜间任务输出 {"kind":"hunt|inspect|protect|rescue|sedate|wait","targetId":"id或null","reasoning":"20到50字依据"}。`;

function parseJson(value) {
  if (value && typeof value === 'object') return value;
  const text = String(value || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return JSON.parse(text);
}

function extractPayload(data) {
  if (!data) throw new Error('AI 服务没有返回内容');
  if (data.statement || data.vote) return data.statement || data.vote;
  if (data.output) return parseJson(data.output);
  if (data.result) return parseJson(data.result);
  if (data.choices && data.choices[0] && data.choices[0].message) {
    return parseJson(data.choices[0].message.content);
  }
  return parseJson(data);
}

function validTargets(state, npcId) {
  return state.players.filter((character) => character.alive && character.id !== npcId);
}

function settledValues(results) {
  return results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
}

function throwIfAllRejected(results) {
  if (!results.length || results.some((result) => result.status === 'fulfilled')) return;
  const first = results.find((result) => result.status === 'rejected');
  throw first && first.reason instanceof Error ? first.reason : new Error('AI 请求全部失败');
}

export function buildNpcView(state, npcId) {
  const npc = state.players.find((character) => character.id === npcId);
  const mind = state.minds[npcId];
  if (!npc || !mind) throw new Error(`找不到 NPC：${npcId}`);
  const teammateIds = npc.faction === FACTION.MIMIC
    ? state.players.filter((character) => character.faction === FACTION.MIMIC && character.id !== npcId).map((character) => character.id)
    : [];
  return {
    round: state.round,
    location: state.story.location,
    npc: {
      id: npc.id,
      name: npc.name,
      age: npc.age,
      occupation: npc.occupation,
      bio: npc.bio,
      memoryAnchor: npc.memoryAnchor,
      sceneMemory: npc.sceneMemory,
      speech: npc.speech,
      role: getRoleMeta(npc.role).name,
      faction: npc.faction,
      stress: Math.round(mind.stress),
      wounded: npc.wounded,
      emotion: mind.emotion,
    },
    privateKnowledge: {
      verified: mind.verified,
      teammateIds,
      suspicion: mind.suspicion,
      trust: mind.trust,
      grudges: mind.grudges,
      signalReadings: mind.signalReadings || {},
    },
    publicState: {
      participants: state.players.map((character) => ({
        id: character.id,
        name: character.name,
        occupation: character.occupation,
        alive: character.alive,
        wounded: character.wounded,
        cause: character.alive ? null : character.cause,
      })),
      danger: { current: state.danger, maximum: state.maxDanger },
      exitDeadline: { currentRound: state.round, finalRound: state.maxRounds },
      dawn: state.dawn ? state.dawn.message : null,
      log: state.publicLog.slice(-6),
      inquiryRecords: state.caseFile
        ? state.caseFile.records.slice(-12).map((record) => ({
          round: record.round,
          speakerId: record.speakerId,
          topic: record.topic,
          claimedRole: getRoleMeta(record.claimedRole).name,
          fact: record.fact,
          resolution: record.resolution || null,
        }))
        : [],
    },
  };
}

export default class AIClient {
  constructor(config) {
    this.config = { ...AI_CONFIG, ...(config || {}) };
  }

  isConfigured() {
    const endpoint = String(this.config.endpoint || '').trim();
    return /^https:\/\//i.test(endpoint) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(endpoint);
  }

  request(task, context, extra) {
    if (!this.isConfigured()) return Promise.reject(new Error('AI 服务端点尚未配置'));
    return new Promise((resolve, reject) => {
      wx.request({
        url: this.config.endpoint,
        method: 'POST',
        timeout: this.config.timeoutMs,
        header: { 'content-type': 'application/json' },
        data: {
          model: this.config.model,
          task,
          system: SYSTEM_RULES,
          context,
          ...(extra || {}),
        },
        success: (response) => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(new Error(`AI 服务返回 ${response.statusCode}`));
            return;
          }
          try {
            resolve(extractPayload(response.data));
          } catch (error) {
            reject(new Error(`AI 返回格式错误：${error.message}`));
          }
        },
        fail: (error) => reject(new Error(error.errMsg || 'AI 网络请求失败')),
      });
    });
  }

  checkHealth() {
    if (!this.isConfigured()) return Promise.reject(new Error('AI 服务端点尚未配置'));
    const healthUrl = String(this.config.endpoint).replace(/\/v1\/game\/respond\/?$/i, '/health');
    return new Promise((resolve, reject) => {
      wx.request({
        url: healthUrl,
        method: 'GET',
        timeout: Math.min(this.config.timeoutMs, 5000),
        success: (response) => {
          if (response.statusCode >= 200 && response.statusCode < 300 && response.data && response.data.ok) {
            resolve(response.data);
            return;
          }
          reject(new Error(`AI 中转健康检查返回 ${response.statusCode}`));
        },
        fail: (error) => reject(new Error(error.errMsg || 'AI 中转无法连接')),
      });
    });
  }

  normalizeStatement(state, speakerId, raw, fallbackTargetId) {
    const candidates = validTargets(state, speakerId);
    const targetId = candidates.some((item) => item.id === raw.targetId)
      ? raw.targetId
      : (fallbackTargetId || (candidates[0] && candidates[0].id));
    return {
      speakerId,
      targetId,
      type: ['accuse', 'defend', 'uncertain', 'answer'].includes(raw.type) ? raw.type : 'uncertain',
      tone: String(raw.tone || '现场回应').slice(0, 8),
      text: String(raw.text || '').slice(0, 180),
      reasoning: String(raw.reasoning || '根据当前公开线索和私人判断作出回应。').slice(0, 100),
      strength: 0.1,
      aiGenerated: true,
    };
  }

  async narrateInquiry(state, record) {
    const target = state.players.find((character) => character.id === record.speakerId && !character.isPlayer);
    if (!target) throw new Error('找不到问询对象');
    const view = buildNpcView(state, target.id);
    const raw = await this.request('npc_answer', view, {
      instruction: '把 groundingClaim 改写成符合人物口吻的一段现场回答。必须完整保留其中的人名、数字、角色自称与结论，不得添加新的行动或观察。',
      addressedNpcId: target.id,
      groundingClaim: {
        topic: record.topic,
        claimedRole: record.claimedRole,
        fact: record.fact,
        data: record.data,
      },
    });
    const normalized = this.normalizeStatement(state, target.id, raw, 'player');
    if (!normalized.text.includes(record.fact)) {
      return {
        text: record.text,
        reasoning: 'AI 口吻未通过事实锚点校验，保留本地证词。',
        aiGenerated: false,
      };
    }
    return {
      text: normalized.text,
      reasoning: normalized.reasoning,
      aiGenerated: true,
    };
  }

  async decideNightActions(state) {
    const playerMimicLeads = state.players[0].alive && state.players[0].faction === FACTION.MIMIC;
    const npcs = state.players.filter((character) => character.alive && !character.isPlayer);
    const mimicLeader = playerMimicLeads
      ? null
      : npcs.filter((npc) => npc.faction === FACTION.MIMIC)
        .sort((left, right) => right.personality.initiative - left.personality.initiative)[0];
    const actors = npcs.filter((npc) => [ROLE.INSPECTOR, ROLE.GUARD, ROLE.MEDIC].includes(npc.role));
    if (mimicLeader && !actors.some((npc) => npc.id === mimicLeader.id)) actors.push(mimicLeader);

    const settled = await Promise.allSettled(actors.map(async (npc) => {
      const view = buildNpcView(state, npc.id);
      let candidates = validTargets(state, npc.id);
      let allowedKinds = ['wait'];
      if (npc.faction === FACTION.MIMIC) {
        allowedKinds = ['hunt'];
        candidates = state.players.filter((item) => item.alive && item.faction === FACTION.HUMAN);
      }
      else if (npc.role === ROLE.INSPECTOR) allowedKinds = ['inspect'];
      else if (npc.role === ROLE.GUARD) {
        allowedKinds = ['protect'];
        candidates = state.players.filter((item) => item.alive && item.id !== state.minds[npc.id].lastProtectedId);
      }
      else if (npc.role === ROLE.MEDIC) allowedKinds = ['rescue', 'sedate', 'wait'];
      const raw = await this.request('npc_night', view, {
        instruction: `这是秘密行动。允许动作：${allowedKinds.join('、')}。只能选择 availableTargets 中的目标。`,
        availableTargets: candidates.map((item) => ({ id: item.id, name: item.name })),
        attackedId: npc.role === ROLE.MEDIC ? state.night.attackedId : undefined,
      });
      const kind = allowedKinds.includes(raw.kind) ? raw.kind : 'wait';
      const targetId = candidates.some((item) => item.id === raw.targetId) ? raw.targetId : null;
      const targeted = ['hunt', 'inspect', 'protect', 'sedate'].includes(kind);
      if (targeted && !targetId) throw new Error(`${npc.name}返回了无效夜间目标`);
      return { npcId: npc.id, kind, targetId, reasoning: String(raw.reasoning || '').slice(0, 100) };
    }));
    throwIfAllRejected(settled);

    return settledValues(settled).reduce((actions, result) => {
      actions[result.npcId] = result;
      return actions;
    }, {});
  }

  async decideVotes(state) {
    const voters = state.players.filter((character) => character.alive && !character.isPlayer);
    const settled = await Promise.allSettled(voters.map(async (npc) => {
      const view = buildNpcView(state, npc.id);
      const raw = await this.request('npc_vote', view, { instruction: '必须从仍在场且不是自己的人中选择一个隔离目标。' });
      const candidates = validTargets(state, npc.id);
      const targetId = candidates.some((item) => item.id === raw.targetId) ? raw.targetId : null;
      if (!targetId) throw new Error(`${npc.name}返回了无效投票目标`);
      return { npcId: npc.id, targetId, reasoning: String(raw.reasoning || '').slice(0, 100) };
    }));
    throwIfAllRejected(settled);
    return settledValues(settled).reduce((votes, result) => {
      votes[result.npcId] = result.targetId;
      votes.reasoning[result.npcId] = result.reasoning;
      return votes;
    }, { reasoning: {} });
  }
}
