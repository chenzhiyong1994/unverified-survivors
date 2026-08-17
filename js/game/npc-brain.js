import { FACTION, ROLE, getFaction } from './content.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function alivePlayers(state, predicate) {
  return state.players.filter((player) => player.alive && (!predicate || predicate(player)));
}

function byId(state, id) {
  return state.players.find((player) => player.id === id);
}

function chooseByScore(candidates, score, rng) {
  if (!candidates.length) return null;
  return candidates
    .map((candidate) => ({ candidate, value: score(candidate) + rng.between(-0.035, 0.035) }))
    .sort((left, right) => right.value - left.value)[0].candidate;
}

function averageNpcSuspicion(state, targetId) {
  const minds = alivePlayers(state, (player) => !player.isPlayer)
    .map((player) => state.minds[player.id])
    .filter(Boolean);
  if (!minds.length) return 0.25;
  return minds.reduce((total, mind) => total + (mind.suspicion[targetId] || 0), 0) / minds.length;
}

export function createMind(owner, players, rng) {
  const suspicion = {};
  const trust = {};
  players.forEach((other) => {
    if (other.id === owner.id) return;
    const sameMimicFaction = owner.faction === FACTION.MIMIC && other.faction === FACTION.MIMIC;
    suspicion[other.id] = sameMimicFaction ? 0.01 : clamp(0.24 + rng.between(-0.08, 0.08), 0.08, 0.42);
    trust[other.id] = clamp(0.48 + rng.between(-0.12, 0.12), 0.2, 0.75);
  });
  return {
    suspicion,
    trust,
    stress: 12 + rng.integer(0, 12),
    emotion: {
      fear: 0.18 + rng.between(0, 0.12),
      anger: 0.08 + rng.between(0, 0.1),
      grief: 0,
      defensiveness: 0.1,
    },
    grudges: {},
    credibility: 0.52,
    verified: {},
    lastProtectedId: null,
    usedRescue: false,
    usedSedative: false,
    statements: [],
  };
}

export function chooseMimicTarget(state, rng) {
  const mimics = alivePlayers(state, (player) => player.faction === FACTION.MIMIC);
  const humans = alivePlayers(state, (player) => player.faction === FACTION.HUMAN);
  return chooseByScore(humans, (candidate) => {
    const publicStatements = state.discussion
      ? state.discussion.opening.concat(state.discussion.reactions || [])
      : [];
    const exposedThreat = publicStatements.some((statement) => {
      return statement.speakerId === candidate.id && String(statement.type).indexOf('inspection-') === 0;
    }) ? 0.32 : 0;
    const pressure = mimics.reduce((total, mimic) => {
      const mind = state.minds[mimic.id];
      return total + (mind ? (mind.suspicion[candidate.id] || 0) : 0);
    }, 0) / Math.max(mimics.length, 1);
    const socialThreat = state.credibility[candidate.id] || 0.5;
    return exposedThreat + socialThreat * 0.45 + pressure * 0.18;
  }, rng);
}

export function chooseGuardTarget(state, guardId, rng) {
  const mind = state.minds[guardId];
  const guard = byId(state, guardId);
  const candidates = alivePlayers(state, (player) => player.id !== mind.lastProtectedId);
  return chooseByScore(candidates, (candidate) => {
    const selfBias = candidate.id === guard.id ? 0.12 : 0;
    const trust = candidate.id === guard.id ? 0.55 : (mind.trust[candidate.id] || 0.4);
    const publicValue = state.credibility[candidate.id] || 0.5;
    return trust * 0.55 + publicValue * 0.25 + selfBias;
  }, rng);
}

export function chooseInspectionTarget(state, inspectorId, rng) {
  const mind = state.minds[inspectorId];
  const candidates = alivePlayers(state, (player) => player.id !== inspectorId && mind.verified[player.id] === undefined);
  const fallback = alivePlayers(state, (player) => player.id !== inspectorId);
  return chooseByScore(candidates.length ? candidates : fallback, (candidate) => {
    return (mind.suspicion[candidate.id] || 0.25) * 0.7 + (state.credibility[candidate.id] || 0.5) * 0.1;
  }, rng);
}

export function chooseMedicAction(state, medicId, attackedId, rng) {
  const mind = state.minds[medicId];
  if (attackedId && !mind.usedRescue) {
    const targetTrust = mind.trust[attackedId] || 0.46;
    const targetSuspicion = mind.suspicion[attackedId] || 0.25;
    const empathy = byId(state, medicId).personality.empathy;
    if (rng.chance(clamp(0.38 + empathy * 0.45 + targetTrust * 0.2 - targetSuspicion * 0.35, 0.15, 0.92))) {
      return { kind: 'rescue', targetId: attackedId };
    }
  }
  if (!mind.usedSedative && state.round > 1) {
    const suspects = alivePlayers(state, (player) => player.id !== medicId);
    const target = chooseByScore(suspects, (candidate) => mind.suspicion[candidate.id] || 0, rng);
    if (target && (mind.suspicion[target.id] || 0) > 0.72 && rng.chance(0.62)) {
      return { kind: 'sedate', targetId: target.id };
    }
  }
  return { kind: 'wait', targetId: null };
}

