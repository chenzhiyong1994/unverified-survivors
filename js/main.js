import { canvas, ctx, SAFE_AREA, SCREEN_HEIGHT, SCREEN_WIDTH } from './render.js';
import AudioManager from './audio/audio-manager.js';
import GameEngine from './game/engine.js';
import AssetStore from './ui/assets.js';
import CanvasUI from './ui/canvas-ui.js';
import AIClient from './ai/ai-client.js';

export default class Main {
  constructor() {
    this.ai = new AIClient();
    let aiEnabled = false;
    try {
      aiEnabled = Boolean(wx.getStorageSync('unverified-survivors:ai-enabled'));
    } catch (error) {
      aiEnabled = false;
    }
    const aiConfigured = this.ai.isConfigured();
    this.engine = new GameEngine({ aiEnabled: aiEnabled && aiConfigured, aiConfigured });
    this.assets = new AssetStore();
    this.audio = new AudioManager();
    this.ui = new CanvasUI(SCREEN_WIDTH, SCREEN_HEIGHT, SAFE_AREA, this.assets);
    this.startedAt = Date.now();
    this.frameId = null;
    this.busy = false;
    this.boundTouch = this.onTouch.bind(this);
    this.boundLoop = this.loop.bind(this);
    wx.onTouchStart(this.boundTouch);
    this.frameId = requestAnimationFrame(this.boundLoop);
  }

  onTouch(event) {
    const touch = event.touches && event.touches[0] ? event.touches[0] : event.changedTouches && event.changedTouches[0];
    if (!touch) return;
    this.ui.registerTouch(touch.clientX, touch.clientY);
    const action = this.ui.hitTest(touch.clientX, touch.clientY);
    if (!action) return;
    this.dispatch(action);
  }

  async dispatch(action) {
    if (this.busy) return;
    const before = this.engine.getState().phase;
    if (action.type === 'toggleSound') {
      this.ui.setSoundEnabled(this.audio.toggle());
      return;
    }
    if (action.type === 'toggleAI') {
      const enabled = !this.engine.getState().ai.enabled;
      if (enabled && !this.ai.isConfigured()) {
        this.showAiHelp();
        return;
      }
      if (enabled) {
        this.busy = true;
        try {
          await this.ai.checkHealth();
        } catch (error) {
          this.engine.setAiMode(false, this.ai.isConfigured());
          this.showAiConnectionError(error);
          return;
        } finally {
          this.busy = false;
        }
      }
      this.engine.setAiMode(enabled, this.ai.isConfigured());
      try {
        wx.setStorageSync('unverified-survivors:ai-enabled', enabled);
      } catch (error) {
        // 存储不可用不影响本局。
      }
      return;
    }
    if (action.type === 'showAiHelp') {
      this.showAiHelp();
      return;
    }
    this.audio.start();
    this.audio.play('click');

    if (action.type === 'advance') {
      this.engine.advance();
    } else if (action.type === 'selectTarget') {
      this.ui.selectedTargetId = action.targetId;
      return;
    } else if (action.type === 'selectIntervention') {
      this.ui.selectedAction = action.intervention;
      return;
    } else if (action.type === 'askNpc') {
      const targetId = action.targetId || this.ui.selectedTargetId;
      const record = this.engine.askNpc(targetId, action.topic || this.ui.selectedAction);
      const state = this.engine.getState();
      if (state.ai.enabled && state.ai.configured) {
        const narration = await this.runAi('正在按记录复述证词', () => this.ai.narrateInquiry(state, record));
        if (narration) this.engine.replaceInquiryNarration(record.id, narration);
      }
    } else if (action.type === 'cycleMark') {
      this.engine.cycleMark(action.targetId || this.ui.selectedTargetId);
      return;
    } else if (action.type === 'nightAction') {
      let aiActions = null;
      const state = this.engine.getState();
      if (state.ai.enabled && state.ai.configured) {
        aiActions = await this.runAi('NPC 正在完成各自的秘密行动', () => this.ai.decideNightActions(state));
      }
      this.engine.performNightAction(action.kind, action.targetId || this.ui.selectedTargetId, aiActions);
    } else if (action.type === 'vote') {
      await this.castVote(action.targetId || this.ui.selectedTargetId);
    } else if (action.type === 'skipVote') {
      await this.castVote(null);
    } else if (action.type === 'restart') {
      const aiState = this.engine.getState().ai;
      this.engine.restart({ aiEnabled: aiState.enabled, aiConfigured: this.ai.isConfigured() });
      this.ui.reset();
    }
    this.playTransition(before, this.engine.getState().phase);
  }

