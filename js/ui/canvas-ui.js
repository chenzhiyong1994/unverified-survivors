import { PHASE_LABELS, ROLE, STORY, getRoleMeta } from '../game/content.js';

const COLORS = {
  ink: '#061215',
  panel: 'rgba(8, 27, 30, 0.92)',
  panelSoft: 'rgba(12, 38, 40, 0.78)',
  paper: '#e8e0cf',
  muted: '#91a29d',
  line: 'rgba(180, 205, 194, 0.18)',
  amber: '#e0a955',
  amberPale: '#f0d29a',
  red: '#d15f55',
  teal: '#6eb1aa',
  darkTeal: '#17383a',
};

const DOSSIER_MARKS = {
  unknown: { label: '未判', color: COLORS.muted },
  trusted: { label: '可信', color: COLORS.teal },
  suspect: { label: '存疑', color: COLORS.amber },
  critical: { label: '高危', color: COLORS.red },
};

const INQUIRY_TOPICS = [
  { id: 'identity', name: '自报职能' },
  { id: 'action', name: '核对昨夜' },
  { id: 'nomination', name: '要求点名' },
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundedPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawCover(ctx, image, width, height) {
  if (!image) return false;
  const scale = Math.max(width / image.width, height / image.height);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  const sourceX = (image.width - sourceWidth) / 2;
  const sourceY = (image.height - sourceHeight) / 2;
  ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
  return true;
}

function textLines(ctx, text, maxWidth) {
  const result = [];
  const paragraphs = String(text || '').split('\n');
  paragraphs.forEach((paragraph) => {
    let line = '';
    Array.from(paragraph).forEach((character) => {
      const trial = line + character;
      if (line && ctx.measureText(trial).width > maxWidth) {
        result.push(line);
        line = character;
      } else {
        line = trial;
      }
    });
    if (line || !paragraph) result.push(line);
  });
  return result;
}

export default class CanvasUI {
  constructor(width, height, safeArea, assets) {
    this.width = width;
    this.height = height;
    this.safeArea = safeArea;
    this.assets = assets;
    this.scale = clamp(width / 390, 0.82, 1.18);
    this.buttons = [];
    this.lastPhase = null;
    this.dialogueIndex = 0;
    this.selectedTargetId = null;
    this.selectedAction = 'suspect';
    this.soundEnabled = true;
    this.elapsed = 0;
    this.phaseEnteredAt = 0;
    this.dialogueChangedAt = 0;
    this.dialogueKey = '';
    this.touchRipples = [];
  }

  reset() {
    this.lastPhase = null;
    this.dialogueIndex = 0;
    this.selectedTargetId = null;
    this.selectedAction = 'suspect';
    this.phaseEnteredAt = this.elapsed;
    this.dialogueChangedAt = this.elapsed;
    this.dialogueKey = '';
  }

  syncPhase(phase) {
    if (phase === this.lastPhase) return;
    this.lastPhase = phase;
    this.phaseEnteredAt = this.elapsed;
    this.dialogueIndex = 0;
    this.selectedTargetId = null;
    this.selectedAction = phase === 'inquiry' ? 'identity' : 'suspect';
  }

  font(size, weight, family) {
    const selectedFamily = family === 'display'
      ? '"STSong", "Songti SC", serif'
      : '"PingFang SC", "Microsoft YaHei", sans-serif';
    return `${weight || 400} ${Math.round(size * this.scale)}px ${selectedFamily}`;
  }

  panel(ctx, x, y, width, height, options) {
    const settings = options || {};
    ctx.save();
    roundedPath(ctx, x, y, width, height, settings.radius || 14 * this.scale);
    ctx.fillStyle = settings.fill || COLORS.panel;
    ctx.fill();
    ctx.strokeStyle = settings.stroke || COLORS.line;
    ctx.lineWidth = settings.lineWidth || 1;
    ctx.stroke();
    if (settings.glow) {
      ctx.shadowColor = settings.glow;
      ctx.shadowBlur = 22 * this.scale;
      ctx.strokeStyle = settings.glow;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    ctx.restore();
  }

  label(ctx, text, x, y, options) {
    const settings = options || {};
    ctx.save();
    ctx.font = this.font(settings.size || 14, settings.weight || 400, settings.family);
    ctx.fillStyle = settings.color || COLORS.paper;
    ctx.textAlign = settings.align || 'left';
    ctx.textBaseline = settings.baseline || 'alphabetic';
    if (settings.alpha !== undefined) ctx.globalAlpha = settings.alpha;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  paragraph(ctx, text, x, y, maxWidth, options) {
    const settings = options || {};
    ctx.save();
    ctx.font = this.font(settings.size || 15, settings.weight || 400, settings.family);
    ctx.fillStyle = settings.color || COLORS.paper;
    ctx.textAlign = settings.align || 'left';
    ctx.textBaseline = 'top';
    const lines = textLines(ctx, text, maxWidth);
    const lineHeight = (settings.lineHeight || (settings.size || 15) * 1.65) * this.scale;
    lines.slice(0, settings.maxLines || 20).forEach((line, index) => {
      ctx.fillText(line, x, y + index * lineHeight);
    });
    ctx.restore();
    return y + Math.min(lines.length, settings.maxLines || 20) * lineHeight;
  }

  addButton(ctx, label, x, y, width, height, action, options) {
    const settings = options || {};
    const enabled = settings.enabled !== false;
    ctx.save();
    roundedPath(ctx, x, y, width, height, settings.radius || 12 * this.scale);
    ctx.fillStyle = enabled ? (settings.fill || COLORS.amber) : 'rgba(85, 102, 100, 0.45)';
    ctx.fill();
    if (enabled) {
      const sheen = ctx.createLinearGradient(x, y, x, y + height);
      sheen.addColorStop(0, 'rgba(255,255,255,0.13)');
      sheen.addColorStop(0.48, 'rgba(255,255,255,0.015)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = sheen;
      ctx.fill();
    }
    ctx.strokeStyle = enabled ? (settings.stroke || 'rgba(255,255,255,0.18)') : 'rgba(255,255,255,0.08)';
    ctx.stroke();
    ctx.font = this.font(settings.size || 14, 600, settings.family);
    ctx.fillStyle = enabled ? (settings.textColor || COLORS.ink) : COLORS.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + width / 2, y + height / 2 + 1);
    ctx.restore();
    if (enabled) this.buttons.push({ x, y, width, height, action });
  }

  hitTest(x, y) {
    if (this.elapsed - this.phaseEnteredAt < 180) return null;
    for (let index = this.buttons.length - 1; index >= 0; index -= 1) {
      const button = this.buttons[index];
      if (x >= button.x && x <= button.x + button.width && y >= button.y && y <= button.y + button.height) {
        return button.action;
      }
    }
    return null;
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = enabled;
  }

  registerTouch(x, y) {
    this.touchRipples.push({ x, y, startedAt: this.elapsed });
    this.touchRipples = this.touchRipples.slice(-4);
  }

  syncDialogue(phase) {
    const key = `${phase}:${this.dialogueIndex}`;
    if (key === this.dialogueKey) return;
    this.dialogueKey = key;
    this.dialogueChangedAt = this.elapsed;
  }

  render(ctx, state, elapsed) {
    this.elapsed = elapsed;
    this.syncPhase(state.phase);
    this.syncDialogue(state.phase);
    this.buttons = [];
    this.drawBackground(ctx, elapsed);
    if (state.phase !== 'intro') this.drawHud(ctx, state);
    const renderers = {
      intro: this.renderIntro,
      role: this.renderRole,
      night: this.renderNight,
      dawn: this.renderDawn,
      inquiry: this.renderInquiry,
      vote: this.renderVote,
      voteResult: this.renderVoteResult,
      end: this.renderEnd,
    };
    const renderer = renderers[state.phase] || this.renderIntro;
    const phaseProgress = clamp((elapsed - this.phaseEnteredAt) / 430, 0, 1);
    const eased = 1 - Math.pow(1 - phaseProgress, 3);
    ctx.save();
    ctx.globalAlpha = 0.18 + eased * 0.82;
    ctx.translate(0, (1 - eased) * 18 * this.scale);
    renderer.call(this, ctx, state, elapsed);
    ctx.restore();
    this.drawTouchRipples(ctx, elapsed);
    if (state.ai && state.ai.pending) this.drawAiPending(ctx, state);
    this.drawScanlines(ctx, elapsed);
  }

  drawTouchRipples(ctx, elapsed) {
    this.touchRipples = this.touchRipples.filter((ripple) => elapsed - ripple.startedAt < 520);
    this.touchRipples.forEach((ripple) => {
      const progress = clamp((elapsed - ripple.startedAt) / 520, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(240, 210, 154, ${0.38 * (1 - progress)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, (8 + progress * 30) * this.scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  }

  drawAiPending(ctx, state) {
    const width = 220 * this.scale;
    const x = (this.width - width) / 2;
    const y = this.height * 0.46;
    this.panel(ctx, x, y, width, 76 * this.scale, { fill: 'rgba(3, 15, 17, 0.96)', stroke: COLORS.teal, glow: COLORS.teal });
    const dots = '.'.repeat(1 + Math.floor(this.elapsed / 420) % 3);
    this.label(ctx, `正在读取现场反应${dots}`, this.width / 2, y + 31 * this.scale, { size: 13, color: COLORS.paper, align: 'center', weight: 600 });
    this.label(ctx, state.ai.status, this.width / 2, y + 53 * this.scale, { size: 9, color: COLORS.muted, align: 'center' });
  }

  drawBackground(ctx, elapsed) {
    ctx.clearRect(0, 0, this.width, this.height);
    const loaded = drawCover(ctx, this.assets.get('background'), this.width, this.height);
    if (!loaded) {
      const gradient = ctx.createLinearGradient(0, 0, 0, this.height);
      gradient.addColorStop(0, '#0d2c2f');
      gradient.addColorStop(0.48, '#07191c');
      gradient.addColorStop(1, '#030b0d');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.strokeStyle = 'rgba(121, 166, 157, 0.12)';
      for (let x = 18; x < this.width; x += 44) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x - 58, this.height);
        ctx.stroke();
      }
    }
    const shade = ctx.createLinearGradient(0, 0, 0, this.height);
    shade.addColorStop(0, 'rgba(1, 9, 11, 0.25)');
    shade.addColorStop(0.55, 'rgba(1, 9, 11, 0.48)');
    shade.addColorStop(1, 'rgba(1, 7, 9, 0.9)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, this.width, this.height);

    const pulse = 0.05 + Math.sin(elapsed / 900) * 0.018;
    const light = ctx.createRadialGradient(this.width * 0.5, this.height * 0.12, 0, this.width * 0.5, this.height * 0.12, this.width * 0.7);
    light.addColorStop(0, `rgba(226, 169, 85, ${pulse})`);
    light.addColorStop(1, 'rgba(226, 169, 85, 0)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, this.width, this.height * 0.65);
  }

  drawScanlines(ctx, elapsed) {
    ctx.save();
    ctx.globalAlpha = 0.035;
    ctx.fillStyle = '#b7d4cd';
    const offset = Math.floor(elapsed / 80) % 5;
    for (let y = offset; y < this.height; y += 5) ctx.fillRect(0, y, this.width, 1);
    ctx.restore();
  }

  drawHud(ctx, state) {
    const top = Math.max(this.safeArea.top || 0, 12) + 8;
    this.label(ctx, STORY.chapter, 20 * this.scale, top + 12, { size: 11, color: COLORS.muted, weight: 600 });
    this.label(ctx, state.round ? `第 ${state.round} 次断电` : '身份核验中', 20 * this.scale, top + 35, { size: 15, color: COLORS.paper, weight: 600 });
    if (state.round) this.label(ctx, `危机 ${state.danger}/${state.maxDanger} · 出口 ${state.round}/${state.maxRounds}`, 128 * this.scale, top + 35, { size: 7.5, color: state.danger >= state.maxDanger - 1 ? COLORS.red : COLORS.muted, weight: 600 });
    this.label(ctx, PHASE_LABELS[state.phase] || '', this.width - 58 * this.scale, top + 22, { size: 11, color: COLORS.amberPale, align: 'right' });
    if (state.ai && state.ai.enabled) {
      const pulse = 0.65 + Math.sin(this.elapsed / 420) * 0.25;
      const live = state.ai.configured && !state.ai.error;
      const status = live ? 'AI LIVE' : state.ai.configured ? 'AI RETRY' : 'AI WAIT';
      this.label(ctx, status, this.width - 58 * this.scale, top + 40, { size: 7.5, color: live ? COLORS.teal : COLORS.red, align: 'right', weight: 600, alpha: pulse });
    }
    this.addButton(ctx, this.soundEnabled ? '声' : '静', this.width - 48 * this.scale, top, 32 * this.scale, 32 * this.scale, { type: 'toggleSound' }, {
      fill: 'rgba(15, 46, 48, 0.82)',
      textColor: this.soundEnabled ? COLORS.amberPale : COLORS.muted,
      size: 11,
      radius: 16 * this.scale,
    });
    ctx.strokeStyle = COLORS.line;
    ctx.beginPath();
    ctx.moveTo(18 * this.scale, top + 49 * this.scale);
    ctx.lineTo(this.width - 18 * this.scale, top + 49 * this.scale);
    ctx.stroke();
  }

  contentTop() {
    return Math.max(this.safeArea.top || 0, 12) + 78 * this.scale;
  }

  bottomY(height) {
    return Math.min(this.height - 24 * this.scale - height, (this.safeArea.bottom || this.height) - 18 * this.scale - height);
  }

  renderIntro(ctx, state) {
    const margin = 24 * this.scale;
    const titleY = this.height * 0.18;
    this.label(ctx, 'E-17 / INCIDENT ARCHIVE', margin, titleY - 42 * this.scale, { size: 10, color: COLORS.amberPale, weight: 600 });
    this.label(ctx, STORY.title, margin, titleY + 8 * this.scale, { size: 42, color: COLORS.paper, weight: 600, family: 'display' });
    this.label(ctx, 'UNVERIFIED SURVIVORS', margin + 2 * this.scale, titleY + 34 * this.scale, { size: 9, color: COLORS.muted, weight: 600 });

    const panelY = titleY + 75 * this.scale;
    const panelHeight = Math.min(300 * this.scale, this.height * 0.38);
    this.panel(ctx, margin, panelY, this.width - margin * 2, panelHeight, { fill: 'rgba(5, 24, 27, 0.86)', glow: COLORS.amber });
    this.label(ctx, STORY.chapter, margin + 22 * this.scale, panelY + 34 * this.scale, { size: 13, color: COLORS.amberPale, weight: 600 });
    this.label(ctx, STORY.location, margin + 22 * this.scale, panelY + 59 * this.scale, { size: 10, color: COLORS.muted });
    let y = panelY + 87 * this.scale;
    STORY.premise.forEach((paragraph, index) => {
      this.label(ctx, `0${index + 1}`, margin + 22 * this.scale, y + 4 * this.scale, { size: 9, color: COLORS.amber, weight: 600 });
      y = this.paragraph(ctx, paragraph, margin + 54 * this.scale, y, this.width - margin * 2 - 78 * this.scale, { size: 13, lineHeight: 20, color: COLORS.paper, maxLines: 3 });
      y += 10 * this.scale;
    });
    this.label(ctx, STORY.tagline, this.width / 2, panelY + panelHeight + 34 * this.scale, { size: 13, color: COLORS.paper, align: 'center', family: 'display' });
    const aiY = panelY + panelHeight + 54 * this.scale;
    const aiLabel = state.ai && state.ai.enabled ? 'AI 接管 · 开' : state.ai && !state.ai.configured ? 'AI 接管 · 待配置' : 'AI 接管 · 关';
    this.addButton(ctx, aiLabel, this.width / 2 - 68 * this.scale, aiY, 136 * this.scale, 34 * this.scale, { type: 'toggleAI' }, {
      fill: state.ai && state.ai.enabled ? 'rgba(84, 157, 150, 0.92)' : 'rgba(15, 46, 48, 0.9)',
      textColor: state.ai && state.ai.enabled ? COLORS.ink : COLORS.muted,
      size: 10,
      radius: 17 * this.scale,
    });
    this.addButton(ctx, '进入避难层', margin, this.bottomY(54 * this.scale), this.width - margin * 2, 54 * this.scale, { type: 'advance' }, { size: 15 });
  }

  renderRole(ctx, state) {
    const player = state.players[0];
    const meta = getRoleMeta(player.role);
    const top = this.contentTop() + 18 * this.scale;
    const margin = 24 * this.scale;
    this.label(ctx, '本局身份', this.width / 2, top, { size: 11, color: COLORS.muted, align: 'center', weight: 600 });
    this.panel(ctx, margin, top + 24 * this.scale, this.width - margin * 2, 280 * this.scale, {
      fill: 'rgba(7, 27, 29, 0.94)',
      stroke: meta.accent,
      glow: meta.accent,
    });
    this.label(ctx, meta.name, this.width / 2, top + 104 * this.scale, { size: 34, color: meta.accent, align: 'center', weight: 600, family: 'display' });
    this.label(ctx, player.faction === 'mimic' ? '不要让他们知道你不是人' : '在出口开启前完成核验', this.width / 2, top + 140 * this.scale, { size: 11, color: COLORS.muted, align: 'center' });
    this.paragraph(ctx, meta.short, this.width / 2, top + 178 * this.scale, this.width - margin * 2 - 34 * this.scale, {
      size: 14,
      lineHeight: 24,
      align: 'center',
      color: COLORS.paper,
      maxLines: 4,
    });
    if (player.role === ROLE.MIMIC) {
      const teammate = state.players.find((character) => character.faction === 'mimic' && !character.isPlayer);
      this.label(ctx, `同类：${teammate ? teammate.name : '未知'}`, this.width / 2, top + 270 * this.scale, { size: 12, color: COLORS.red, align: 'center', weight: 600 });
    }
    this.paragraph(ctx, STORY.rule, this.width / 2, top + 334 * this.scale, this.width - margin * 2 - 16 * this.scale, { size: 12, lineHeight: 20, color: COLORS.muted, align: 'center', maxLines: 5 });
    this.addButton(ctx, '进入首次断电', margin, this.bottomY(54 * this.scale), this.width - margin * 2, 54 * this.scale, { type: 'advance' });
  }

  drawPortrait(ctx, character, x, y, size, muted) {
    ctx.save();
    roundedPath(ctx, x, y, size, size, 11 * this.scale);
    ctx.clip();
    const sheetKey = character.portraitSheet || 'cast';
    const sheet = this.assets.get(sheetKey);
    if (sheet && character.portrait >= 0) {
      const columns = sheetKey === 'castExtra' ? 2 : 3;
      const rows = 2;
      const cellWidth = sheet.width / columns;
      const cellHeight = sheet.height / rows;
      const cellX = (character.portrait % columns) * cellWidth;
      const cellY = Math.floor(character.portrait / columns) * cellHeight;
      // 图集中的旧肖像是竖幅。用 cover 裁切脸部区域，而不是把整格强行压成正方形。
      const crop = Math.min(cellWidth, cellHeight);
      const sourceX = cellX + (cellWidth - crop) / 2;
      const sourceY = cellY + Math.max(0, cellHeight - crop) * 0.16;
      ctx.drawImage(sheet, sourceX, sourceY, crop, crop, x, y, size, size);
    } else {
      const gradient = ctx.createLinearGradient(x, y, x, y + size);
      gradient.addColorStop(0, character.color || COLORS.darkTeal);
      gradient.addColorStop(1, COLORS.ink);
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = COLORS.paper;
      ctx.font = this.font(size / this.scale * 0.34, 600, 'display');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(character.isPlayer ? '你' : character.name.slice(0, 1), x + size / 2, y + size / 2);
    }
    if (muted) {
      ctx.fillStyle = 'rgba(2, 8, 9, 0.72)';
      ctx.fillRect(x, y, size, size);
    }
    ctx.restore();
    ctx.strokeStyle = muted ? 'rgba(170,180,174,0.16)' : (character.color || COLORS.line);
    roundedPath(ctx, x, y, size, size, 11 * this.scale);
    ctx.stroke();
  }

  drawCharacterGrid(ctx, characters, startY, selectedId, actionType, options) {
    const settings = options || {};
    const margin = 20 * this.scale;
    const gap = 10 * this.scale;
    const columns = 2;
    const cardWidth = (this.width - margin * 2 - gap) / columns;
    const cardHeight = (settings.compact ? 54 : 62) * this.scale;
    characters.forEach((character, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = margin + column * (cardWidth + gap);
      const y = startY + row * (cardHeight + 9 * this.scale);
      const selected = selectedId === character.id;
      this.panel(ctx, x, y, cardWidth, cardHeight, {
        radius: 10 * this.scale,
        fill: selected ? 'rgba(215, 166, 81, 0.2)' : 'rgba(7, 29, 31, 0.88)',
        stroke: selected ? COLORS.amber : COLORS.line,
      });
      const portraitSize = cardHeight - 12 * this.scale;
      this.drawPortrait(ctx, character, x + 6 * this.scale, y + 6 * this.scale, portraitSize, !character.alive);
      this.label(ctx, character.name, x + portraitSize + 16 * this.scale, y + 24 * this.scale, { size: 13, color: character.alive ? COLORS.paper : COLORS.muted, weight: 600 });
      const identity = settings.caseFile && settings.caseFile.records
        .find((record) => record.speakerId === character.id && record.topic === 'identity');
      const revealed = settings.caseFile && settings.caseFile.revealedRoles[character.id];
      const subtitle = character.wounded
        ? '受伤 · 行动仍可疑'
        : revealed
          ? `核验：${getRoleMeta(revealed).name}`
          : identity
            ? `自称：${getRoleMeta(identity.claimedRole).name}`
            : character.isPlayer
              ? '当前视角'
              : character.occupation;
      this.label(ctx, subtitle, x + portraitSize + 16 * this.scale, y + 43 * this.scale, { size: 8.5, color: character.wounded ? COLORS.red : revealed ? getRoleMeta(revealed).accent : COLORS.muted });
      if (settings.caseFile && settings.caseFile.marks[character.id]) {
        const mark = DOSSIER_MARKS[settings.caseFile.marks[character.id]] || DOSSIER_MARKS.unknown;
        this.label(ctx, mark.label, x + cardWidth - 8 * this.scale, y + 18 * this.scale, { size: 7.5, color: mark.color, align: 'right', weight: 600 });
      }
      if (character.alive && actionType) {
        this.buttons.push({ x, y, width: cardWidth, height: cardHeight, action: { type: actionType, targetId: character.id } });
      }
    });
    return startY + Math.ceil(characters.length / columns) * (cardHeight + 9 * this.scale);
  }

  renderNight(ctx, state) {
    const prompt = state.nightPrompt;
    const top = this.contentTop();
    const margin = 20 * this.scale;
    const glow = state.players[0].role === ROLE.MIMIC ? COLORS.red : COLORS.amber;
    this.panel(ctx, margin, top, this.width - margin * 2, 118 * this.scale, { fill: 'rgba(3, 15, 17, 0.94)', stroke: glow, glow });
    this.label(ctx, '● POWER OFF', margin + 18 * this.scale, top + 27 * this.scale, { size: 9, color: glow, weight: 600 });
    this.label(ctx, prompt.title, margin + 18 * this.scale, top + 58 * this.scale, { size: 20, color: COLORS.paper, weight: 600, family: 'display' });
    this.paragraph(ctx, prompt.description, margin + 18 * this.scale, top + 76 * this.scale, this.width - margin * 2 - 36 * this.scale, { size: 11, lineHeight: 17, color: COLORS.muted, maxLines: 2 });

    if (prompt.targets.length) {
      this.drawCharacterGrid(ctx, prompt.targets, top + 135 * this.scale, this.selectedTargetId, 'selectTarget', { compact: true });
    }

    const buttonY = this.bottomY(50 * this.scale);
    if (prompt.kind === 'medic') {
      const gap = 8 * this.scale;
      const width = (this.width - margin * 2 - gap * 2) / 3;
      this.addButton(ctx, '急救', margin, buttonY, width, 50 * this.scale, { type: 'nightAction', kind: 'rescue' }, { enabled: prompt.canRescue, fill: COLORS.teal });
      this.addButton(ctx, '镇静', margin + width + gap, buttonY, width, 50 * this.scale, { type: 'nightAction', kind: 'sedate', targetId: this.selectedTargetId }, { enabled: prompt.canSedate && Boolean(this.selectedTargetId), fill: COLORS.red, textColor: COLORS.paper });
      this.addButton(ctx, '保留', margin + (width + gap) * 2, buttonY, width, 50 * this.scale, { type: 'nightAction', kind: 'wait' }, { fill: COLORS.darkTeal, textColor: COLORS.paper });
    } else if (prompt.kind === 'wait') {
      this.addButton(ctx, '等待照明恢复', margin, buttonY, this.width - margin * 2, 50 * this.scale, { type: 'nightAction', kind: 'wait' });
    } else {
      this.addButton(ctx, '确认行动', margin, buttonY, this.width - margin * 2, 50 * this.scale, { type: 'nightAction', kind: prompt.kind, targetId: this.selectedTargetId }, { enabled: Boolean(this.selectedTargetId), fill: glow, textColor: COLORS.ink });
    }
  }

  renderDawn(ctx, state) {
    const top = this.contentTop() + 24 * this.scale;
    const margin = 24 * this.scale;
    this.label(ctx, 'EMERGENCY LIGHT RESTORED', this.width / 2, top, { size: 9, color: COLORS.amberPale, align: 'center', weight: 600 });
    this.panel(ctx, margin, top + 28 * this.scale, this.width - margin * 2, 178 * this.scale, { fill: 'rgba(9, 31, 33, 0.92)' });
    this.label(ctx, state.dawn.missingIds.length ? '生命信号中断' : state.dawn.woundedIds.length ? '发现一名伤者' : '本轮无人失踪', this.width / 2, top + 78 * this.scale, {
      size: 24,
      color: state.dawn.missingIds.length || state.dawn.woundedIds.length ? COLORS.red : COLORS.teal,
      align: 'center',
      weight: 600,
      family: 'display',
    });
    this.paragraph(ctx, state.dawn.message, this.width / 2, top + 111 * this.scale, this.width - margin * 2 - 42 * this.scale, { size: 13, lineHeight: 21, color: COLORS.paper, align: 'center', maxLines: 3 });

    if (state.dawn.inspection) {
      const target = state.players.find((character) => character.id === state.dawn.inspection.targetId);
      const isMimic = state.dawn.inspection.isMimic;
      this.panel(ctx, margin, top + 226 * this.scale, this.width - margin * 2, 98 * this.scale, {
        fill: isMimic ? 'rgba(83, 27, 27, 0.78)' : 'rgba(19, 60, 57, 0.78)',
        stroke: isMimic ? COLORS.red : COLORS.teal,
      });
      this.label(ctx, '仅你可见 · 核验结果', margin + 18 * this.scale, top + 253 * this.scale, { size: 9, color: COLORS.muted });
      this.label(ctx, `${target.name} / ${isMimic ? '伪人反应' : '人类反应'}`, margin + 18 * this.scale, top + 289 * this.scale, { size: 17, color: isMimic ? COLORS.red : COLORS.teal, weight: 600 });
    }
    if (state.dawn.signalReading) {
      const neighbors = state.dawn.signalReading.neighborIds
        .map((id) => state.players.find((character) => character.id === id))
        .filter(Boolean);
      this.panel(ctx, margin, top + 226 * this.scale, this.width - margin * 2, 98 * this.scale, {
        fill: 'rgba(28, 39, 70, 0.82)',
        stroke: getRoleMeta(ROLE.LISTENER).accent,
      });
      this.label(ctx, '仅你可见 · 监听读数', margin + 18 * this.scale, top + 253 * this.scale, { size: 9, color: COLORS.muted });
      this.label(ctx, `${neighbors.map((character) => character.name).join(' / ')} · 拟态信号 ${state.dawn.signalReading.count}`, margin + 18 * this.scale, top + 289 * this.scale, { size: 15, color: getRoleMeta(ROLE.LISTENER).accent, weight: 600 });
    }

    const living = state.players.filter((character) => character.alive);
    this.label(ctx, `剩余生命信号：${living.length}  ·  设施危机：${state.danger}/${state.maxDanger}`, margin, top + 360 * this.scale, { size: 11, color: COLORS.muted });
    this.addButton(ctx, state.winner ? '查看出口判定' : '打开调查板', margin, this.bottomY(54 * this.scale), this.width - margin * 2, 54 * this.scale, { type: 'advance' });
  }

  renderInquiry(ctx, state) {
    const top = this.contentTop();
    const margin = 18 * this.scale;
    const inquiry = state.inquiry;
    const activeTopic = INQUIRY_TOPICS.some((topic) => topic.id === this.selectedAction)
      ? this.selectedAction
      : 'identity';
    const selected = state.players.find((character) => character.id === this.selectedTargetId && !character.isPlayer);
    const selectedRecords = selected
      ? state.caseFile.records.filter((record) => record.speakerId === selected.id)
      : [];
    const latest = selectedRecords[selectedRecords.length - 1];

    this.label(ctx, `调查板 · 剩余问询 ${inquiry.remainingQuestions}/${inquiry.maxQuestions}`, margin, top + 8 * this.scale, { size: 19, color: COLORS.paper, weight: 600, family: 'display' });
    const script = Object.entries(state.caseFile.roleDistribution)
      .map(([role, count]) => `${getRoleMeta(role).name}×${count}`)
      .join(' · ');
    this.label(ctx, `公开职能配额：${script}`, margin, top + 32 * this.scale, { size: 7.5, color: COLORS.muted });
    this.label(ctx, '同名职能只代表至少一人撒谎；干扰可能让真实设备报错。', margin, top + 49 * this.scale, { size: 8.5, color: COLORS.amberPale });

    const characters = state.players.filter((character) => !character.isPlayer);
    const gap = 8 * this.scale;
    const cardWidth = (this.width - margin * 2 - gap) / 2;
    const cardHeight = 57 * this.scale;
    const gridY = top + 63 * this.scale;
    characters.forEach((character, index) => {
      const x = margin + (index % 2) * (cardWidth + gap);
      const y = gridY + Math.floor(index / 2) * (cardHeight + 7 * this.scale);
      const isSelected = character.id === this.selectedTargetId;
      const identity = state.caseFile.records
        .find((record) => record.speakerId === character.id && record.topic === 'identity');
      const revealed = state.caseFile.revealedRoles[character.id];
      const mark = DOSSIER_MARKS[state.caseFile.marks[character.id]] || DOSSIER_MARKS.unknown;
      this.panel(ctx, x, y, cardWidth, cardHeight, {
        radius: 9 * this.scale,
        fill: isSelected ? 'rgba(215, 166, 81, 0.2)' : 'rgba(7, 29, 31, 0.9)',
        stroke: isSelected ? COLORS.amber : revealed ? getRoleMeta(revealed).accent : COLORS.line,
      });
      this.drawPortrait(ctx, character, x + 5 * this.scale, y + 5 * this.scale, 47 * this.scale, !character.alive);
      this.label(ctx, `${index + 1}号 · ${character.name}`, x + 60 * this.scale, y + 21 * this.scale, { size: 11, color: character.alive ? COLORS.paper : COLORS.muted, weight: 600 });
      this.label(ctx, revealed
        ? `核验：${getRoleMeta(revealed).name}`
        : identity
          ? `自称：${getRoleMeta(identity.claimedRole).name}`
          : '职能未揭示', x + 60 * this.scale, y + 42 * this.scale, { size: 8.5, color: revealed ? getRoleMeta(revealed).accent : COLORS.muted });
      this.label(ctx, mark.label, x + cardWidth - 8 * this.scale, y + 17 * this.scale, { size: 7.5, color: mark.color, align: 'right', weight: 600 });
      this.buttons.push({ x, y, width: cardWidth, height: cardHeight, action: { type: 'selectTarget', targetId: character.id } });
    });

    const detailY = gridY + 3 * (cardHeight + 7 * this.scale) + 5 * this.scale;
    this.panel(ctx, margin, detailY, this.width - margin * 2, 112 * this.scale, {
      fill: 'rgba(5, 22, 25, 0.94)',
      stroke: latest && latest.resolution === 'contradiction' ? COLORS.red : selected ? COLORS.teal : COLORS.line,
    });
    if (selected) {
      const mark = DOSSIER_MARKS[state.caseFile.marks[selected.id]] || DOSSIER_MARKS.unknown;
      this.label(ctx, `${selected.name} · ${selectedRecords.length} 条档案`, margin + 14 * this.scale, detailY + 22 * this.scale, { size: 11, color: COLORS.paper, weight: 600 });
      this.addButton(ctx, `标记 ${mark.label}`, this.width - margin - 86 * this.scale, detailY + 8 * this.scale, 74 * this.scale, 28 * this.scale, { type: 'cycleMark', targetId: selected.id }, {
        fill: 'rgba(15, 48, 49, 0.9)',
        textColor: mark.color,
        size: 8.5,
        radius: 14 * this.scale,
      });
      this.paragraph(ctx, latest ? latest.text : '尚无证词。先选择下方问询类型，再提交一次问询。', margin + 14 * this.scale, detailY + 44 * this.scale, this.width - margin * 2 - 28 * this.scale, { size: 10.5, lineHeight: 16, color: latest ? COLORS.paper : COLORS.muted, maxLines: 3 });
      if (latest && latest.aiGenerated) this.label(ctx, `AI 口吻已通过事实锚点 · ${latest.id}`, margin + 14 * this.scale, detailY + 98 * this.scale, { size: 7.5, color: COLORS.teal });
      else if (latest && latest.resolution) this.label(ctx, latest.resolution === 'contradiction' ? '身份核验：证词矛盾' : '身份核验：来源已确认', margin + 14 * this.scale, detailY + 98 * this.scale, { size: 7.5, color: latest.resolution === 'contradiction' ? COLORS.red : COLORS.teal });
    } else {
      this.label(ctx, '选择一名乘客查看档案', this.width / 2, detailY + 56 * this.scale, { size: 12, color: COLORS.muted, align: 'center' });
    }

    const topicY = detailY + 122 * this.scale;
    const topicGap = 6 * this.scale;
    const topicWidth = (this.width - margin * 2 - topicGap * 2) / 3;
    INQUIRY_TOPICS.forEach((topic, index) => {
      const alreadyAsked = selected && inquiry.asked[`${selected.id}:${topic.id}`];
      const active = activeTopic === topic.id;
      this.addButton(ctx, alreadyAsked ? `${topic.name} ✓` : topic.name, margin + index * (topicWidth + topicGap), topicY, topicWidth, 37 * this.scale, { type: 'selectIntervention', intervention: topic.id }, {
        fill: active ? COLORS.amber : 'rgba(15, 48, 49, 0.88)',
        textColor: active ? COLORS.ink : alreadyAsked ? COLORS.muted : COLORS.paper,
        size: 9.5,
      });
    });

    const actionY = this.bottomY(48 * this.scale);
    const actionGap = 8 * this.scale;
    const actionWidth = (this.width - margin * 2 - actionGap) / 2;
    const asked = selected && inquiry.asked[`${selected.id}:${activeTopic}`];
    const canAsk = Boolean(selected && selected.alive && state.players[0].alive && inquiry.remainingQuestions > 0 && !asked);
    this.addButton(ctx, '结束问询', margin, actionY, actionWidth, 48 * this.scale, { type: 'advance' }, { fill: COLORS.darkTeal, textColor: COLORS.paper, size: 11 });
    this.addButton(ctx, state.players[0].alive ? '记录这条证词' : '已失去问询权', margin + actionWidth + actionGap, actionY, actionWidth, 48 * this.scale, { type: 'askNpc', targetId: selected && selected.id, topic: activeTopic }, { enabled: canAsk, fill: COLORS.teal, textColor: COLORS.ink, size: 11 });
  }

  renderVote(ctx, state) {
    const top = this.contentTop() + 10 * this.scale;
    const margin = 20 * this.scale;
    this.label(ctx, '隔离表决', margin, top + 18 * this.scale, { size: 24, color: COLORS.paper, weight: 600, family: 'display' });
    this.paragraph(ctx, state.players[0].alive ? 'NPC 会给出独立建议，但最终应急隔离授权由你决定。证据不足时可以暂缓一轮。' : '你已失去隔离授权。其余乘客将按多数意见作出决定。', margin, top + 48 * this.scale, this.width - margin * 2, { size: 11, lineHeight: 18, color: COLORS.muted, maxLines: 3 });
    const targets = state.players.filter((character) => character.alive && character.id !== 'player');
    this.drawCharacterGrid(ctx, targets, top + 106 * this.scale, this.selectedTargetId, state.players[0].alive ? 'selectTarget' : null, { compact: false, caseFile: state.caseFile });
    const buttonY = this.bottomY(54 * this.scale);
    if (state.players[0].alive) {
      const gap = 8 * this.scale;
      const width = (this.width - margin * 2 - gap) / 2;
      this.addButton(ctx, '暂缓隔离', margin, buttonY, width, 54 * this.scale, { type: 'skipVote' }, { fill: COLORS.darkTeal, textColor: COLORS.paper });
      this.addButton(ctx, '执行隔离', margin + width + gap, buttonY, width, 54 * this.scale, { type: 'vote', targetId: this.selectedTargetId }, { enabled: Boolean(this.selectedTargetId), fill: COLORS.red, textColor: COLORS.paper });
    } else {
      this.addButton(ctx, '查看多数决定', margin, buttonY, this.width - margin * 2, 54 * this.scale, { type: 'skipVote' }, { fill: COLORS.red, textColor: COLORS.paper });
    }
  }

  renderVoteResult(ctx, state) {
    const top = this.contentTop() + 16 * this.scale;
    const margin = 22 * this.scale;
    const isolated = state.vote.isolatedId ? state.players.find((character) => character.id === state.vote.isolatedId) : null;
    this.panel(ctx, margin, top, this.width - margin * 2, 160 * this.scale, {
      fill: isolated && isolated.faction === 'mimic' ? 'rgba(69, 24, 25, 0.88)' : 'rgba(8, 31, 33, 0.92)',
      stroke: isolated && isolated.faction === 'mimic' ? COLORS.red : COLORS.line,
    });
    this.label(ctx, isolated ? '隔离舱已锁定' : '本轮暂缓隔离', this.width / 2, top + 52 * this.scale, { size: 12, color: COLORS.muted, align: 'center' });
    this.label(ctx, isolated ? isolated.name : '无人隔离', this.width / 2, top + 96 * this.scale, { size: 28, color: isolated && isolated.faction === 'mimic' ? COLORS.red : COLORS.paper, align: 'center', weight: 600, family: 'display' });
    if (isolated) this.label(ctx, `身份：${getRoleMeta(isolated.role).name}`, this.width / 2, top + 128 * this.scale, { size: 12, color: getRoleMeta(isolated.role).accent, align: 'center', weight: 600 });

    this.label(ctx, '投票记录', margin, top + 203 * this.scale, { size: 11, color: COLORS.amberPale, weight: 600 });
    const voteLines = Object.keys(state.vote.votes).map((voterId) => {
      const voter = state.players.find((character) => character.id === voterId);
      const target = state.players.find((character) => character.id === state.vote.votes[voterId]);
      return { voterId, text: `${voter ? voter.name : '未知'}  →  ${target ? target.name : '弃票'}` };
    });
    const hasReasoning = state.vote.reasoning && Object.keys(state.vote.reasoning).length > 0;
    const voteStep = hasReasoning ? 39 : 27;
    voteLines.slice(0, 7).forEach((line, index) => {
      const y = top + (235 + index * voteStep) * this.scale;
      this.label(ctx, line.text, margin, y, { size: 12, color: COLORS.paper });
      const reasoning = state.vote.reasoning && state.vote.reasoning[line.voterId];
      if (reasoning) this.label(ctx, `↳ ${String(reasoning).slice(0, 31)}`, margin + 12 * this.scale, y + 15 * this.scale, { size: 8, color: COLORS.muted });
    });
    this.addButton(ctx, state.winner ? '查看出口判定' : '进入下一次断电', margin, this.bottomY(54 * this.scale), this.width - margin * 2, 54 * this.scale, { type: 'advance' });
  }

  renderEnd(ctx, state) {
    const top = this.contentTop();
    const margin = 20 * this.scale;
    const won = state.ending.playerWon;
    this.label(ctx, won ? 'CASE CLOSED' : 'IDENTITY FAILURE', this.width / 2, top + 2 * this.scale, { size: 9, color: won ? COLORS.teal : COLORS.red, align: 'center', weight: 600 });
    this.label(ctx, state.ending.title, this.width / 2, top + 46 * this.scale, { size: 25, color: won ? COLORS.paper : COLORS.red, align: 'center', weight: 600, family: 'display' });
    this.paragraph(ctx, state.ending.description, this.width / 2, top + 79 * this.scale, this.width - margin * 2 - 18 * this.scale, { size: 12, lineHeight: 20, color: COLORS.muted, align: 'center', maxLines: 4 });

    const rosterY = top + 176 * this.scale;
    this.label(ctx, '最终身份记录', margin, rosterY, { size: 10, color: COLORS.amberPale, weight: 600 });
    const cardWidth = (this.width - margin * 2 - 8 * this.scale) / 2;
    state.players.forEach((character, index) => {
      const x = margin + (index % 2) * (cardWidth + 8 * this.scale);
      const y = rosterY + 16 * this.scale + Math.floor(index / 2) * 54 * this.scale;
      this.panel(ctx, x, y, cardWidth, 45 * this.scale, { radius: 8 * this.scale, fill: 'rgba(8, 30, 32, 0.86)' });
      this.label(ctx, character.name, x + 10 * this.scale, y + 19 * this.scale, { size: 11, color: character.alive ? COLORS.paper : COLORS.muted, weight: 600 });
      this.label(ctx, getRoleMeta(character.role).name, x + cardWidth - 10 * this.scale, y + 19 * this.scale, { size: 9, color: getRoleMeta(character.role).accent, align: 'right' });
      this.label(ctx, character.alive ? (character.wounded ? '带伤生还' : '已生还') : '未生还', x + 10 * this.scale, y + 35 * this.scale, { size: 8, color: character.alive && !character.wounded ? COLORS.teal : COLORS.red });
    });
    this.paragraph(ctx, state.ending.playerLine, this.width / 2, rosterY + 248 * this.scale, this.width - margin * 2, { size: 12, color: COLORS.paper, align: 'center', maxLines: 2 });
    this.addButton(ctx, '以新身份再次进入', margin, this.bottomY(54 * this.scale), this.width - margin * 2, 54 * this.scale, { type: 'restart' });
  }
}