const SCENE_LENSES = {
  direct: {
    observe: [
      '断电前我从闸门跑去储物柜，迎面只碰见{target}往回走；灯亮后，那条回程上却多了一串刚踩开的水印',
      '第一次广播响时我在搬堵门的箱子，{target}从配电箱方向出来；等照明恢复，检修盖已经被挪开了',
    ],
    infer: '这不能证明是谁动了手，但{target}的行动正好落在没人能补证的那一段',
    ask: '{target}，别只报一个位置，把从哪儿来、碰见谁、又去了哪儿一次说完；能对上，我就撤回怀疑',
    support: '我搬堵门箱时和{target}走的是同一条路，广播前后都没分开；那段路离配电箱还有两道门',
    defend: '至少在这段时间里，{target}没有机会碰检修盖。先查另一个空档，别拿一句感觉把人锁进去',
  },
  soft: {
    observe: [
      '我发应急水时记得{target}右边袖口还是干的；灯灭过一次，再亮时那只袖口沾了配电箱旁才有的黑灰',
      '我把杯子按人头放在长椅上，{target}那杯起初没人拿；黑暗里有人回来以后，杯子和座位一起换了边',
    ],
    infer: '也可能只是我漏看了，可这个变化说明{target}在黑暗里动过，和大家以为的“留在原地”不一样',
    ask: '我不敢凭这个定人，只想请{target}慢一点说：停电后碰过什么、为什么袖口会变成那样',
    support: '我发水时{target}一直帮我扶着纸杯架，灯灭后也在原处应声；袖口和鞋底都没有配电箱边的黑灰',
    defend: '我只能证明这几分钟，但这几分钟正是检修盖被碰过的时候。先别把{target}当成现成答案',
  },
  measured: {
    observe: [
      '断电前我点过两次人数：{target}先在门边，后来到了配电箱旁，中间没人听见{target}报位置',
      '我让所有人听到广播就原地应声，第一遍{target}在左侧回答，第二遍声音却从检修通道传来',
    ],
    infer: '位置变化本身不是罪证，真正的问题是这段移动没有被说明，偏偏和故障发生的时间重合',
    ask: '所以我只保留怀疑，不下结论。{target}请按“听见广播—移动—停电”的顺序把缺口补上',
    support: '两次点名时{target}都在同一个位置回答，旁边还有人同时应声；这条时间线目前可以互相印证',
    defend: '紧张和沉默都不是证据。现有记录反而替{target}补上了关键几分钟，隔离需要另找依据',
  },
  practical: {
    observe: [
      '我检查过门禁背板，外侧螺丝没动，里面的手动复位杆却有新油印；照明恢复时，{target}正从内侧维修口回来',
      '这次不是普通跳闸：备用保险还在，检修盖先被人抬过。盖板边缘的新划痕，和{target}手里那把金属扣一样宽',
    ],
    infer: '设备不会自己留下新痕，物件相似也不等于人有罪，但{target}确实离故障源最近',
    ask: '{target}把手里拿过什么、为什么去维修口说清楚。只要痕迹能有别的来源，我就改判断',
    support: '我拆背板时{target}一直替我照灯，手上只有纱布，没有能撬盖板的硬物；复位杆出问题前也没离开',
    defend: '这不是替谁讲感情，是工具和时间都对不上。至少这次故障不能直接扣到{target}头上',
  },
  nervous: {
    observe: [
      '停电前有人从我右后方擦过去，衣服上消毒水味很重；灯亮以后，{target}就站在那个方向，袖口还有一道新蹭痕',
      '黑暗里我听见右边先掉了一串钥匙，接着有人往检修通道跑；照明恢复时，{target}正弯腰把钥匙塞回口袋',
    ],
    infer: '我知道方向和气味都可能认错，可这两件事叠在一起，我没法当作什么都没发生',
    ask: '我不是说一定是{target}……能不能先让{target}讲讲那时为什么换了位置，别只说“我没动”',
    support: '灯灭时我抓住的是{target}的袖子，直到备用灯亮都没松开；跑进通道的脚步是在我们另一边',
    defend: '我可能记不准别人，但这一段不会错。先把脚步声的方向查明，再决定要不要怀疑{target}',
  },
  calm: {
    observe: [
      '第一次闪光时，照片里{target}还靠着长椅；十二秒后的第二张里人不见了，配电箱前却多出一道被挡住的影子',
      '我拍到检修通道的反光牌先亮、配电箱的警示条后亮；两次快门之间，只有{target}穿过了画面边缘',
    ],
    infer: '照片只记录位置，不记录动机。我能确认的是{target}有一段没有交代的移动，不能直接确认身份',
    ask: '先别投票。让{target}对着两张照片复述路线，看看影子的方向能不能对应上',
    support: '两次闪光里{target}都在长椅旁，连手里水瓶的角度都没变；配电箱前的影子来自画面外',
    defend: '影像不能证明一个人心里在想什么，却能排除这段移动。今天不该拿{target}填补我们的恐惧',
  },
  earthy: {
    observe: [
      '我给每个人分过一张纸巾，{target}那张原本干干净净；灯亮后上面沾了机油，和检修盖边上的味道一模一样',
      '停电前我把雨伞都收在门边，后来少了一把，配电箱旁却多了水印；那把伞最后是在{target}脚边找到的',
    ],
    infer: '东西到了脚边未必就是本人拿的，可总得有人把这段来龙去脉讲圆，不能装作它自己长腿',
    ask: '{target}别急，我不冤枉人。你从拿纸巾开始往后说，谁碰过你、东西怎么到手上的，一件件来',
    support: '我一直和{target}在长椅边分水分纸，少的那把伞出现时，{target}两只手都在我眼前',
    defend: '做过事的人手上会留痕，没做过也不能硬安。这个时间对得上，我愿意替{target}担保到下一轮',
  },
  clinical: {
    observe: [
      '照明恢复后我检查过大家，{target}掌心有细小金属屑，右腕还有刚被窄边压出的红痕；检修盖边缘正好是同样的宽度',
      '广播前{target}呼吸已经平稳，停电后鞋面却沾了新鲜消毒液；医疗箱没有漏，只有维修通道刚做过消杀',
    ],
    infer: '脉搏和紧张都不能判断身份，我只看能复核的痕迹；这些痕迹说明{target}可能接触过维修通道',
    ask: '我不会用“害怕”给人定罪。{target}只需解释金属屑或消毒液从哪来，我们再判断',
    support: '我在停电前后都替{target}处理腕伤，旧压痕的位置和检修盖不吻合，手掌也没有新金属屑',
    defend: '惊恐反应不是被揭穿，伤痕也有明确来源。现有身体迹象不能支持对{target}的指控',
  },
  analytical: {
    observe: [
      '我按疏散图重走了一遍：从长椅到备用门至少四十步，途中看不见控制灯；可停电前后，只有{target}出现在两端',
      '门磁记录只响过一次，备用门却从内侧换到了半锁；要完成这个动作，必须经过{target}当时守着的窄道',
    ],
    infer: '现有路径少了一个观测点，不能封闭结论；但如果{target}没有移动，就还需要另一个人凭空穿过窄道',
    ask: '先把它当待验证假设。{target}请在图上标出路线，只要能补出第三条路，我撤销标记',
    support: '按疏散图，{target}所在位置到维修口只有一条路；那段时间门磁没响，另一端也有人看守',
    defend: '除非门磁、看守和路线图同时失真，{target}才有机会过去。当前约束不支持隔离',
  },
  brash: {
    observe: [
      '风机坏轴承是三短一长，我听得清清楚楚；停电前多出来那一下是金属盖落地，声音就在{target}那边',
      '黑暗里先有两步跑动，再有检修杆回弹的响声；备用灯一亮，{target}鞋底还在通道铁网上打滑',
    ],
    infer: '声音只能定方向，不能直接定人，可它至少说明{target}所在那边有人碰过设备',
    ask: '我没说抓到现行。{target}要是说自己没动，就解释旁边那两步是谁、金属声又从哪来',
    support: '我和{target}一直在风机下面，听到金属声时我们同时往通道看；脚步从对面传来，不在这边',
    defend: '机械声的方向骗不了人。{target}这段位置能对上，别因为谁嗓门小就先锁谁',
  },
};

