const TRACKS = {
  bgm: 'audio/shelter-ambient.mp3',
  click: 'audio/ui-click.mp3',
  power: 'audio/power-cycle.mp3',
  alert: 'audio/alert.mp3',
  vote: 'audio/lock.mp3',
  human: 'audio/reveal-human.mp3',
  mimic: 'audio/reveal-mimic.mp3',
};

export default class AudioManager {
  constructor() {
    this.enabled = true;
    this.started = false;
    this.contexts = {};
    Object.keys(TRACKS).forEach((key) => {
      const audio = wx.createInnerAudioContext();
      audio.src = TRACKS[key];
      audio.volume = key === 'bgm' ? 0.22 : 0.55;
      audio.loop = key === 'bgm';
      audio.obeyMuteSwitch = true;
      this.contexts[key] = audio;
    });
  }

  start() {
    if (!this.enabled || this.started) return;
    this.started = true;
    this.contexts.bgm.play();
  }

  play(key) {
    if (!this.enabled || !this.contexts[key]) return;
    const audio = this.contexts[key];
    try {
      audio.stop();
      audio.seek(0);
      audio.play();
    } catch (error) {
      // Audio failures must never block the game loop.
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.started = false;
      this.start();
    } else {
      Object.keys(this.contexts).forEach((key) => this.contexts[key].pause());
    }
    return this.enabled;
  }

  destroy() {
    Object.keys(this.contexts).forEach((key) => this.contexts[key].destroy());
  }
}