  showAiHelp() {
    const local = /^http:\/\/(?:127\.0\.0\.1|localhost)/i.test(String(this.ai.config.endpoint || ''));
    wx.showModal({
      title: 'AI 接管尚未连接',
      content: local
        ? '本地开发请先在项目目录运行 npm run relay:edgefn，并保持终端开启。127.0.0.1 仅适用于微信开发者工具；真机预览必须换成可访问的 HTTPS 中转地址。'
        : '请确认 HTTPS 中转已运行，并在微信公众平台配置 request 合法域名。模型密钥只能放在服务端。完整协议见 docs/AI_MODE.md。',
      showCancel: false,
    });
  }

  showAiConnectionError(error) {
    const message = String(error && error.message || '未知连接错误');
    const local = /^http:\/\/(?:127\.0\.0\.1|localhost)/i.test(String(this.ai.config.endpoint || ''));
    wx.showModal({
      title: 'AI 中转无法连接',
      content: local
        ? `本地 8787 中转没有响应。请运行 npm run relay:edgefn 并保持终端开启；真机不能使用 127.0.0.1。\n\n错误：${message.slice(0, 90)}`
        : `中转服务没有响应，请检查部署状态与 request 合法域名。\n\n错误：${message.slice(0, 110)}`,
      showCancel: false,
    });
  }

  async runAi(status, task) {
    this.busy = true;
    this.engine.setAiPending(true, status);
    try {
      const result = await task();
      this.engine.setAiError(null);
      return result;
    } catch (error) {
      this.engine.setAiError(error.message);
      this.showAiConnectionError(error);
      return null;
    } finally {
      this.engine.setAiPending(false);
      this.busy = false;
    }
  }

  async castVote(targetId) {
    const state = this.engine.getState();
    let aiVotes = null;
    if (state.ai.enabled && state.ai.configured) {
      aiVotes = await this.runAi('NPC 正在独立作出隔离判断', () => this.ai.decideVotes(state));
    }
    this.engine.castVote(targetId, aiVotes);
  }

  playTransition(before, after) {
    const state = this.engine.getState();
    if (after === 'night') this.audio.play('power');
    if (after === 'inquiry') this.audio.play('human');
    if (after === 'dawn') this.audio.play(state.dawn && state.dawn.missingIds.length ? 'alert' : 'power');
    if (after === 'voteResult') {
      this.audio.play('vote');
      if (state.vote && state.vote.isolatedId) {
        const isolated = state.players.find((character) => character.id === state.vote.isolatedId);
        setTimeout(() => this.audio.play(isolated && isolated.faction === 'mimic' ? 'mimic' : 'human'), 260);
      }
    }
    if (before === 'intro' && after === 'role') this.audio.play('alert');
  }

  loop() {
    const state = this.engine.getState();
    if (state.phase === 'night') state.nightPrompt = this.engine.getNightPrompt();
    this.ui.render(ctx, state, Date.now() - this.startedAt);
    this.frameId = requestAnimationFrame(this.boundLoop);
  }

  destroy() {
    if (this.frameId) cancelAnimationFrame(this.frameId);
    wx.offTouchStart(this.boundTouch);
    this.audio.destroy();
  }
}