function fillLine(line, target) {
  return String(line || '').split('{target}').join(target.name);
}

function compactClause(text, maxLength) {
  const value = String(text || '').replace(/[。！？]+$/, '');
  if (value.length <= maxLength) return value;
  const clipped = value.slice(0, maxLength);
  const punctuation = Math.max(clipped.lastIndexOf('，'), clipped.lastIndexOf('；'));
  return `${punctuation > maxLength * 0.58 ? clipped.slice(0, punctuation) : clipped}…`;
}

function stressBeat(speaker, mind, rng) {
  if (mind.stress < 42) return '';
  if (mind.stress < 70) return rng.pick([` ${speaker.name}停了一下，像是在确认自己的记忆。`, ` ${speaker.speech.underPressure}。`]);
  return rng.pick([` “${speaker.speech.tic}……”${speaker.name}先压住呼吸。`, ` ${speaker.speech.underPressure}。`]);
}

function evidenceFromPreviousVote(state, target, kind) {
  const vote = state.vote;
  if (!vote || !vote.isolatedId || !vote.votes || vote.isolatedId === target.id) return null;
  const isolated = byId(state, vote.isolatedId);
  if (!isolated) return null;
  const isolatedWasMimic = getFaction(vote.revealedRole) === FACTION.MIMIC;
  const targetVotedIsolated = vote.votes[target.id] === isolated.id;
  const targetVote = byId(state, vote.votes[target.id]);

  if (kind === 'accuse' && ((!isolatedWasMimic && targetVotedIsolated) || (isolatedWasMimic && !targetVotedIsolated))) {
    const observation = targetVotedIsolated
      ? `上轮${target.name}把票投给了${isolated.name}，隔离核验后${isolated.name}是人类`
      : `上轮隔离核验确认${isolated.name}是伪人，${target.name}却把票投向了${targetVote ? targetVote.name : '另一个人'}`;
    return {
      source: '上一轮公开表决',
      observation,
      inference: '投错一票不能直接证明身份，但当时的判断依据已经被结果推翻，新的说法必须重新核对',
      request: `${target.name}请把上轮那一票的依据和今晚的行动连起来讲，别只换一个怀疑对象`,
    };
  }

  if (kind === 'defend' && ((isolatedWasMimic && targetVotedIsolated) || (!isolatedWasMimic && !targetVotedIsolated))) {
    const observation = targetVotedIsolated
      ? `上轮${target.name}把票投给了${isolated.name}，隔离核验随后确认${isolated.name}是伪人`
      : `上轮${target.name}没有跟票${isolated.name}，核验结果也证明${isolated.name}是人类`;
    return {
      source: '上一轮公开表决',
      observation,
      inference: '一次判断正确不是永久清白，但至少说明这次判断经过了公开结果验证',
      request: `在出现相反证据前，不该跳过这条记录直接隔离${target.name}`,
    };
  }
  return null;
}

