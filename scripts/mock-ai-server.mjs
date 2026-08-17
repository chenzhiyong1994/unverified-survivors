import http from 'node:http';

const port = Number(process.env.PORT || 8787);

function json(response, status, data) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(data));
}

function candidates(body) {
  if (Array.isArray(body.availableTargets) && body.availableTargets.length) return body.availableTargets;
  const context = body.context || {};
  const npcId = context.npc && context.npc.id;
  return (((context.publicState || {}).participants) || [])
    .filter((item) => item.alive && item.id !== npcId)
    .map((item) => ({ id: item.id, name: item.name }));
}

function topSuspect(body) {
  const options = candidates(body);
  const suspicion = (((body.context || {}).privateKnowledge || {}).suspicion) || {};
  return options.sort((left, right) => (suspicion[right.id] || 0) - (suspicion[left.id] || 0))[0] || null;
}

function simulate(body) {
  const context = body.context || {};
  const npc = context.npc || {};
  const target = topSuspect(body);
  const targetId = target && target.id;
  const targetName = target && target.name;

  if (body.task === 'npc_night') {
    const role = npc.role;
    if (role === '救护员') {
      return body.attackedId
        ? { kind: 'rescue', targetId: body.attackedId, reasoning: '生命监测出现明确危险，先保住现场信息源。' }
        : { kind: 'wait', targetId: null, reasoning: '没有明确求救信号，保留一次性药品。' };
    }
    const kind = role === '伪人' ? 'hunt' : role === '辨识者' ? 'inspect' : 'protect';
    return { kind, targetId, reasoning: `协议模拟器依据当前私人怀疑选择了${targetName || '可用目标'}。` };
  }

  if (body.task === 'npc_answer') {
    const addressed = body.addressedNpcId === npc.id;
    const text = body.groundingClaim
      ? `“${npc.speech && npc.speech.tic ? npc.speech.tic : '我说清楚'}，${body.groundingClaim.fact}”`
      : addressed
      ? `“${npc.speech && npc.speech.tic ? npc.speech.tic : '我说清楚'}，你问的这件事我记得。” ${npc.name}抬眼看你，“${npc.sceneMemory || '我只说亲眼看到的。'}”`
      : `“先让${targetName || '他'}把话说完。” ${npc.name}压低声音，“我会对照自己记得的细节，不会因为谁声音大就信谁。”`;
    return { targetId: body.addressedNpcId || targetId, type: addressed ? 'answer' : 'uncertain', tone: addressed ? '正面回应' : '旁听补充', text, reasoning: `当前压力 ${npc.stress || 0}，回答围绕${(npc.speech && npc.speech.focus) || '现场细节'}。` };
  }

  if (body.task === 'npc_vote') {
    return { targetId, reasoning: `私人怀疑中${targetName || '该目标'}最高，且公开信息尚未推翻这一判断。` };
  }

  return {
    targetId,
    type: 'accuse',
    tone: npc.stress > 60 ? '绷不住了' : '保留怀疑',
    text: `“${npc.speech && npc.speech.tic ? npc.speech.tic : '先等等'}，${targetName || '这个人'}刚才那段我没听明白。” ${npc.name}停了停，“把位置和时间重新说一次，别跳。”`,
    reasoning: `关注${(npc.speech && npc.speech.focus) || '前后矛盾'}；当前最高私人怀疑指向${targetName || '可用目标'}。`,
  };
}

const server = http.createServer((request, response) => {
  if (request.method !== 'POST' || request.url !== '/v1/game/respond') {
    json(response, 404, { error: 'not_found' });
    return;
  }

  let raw = '';
  request.setEncoding('utf8');
  request.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 1024 * 1024) request.destroy();
  });
  request.on('end', () => {
    try {
      const body = JSON.parse(raw || '{}');
      json(response, 200, simulate(body));
    } catch (error) {
      json(response, 400, { error: 'invalid_request', message: error.message });
    }
  });
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`AI protocol simulator: http://127.0.0.1:${port}/v1/game/respond\n`);
  process.stdout.write('This validates the client contract only; it is not a language model.\n');
});