function evidenceFromCurrentTestimony(state, target, kind, currentStatements) {
  const statement = (currentStatements || []).find((item) => item.speakerId === target.id);
  if (!statement || !statement.targetId) return null;
  const mentioned = byId(state, statement.targetId);
  if (kind === 'accuse' && ['accuse', 'uncertain'].includes(statement.type) && mentioned) {
    return {
      source: '本轮现场发言',
      observation: `刚才${target.name}把注意力引向${mentioned.name}，却没有交代自己在断电前后的完整路线`,
      inference: '质疑别人不等于撒谎，但如果自己的行动空白仍在，新的指控就不能替代解释',
      request: `${target.name}先补自己的时间线，再说为什么${mentioned.name}更值得怀疑`,
    };
  }
  if (kind === 'defend' && statement.evidence && statement.evidence.confidence === 'indirect') {
    return {
      source: '本轮现场发言',
      observation: `${target.name}刚才先说了观察，再明确承认那只是间接线索，没有把猜测说成事实`,
      inference: '这种说法仍可能有误，但至少保留了可被复核和推翻的部分',
      request: `先核对${target.name}提到的现场痕迹，不该只因为语气犹豫就把人隔离`,
    };
  }
  return null;
}

function sceneEvidence(state, speaker, target, kind, rng) {
  const profile = SCENE_LENSES[speaker.voice] || SCENE_LENSES.measured;
  const dawnPrefix = state.dawn && state.dawn.missingIds.length
    ? `今早${state.dawn.missingIds.map((id) => byId(state, id).name).join('、')}失踪后，`
    : '';
  if (kind === 'defend') {
    return {
      source: `${speaker.occupation}的现场观察`,
      observation: `${dawnPrefix}${fillLine(profile.support, target)}`,
      inference: fillLine(profile.defend, target),
      request: '',
    };
  }
  return {
    source: `${speaker.occupation}的现场观察`,
    observation: `${dawnPrefix}${fillLine(rng.pick(profile.observe), target)}`,
    inference: fillLine(profile.infer, target),
    request: fillLine(profile.ask, target),
  };
}

function buildEvidence(state, speaker, target, kind, currentStatements, rng) {
  const voteEvidence = evidenceFromPreviousVote(state, target, kind);
  if (voteEvidence) return voteEvidence;
  const currentEvidence = evidenceFromCurrentTestimony(state, target, kind, currentStatements);
  if (currentEvidence && rng.chance(0.42)) return currentEvidence;
  return sceneEvidence(state, speaker, target, kind, rng);
}

function evidenceText(speaker, kind, evidence, mind, rng) {
  const clauses = [evidence.observation, evidence.inference];
  if (kind !== 'defend' && evidence.request) clauses.push(evidence.request);
  const base = `“${clauses.join('。')}。”`;
  const beat = stressBeat(speaker, mind, rng);
  return base.length + beat.length <= 140 ? base + beat : base;
}

function inspectionText(speaker, target, isMimic, mind, rng) {
  if (isMimic) {
    return `“先听我说完。断电前我核验了${target.name}，检测屏里出现了第二道人形。” ${speaker.name}咽了口唾沫，“${target.name}不是人。”${stressBeat(speaker, mind, rng)}`;
  }
  return `“我核验过${target.name}。至少在当时，屏幕只显示一个人形。” ${speaker.name}补了一句，“我只能担保这一点。”`;
}

function statementEffect(state, statement) {
  const accusedId = statement.accuseId
    || (['accuse', 'inspection-mimic', 'corroborate', 'tell'].includes(statement.type) ? statement.targetId : null);
  const defendedId = statement.defendId
    || (['defend', 'inspection-human'].includes(statement.type) ? statement.targetId : null);
  alivePlayers(state, (player) => !player.isPlayer && player.id !== statement.speakerId).forEach((listener) => {
    const mind = state.minds[listener.id];
    const speakerCredibility = state.credibility[statement.speakerId] || 0.5;
    const listenerTrust = mind.trust[statement.speakerId] || 0.45;
    const openness = 0.45 + listener.personality.conformity * 0.35;
    const strength = statement.strength * speakerCredibility * listenerTrust * openness;
    if (accusedId && accusedId !== listener.id) {
      mind.suspicion[accusedId] = clamp((mind.suspicion[accusedId] || 0.25) + strength, 0.01, 0.99);
    }
    if (defendedId && defendedId !== listener.id) {
      mind.suspicion[defendedId] = clamp((mind.suspicion[defendedId] || 0.25) - strength * 0.82, 0.01, 0.99);
    }
  });
  if (accusedId && state.minds[accusedId] && accusedId !== statement.speakerId) {
    const accusedMind = state.minds[accusedId];
    accusedMind.emotion.defensiveness = clamp(accusedMind.emotion.defensiveness + statement.strength * 1.5, 0, 1);
    accusedMind.emotion.anger = clamp(accusedMind.emotion.anger + statement.strength * 0.9, 0, 1);
    accusedMind.grudges[statement.speakerId] = clamp((accusedMind.grudges[statement.speakerId] || 0) + statement.strength, 0, 1);
    accusedMind.trust[statement.speakerId] = clamp((accusedMind.trust[statement.speakerId] || 0.45) - statement.strength * 0.55, 0.05, 0.95);
  }
  if (defendedId && state.minds[defendedId] && defendedId !== statement.speakerId) {
    const defendedMind = state.minds[defendedId];
    defendedMind.trust[statement.speakerId] = clamp((defendedMind.trust[statement.speakerId] || 0.45) + statement.strength * 0.5, 0.05, 0.95);
  }
}

export function applyPublicStatementEffects(state, statements) {
  (statements || []).forEach((statement) => statementEffect(state, statement));
}

function makeStatement(state, speaker, rng, currentStatements = [], forcedTarget = null, forceAccuse = false) {
  const mind = state.minds[speaker.id];
  const candidates = alivePlayers(state, (player) => player.id !== speaker.id);
  const verifiedMimic = candidates.find((candidate) => mind.verified[candidate.id] === true);
  const verifiedHuman = candidates.find((candidate) => mind.verified[candidate.id] === false);

  if (!forceAccuse && speaker.role === ROLE.INSPECTOR && verifiedMimic && (speaker.personality.nerve > 0.45 || mind.stress > 45)) {
    return {
      speakerId: speaker.id,
      targetId: verifiedMimic.id,
      type: 'inspection-mimic',
      strength: 0.24,
      text: inspectionText(speaker, verifiedMimic, true, mind, rng),
      tone: '核验公开',
      reasoning: '证据链：主动核验 → 检测屏出现第二道人形 → 公开结果；结论仅覆盖被核验目标。',
      evidence: {
        source: '辨识者私人核验',
        observation: `检测屏在${verifiedMimic.name}身上显示第二道人形`,
        inference: '核验结果指向伪人反应',
        request: '公开核验结果',
        confidence: 'verified',
      },
    };
  }

  const target = forcedTarget || chooseByScore(candidates.filter((candidate) => {
    if (speaker.faction !== FACTION.MIMIC) return true;
    return candidate.faction !== FACTION.MIMIC || rng.chance(0.12);
  }), (candidate) => {
    if (speaker.faction === FACTION.MIMIC) {
      return averageNpcSuspicion(state, candidate.id) * 0.78 + (state.credibility[candidate.id] || 0.5) * 0.18;
    }
    return (mind.suspicion[candidate.id] || 0.25) + (mind.grudges[candidate.id] || 0) * 0.16;
  }, rng) || candidates[0];

  const confidence = mind.suspicion[target.id] || 0.25;
  if (!forceAccuse && verifiedHuman && confidence < 0.56 && rng.chance(0.34 + speaker.personality.empathy * 0.3)) {
    return {
      speakerId: speaker.id,
      targetId: verifiedHuman.id,
      type: 'inspection-human',
      strength: 0.16,
      text: inspectionText(speaker, verifiedHuman, false, mind, rng),
      tone: '核验担保',
      reasoning: '证据链：主动核验 → 检测屏只显示一个人形 → 有限担保；不延伸到核验后的行为。',
      evidence: {
        source: '辨识者私人核验',
        observation: `检测屏在${verifiedHuman.name}身上只显示一个人形`,
        inference: '核验时未出现伪人反应',
        request: '给出有限担保',
        confidence: 'verified',
      },
    };
  }

  const trusted = chooseByScore(candidates, (candidate) => mind.trust[candidate.id] || 0.3, rng);
  if (!forceAccuse && trusted && confidence < 0.48 && rng.chance(speaker.personality.empathy * 0.38)) {
    const evidence = buildEvidence(state, speaker, trusted, 'defend', currentStatements, rng);
    return {
      speakerId: speaker.id,
      targetId: trusted.id,
      type: 'defend',
      strength: 0.08,
      text: evidenceText(speaker, 'defend', evidence, mind, rng),
      tone: '谨慎担保',
      reasoning: `证词来源：${evidence.source}。观察可以复核，但担保只覆盖这段时间，不代表永久清白。`,
      evidence: { ...evidence, confidence: 'limited' },
    };
  }

  const evidence = buildEvidence(state, speaker, target, 'accuse', currentStatements, rng);
  return {
    speakerId: speaker.id,
    targetId: target.id,
    type: 'accuse',
    strength: confidence > 0.6 ? 0.13 : 0.075,
    text: evidenceText(speaker, 'accuse', evidence, mind, rng),
    tone: confidence > 0.62 ? '明确质疑' : '保留怀疑',
    reasoning: `证词来源：${evidence.source}。先记录现场变化，再提出可能解释，并要求${target.name}补足时间线。`,
    evidence: { ...evidence, confidence: 'indirect' },
  };
}

function makeRebuttal(state, accused, accusation, rng) {
  const mind = state.minds[accused.id];
  const accuser = byId(state, accusation.speakerId);
  const observation = compactClause(accusation.evidence && accusation.evidence.observation
    ? accusation.evidence.observation
    : `${accuser.name}刚才把一段无法核实的空白算到了${accused.name}头上`, 34);
  const hot = mind.emotion.anger > 0.36 || mind.stress > 58;
  const counter = compactClause(accused.faction === FACTION.MIMIC && accused.personality.deception > 0.58
    ? `真正没解释的是${accuser.name}：为什么只盯着我的一句话，却跳过自己那段没人看见的移动`
    : `${accuser.name}把“可能经过”说成了“只有我能经过”，这两件事不是一回事`, 34);
  const anchor = compactClause(String(accused.sceneMemory || accused.memoryAnchor)
    .replace(/^(他|她)/, '我')
    .replace(/[。！？]+$/, ''), 32);
  const opening = hot
    ? `“别替我把结论说完，${accuser.name}。”`
    : `“${accuser.name}，我听见你的怀疑了，但那条推断少了一步。”`;
  return {
    speakerId: accused.id,
    targetId: accuser.id,
    type: 'rebuttal',
    replyToId: accusation.id,
    accuseId: accuser.id,
    defendId: accused.id,
    strength: 0.095 + mind.emotion.defensiveness * 0.04,
    tone: hot ? '带怒反驳' : '逐条回应',
    emotion: hot ? 'anger' : 'defensive',
    text: `${opening} 你看到的是：${observation}。我能补的是：${anchor}。${counter}。把这一步补上，再说我撒谎。”`,
    reasoning: `直接回应${accuser.name}的指控：承认其观察，否定从观察到身份结论的跳跃，并给出可交叉验证的个人记忆。`,
    evidence: {
      source: '被指控者的现场复述',
      observation: anchor,
      inference: '原指控从位置或物件直接跳到了身份，中间仍缺少排他证据',
      request: `要求${accuser.name}解释推断缺口`,
      confidence: 'contested',
    },
  };
}

function makeWitnessResponse(state, witness, accusation, rebuttal, rng) {
  const mind = state.minds[witness.id];
  const accused = byId(state, accusation.targetId);
  const accuser = byId(state, accusation.speakerId);
  const accusedSuspicion = mind.suspicion[accused.id] || 0.25;
  const accuserTrust = mind.trust[accuser.id] || 0.45;
  const supportsAccusation = accusedSuspicion + accuserTrust * 0.35 + rng.between(-0.12, 0.12) > 0.48;
  if (supportsAccusation) {
    const witnessEvidence = sceneEvidence(state, witness, accused, 'accuse', rng);
    return {
      speakerId: witness.id,
      targetId: accused.id,
      type: 'corroborate',
      replyToId: rebuttal.id,
      accuseId: accused.id,
      strength: 0.075,
      tone: '补证施压',
      emotion: mind.stress > 55 ? 'fear' : 'focused',
      text: `“${accused.name}，这不是一句‘推断跳步’就能过去。” ${witness.name}看了眼${accuser.name}，“${witnessEvidence.observation}。你刚才解释了自己记得什么，却还没解释这个变化。”`,
      reasoning: `二阶判断：${witness.name}认可${accuser.name}提出的问题，但只补充自己能观察到的部分，不替指控者扩大结论。`,
      evidence: witnessEvidence,
    };
  }
  return {
    speakerId: witness.id,
    targetId: accuser.id,
    type: 'challenge',
    replyToId: accusation.id,
    accuseId: accuser.id,
    defendId: accused.id,
    strength: 0.07,
    tone: '拆解指控',
    emotion: mind.stress > 62 ? 'uneasy' : 'controlled',
    text: `“等一下，${accused.name}至少正面回答了。” ${witness.name}转向${accuser.name}，“你说的是${accusation.evidence ? accusation.evidence.observation : '一段现场变化'}，可这最多证明有人动过。你怎么排除别人借那段混乱栽给${accused.name}？”`,
    reasoning: `二阶判断：${witness.name}认为${accuser.name}的结论强于证据，因此暂时替${accused.name}挡下一票，同时要求指控者补足排他性。`,
    evidence: {
      source: '对公开证词的逻辑复核',
      observation: accusation.evidence ? accusation.evidence.observation : '指控只覆盖一段现场变化',
      inference: '观察尚不能排除误认、栽赃或其他行动路径',
      request: `要求${accuser.name}补足排他证据`,
      confidence: 'contested',
    },
  };
}

export function generateOpeningStatements(state, rng, applyEffects = true) {
  const speakers = alivePlayers(state, (player) => !player.isPlayer)
    .sort((left, right) => {
      const leftScore = left.personality.initiative + state.minds[left.id].stress / 180 + rng.between(-0.12, 0.12);
      const rightScore = right.personality.initiative + state.minds[right.id].stress / 180 + rng.between(-0.12, 0.12);
      return rightScore - leftScore;
    });
  const statements = [];
  const previousSegment = state.discussion && state.discussion.transcript && state.discussion.transcript.length
    ? state.discussion.transcript[state.discussion.transcript.length - 1]
    : null;
  const priorStatements = previousSegment
    ? previousSegment.opening.concat(previousSegment.reactions || [])
    : [];
  const usedAsLead = new Set();
  const usedWitnesses = new Set();
  for (let arc = 0; arc < 2 && speakers.length >= 3; arc += 1) {
    const lead = speakers.find((speaker) => !usedAsLead.has(speaker.id));
    if (!lead) break;
    usedAsLead.add(lead.id);
    const leadMind = state.minds[lead.id];
    const forcedTarget = chooseByScore(
      alivePlayers(state, (player) => !player.isPlayer && player.id !== lead.id),
      (candidate) => leadMind.suspicion[candidate.id] || 0.25,
      rng,
    );
    const accusation = makeStatement(state, lead, rng, priorStatements.concat(statements), forcedTarget, true);
    accusation.id = `r${state.round}-a${arc}-claim`;
    accusation.accuseId = ['defend', 'inspection-human'].includes(accusation.type) ? null : accusation.targetId;
    accusation.defendId = ['defend', 'inspection-human'].includes(accusation.type) ? accusation.targetId : null;
    statements.push(accusation);

    const accused = byId(state, accusation.targetId);
    if (accused && !accused.isPlayer && accused.alive) {
      usedAsLead.add(accused.id);
      const rebuttal = makeRebuttal(state, accused, accusation, rng);
      rebuttal.id = `r${state.round}-a${arc}-reply`;
      statements.push(rebuttal);
      const witness = speakers.find((speaker) => speaker.id !== lead.id && speaker.id !== accused.id && !usedWitnesses.has(speaker.id))
        || speakers.find((speaker) => speaker.id !== lead.id && speaker.id !== accused.id);
      if (witness) {
        usedWitnesses.add(witness.id);
        const response = makeWitnessResponse(state, witness, accusation, rebuttal, rng);
        response.id = `r${state.round}-a${arc}-witness`;
        statements.push(response);
      }
    }
  }
  while (statements.length < Math.min(6, speakers.length + 2)) {
    const speaker = speakers[statements.length % speakers.length];
    const statement = makeStatement(state, speaker, rng, priorStatements.concat(statements));
    statement.id = `r${state.round}-tail-${statements.length}`;
    statements.push(statement);
  }
  if (applyEffects) applyPublicStatementEffects(state, statements);
  return { statements, remainingSpeakerIds: speakers.map((speaker) => speaker.id) };
}

function playerLine(type, target) {
  if (type === 'suspect') return `“我怀疑${target.name}。先别谈感觉，把断电前后的行动重新说一遍。”`;
  if (type === 'defend') return `“现在的线索不足以隔离${target.name}。我愿意为他争取一次解释机会。”`;
  if (type === 'press') return `“${target.name}，请按时间顺序复述。不要跳过任何一分钟。”`;
  return '“我暂时不表态，先听完所有人。”';
}

export function applyPlayerIntervention(state, type, targetId, rng) {
  const target = byId(state, targetId);
  const reactionStatements = [];
  const playerStatementId = `r${state.round}-player-${state.discussion.interventionsUsed || 0}`;
  if (!target || !target.alive) return { playerText: '你没有发言。', reactions: [] };

  alivePlayers(state, (player) => !player.isPlayer).forEach((listener) => {
    const mind = state.minds[listener.id];
    const playerTrust = mind.trust.player || 0.5;
    const credibilityBonus = Math.max(0, (state.credibility.player || 0.55) - 0.55) * 0.35;
    if (type === 'suspect') {
      mind.suspicion[targetId] = clamp((mind.suspicion[targetId] || 0.25) + 0.07 + credibilityBonus + playerTrust * 0.09, 0.01, 0.99);
      mind.trust.player = clamp(playerTrust + (mind.suspicion[targetId] > 0.5 ? 0.025 : -0.018), 0.05, 0.95);
    } else if (type === 'defend') {
      mind.suspicion[targetId] = clamp((mind.suspicion[targetId] || 0.25) - 0.07 - credibilityBonus - playerTrust * 0.055, 0.01, 0.99);
      mind.trust.player = clamp(playerTrust + (mind.suspicion[targetId] < 0.42 ? 0.03 : -0.02), 0.05, 0.95);
    }
  });

  if (type === 'press' && !target.isPlayer) {
    const mind = state.minds[target.id];
    mind.stress = clamp(mind.stress + 24, 0, 100);
    const slipChance = clamp(0.36 + mind.stress / 220 - target.personality.deception * 0.32, 0.12, 0.72);
    const slips = target.faction === FACTION.MIMIC && rng.chance(slipChance);
    if (slips) {
      reactionStatements.push({
        speakerId: target.id,
        targetId,
        type: 'tell',
        tone: '复述失真',
        strength: 0.18,
        text: `“我进门时是……${state.players.length - 1}个人。” ${target.name}舔了下发干的嘴唇，“不对，算上门边那个，是${state.players.length}个。” 话音落下，他自己也愣了半秒。`,
        reasoning: `连续追问把压力推到 ${Math.round(mind.stress)}；伪人调用近期记忆时出现人数矛盾。`,
      });
      alivePlayers(state, (player) => !player.isPlayer && player.id !== target.id).forEach((listener) => {
        const listenerMind = state.minds[listener.id];
        listenerMind.suspicion[target.id] = clamp((listenerMind.suspicion[target.id] || 0.25) + 0.16, 0.01, 0.99);
      });
      state.credibility[target.id] = clamp((state.credibility[target.id] || 0.5) - 0.12, 0.05, 0.95);
    } else if (target.faction === FACTION.HUMAN) {
      reactionStatements.push({
        speakerId: target.id,
        targetId: 'player',
        type: 'detail',
        tone: '细节自证',
        strength: 0.12,
        text: `“行，我再说最后一次。” ${target.name}吸了口气，“${target.sceneMemory}” 他顿了顿，又低声补上：“${target.memoryAnchor} 我现在只想带着它出去。”`,
        reasoning: `压力达到 ${Math.round(mind.stress)}，但复述补充了可交叉验证的生活细节。`,
      });
      alivePlayers(state, (player) => !player.isPlayer && player.id !== target.id).forEach((listener) => {
        const listenerMind = state.minds[listener.id];
        listenerMind.suspicion[target.id] = clamp((listenerMind.suspicion[target.id] || 0.25) - 0.09, 0.01, 0.99);
      });
      mind.trust.player = clamp((mind.trust.player || 0.5) - 0.08, 0.05, 0.95);
    } else {
      reactionStatements.push({
        speakerId: target.id,
        targetId: 'player',
        type: 'deflect',
        tone: '冷静反问',
        strength: 0.06,
        text: `“${target.speech.tic}，我已经答了。” ${target.name}盯着你，没有马上移开视线，“你一直让我重复，是想查我，还是想让大家没空问你？”`,
        reasoning: `压力达到 ${Math.round(mind.stress)}，但欺骗能力较强，没有直接口误，转而质疑提问动机。`,
      });
    }
  }

  if (reactionStatements.every((item) => item.speakerId !== target.id) && !target.isPlayer) {
    const latestAccusation = {
      id: playerStatementId,
      speakerId: 'player',
      targetId: target.id,
      evidence: { observation: `你要求${target.name}重新解释断电前后的行动` },
    };
    const reply = makeRebuttal(state, target, latestAccusation, rng);
    reply.id = `${latestAccusation.id}-reply`;
    reactionStatements.unshift(reply);
    statementEffect(state, reply);
  }
  const witnesses = alivePlayers(state, (player) => !player.isPlayer && player.id !== target.id)
    .sort((left, right) => right.personality.initiative - left.personality.initiative)
    .slice(0, 2);
  witnesses.forEach((speaker, index) => {
    if (reactionStatements.some((item) => item.speakerId === speaker.id)) return;
    const publicStatements = state.discussion.opening.concat(reactionStatements);
    const statement = makeStatement(state, speaker, rng, publicStatements, target);
    statement.id = `r${state.round}-player-witness-${index}`;
    statement.replyToId = reactionStatements[0] ? reactionStatements[0].id : null;
    statement.tone = statement.type === 'defend' ? '替人拆解' : '加入对质';
    reactionStatements.push(statement);
    statementEffect(state, statement);
  });
  reactionStatements.forEach((statement, index) => {
    if (!statement.id) statement.id = `${playerStatementId}-reaction-${index}`;
    if (!statement.replyToId) statement.replyToId = index === 0 ? playerStatementId : reactionStatements[0].id;
  });

  return { playerText: playerLine(type, target), reactions: reactionStatements };
}

export function applyPlayerQuestionPressure(state, targetId) {
  const target = byId(state, targetId);
  if (!target || target.isPlayer || !target.alive) return;
  const targetMind = state.minds[target.id];
  targetMind.stress = clamp(targetMind.stress + 24, 0, 100);
  alivePlayers(state, (player) => !player.isPlayer).forEach((listener) => {
    const mind = state.minds[listener.id];
    const current = mind.trust.player || 0.5;
    mind.trust.player = clamp(current + (listener.id === targetId ? -0.025 : 0.008), 0.05, 0.95);
  });
}

export function chooseVote(state, voterId, rng) {
  const voter = byId(state, voterId);
  const mind = state.minds[voterId];
  const candidates = alivePlayers(state, (player) => player.id !== voterId);
  if (!voter || !mind || !candidates.length) return null;

  if (voter.faction === FACTION.MIMIC) {
    const humans = candidates.filter((candidate) => candidate.faction === FACTION.HUMAN);
    return chooseByScore(humans, (candidate) => {
      return averageNpcSuspicion(state, candidate.id) * 0.68 + (state.credibility[candidate.id] || 0.5) * 0.18;
    }, rng);
  }

  const verifiedMimic = candidates.find((candidate) => mind.verified[candidate.id] === true);
  if (verifiedMimic) return verifiedMimic;
  return chooseByScore(candidates, (candidate) => {
    const suspicion = mind.suspicion[candidate.id] || 0.25;
    const socialProof = averageNpcSuspicion(state, candidate.id);
    const grudge = mind.grudges[candidate.id] || 0;
    return suspicion * (0.74 - voter.personality.conformity * 0.18)
      + socialProof * voter.personality.conformity * 0.42
      + grudge * 0.08;
  }, rng);
}

export function applyIsolationKnowledge(state, isolatedPlayer, votes) {
  const wasMimic = isolatedPlayer.faction === FACTION.MIMIC;
  Object.keys(state.minds).forEach((npcId) => {
    const mind = state.minds[npcId];
    const votedCorrectly = votes[npcId] === isolatedPlayer.id;
    if (wasMimic && votedCorrectly) {
      mind.credibility = clamp(mind.credibility + 0.07, 0.05, 0.95);
      state.credibility[npcId] = clamp((state.credibility[npcId] || 0.5) + 0.09, 0.05, 0.95);
    }
    if (!wasMimic && votedCorrectly) {
      mind.stress = clamp(mind.stress + 12, 0, 100);
      state.credibility[npcId] = clamp((state.credibility[npcId] || 0.5) - 0.08, 0.05, 0.95);
    }
  });
}

export function describeNpcReasoning(state, npcId) {
  const npc = byId(state, npcId);
  const mind = state.minds[npcId];
  if (!npc || !mind) return '';
  const suspects = Object.keys(mind.suspicion)
    .map((id) => ({ player: byId(state, id), value: mind.suspicion[id] }))
    .filter((item) => item.player)
    .sort((left, right) => right.value - left.value);
  if (!suspects.length) return `${npc.name}没有形成明确判断。`;
  return `${npc.name}最终最怀疑${suspects[0].player.name}（${Math.round(suspects[0].value * 100)}%），对你的信任为${Math.round((mind.trust.player || 0.5) * 100)}%。`;
}

export function roleFaction(role) {
  return getFaction(role);
}
