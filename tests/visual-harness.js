const canvas = document.getElementById('game');
const silentAudio = () => ({
  src: '',
  volume: 1,
  loop: false,
  obeyMuteSwitch: true,
  play() {},
  pause() {},
  stop() {},
  seek() {},
  destroy() {},
});

globalThis.GameGlobal = {};
globalThis.wx = {
  createCanvas: () => canvas,
  createImage: () => new Image(),
  createInnerAudioContext: silentAudio,
  getWindowInfo: () => ({
    windowWidth: 390,
    windowHeight: 844,
    screenWidth: 390,
    screenHeight: 844,
    pixelRatio: 1,
    safeArea: { top: 20, left: 0, right: 390, bottom: 844, width: 390, height: 824 },
  }),
  getSystemInfoSync: () => ({ screenWidth: 390, screenHeight: 844, pixelRatio: 1 }),
  onTouchStart() {},
  offTouchStart() {},
};

await import('../game.js');

const main = GameGlobal.main;
const params = new URLSearchParams(location.search);
const requestedPhase = params.get('phase') || 'intro';
if (params.get('ai') === '1') main.engine.setAiMode(true, true);

function takeNightAction() {
  const prompt = main.engine.getNightPrompt();
  if (prompt.kind === 'hunt') main.engine.performNightAction('hunt', prompt.targets[0].id);
  else if (prompt.kind === 'inspect') main.engine.performNightAction('inspect', prompt.targets[0].id);
  else if (prompt.kind === 'protect') main.engine.performNightAction('protect', prompt.targets[0].id);
  else if (prompt.kind === 'medic' && prompt.canRescue) main.engine.performNightAction('rescue');
  else main.engine.performNightAction('wait');
}

const needsNight = ['night', 'dawn', 'inquiry', 'vote'].includes(requestedPhase);
const needsDawn = ['dawn', 'inquiry', 'vote'].includes(requestedPhase);
const needsInquiry = ['inquiry', 'vote'].includes(requestedPhase);

if (requestedPhase !== 'intro') main.engine.advance();
if (needsNight) main.engine.advance();
if (needsDawn) takeNightAction();
if (needsInquiry) main.engine.advance();
if (requestedPhase === 'vote') {
  main.engine.advance();
}
if (requestedPhase === 'inquiry' && params.get('record') === '1') {
  const target = main.engine.getState().players.find((character) => character.alive && !character.isPlayer);
  main.engine.askNpc(target.id, 'identity');
  main.ui.selectedTargetId = target.id;
  main.ui.selectedAction = 'action';
  main.ui.lastPhase = 'inquiry';
}
if (requestedPhase === 'end') {
  let guard = 0;
  while (main.engine.getState().phase !== 'end' && guard < 80) {
    const state = main.engine.getState();
    if (['intro', 'role', 'dawn', 'voteResult'].includes(state.phase)) {
      main.engine.advance();
    } else if (state.phase === 'night') {
      takeNightAction();
    } else if (state.phase === 'inquiry') {
      main.engine.advance();
    } else if (state.phase === 'vote') {
      const target = state.players.find((character) => character.alive && !character.isPlayer);
      main.engine.castVote(target ? target.id : null);
    }
    guard += 1;
  }
}

setTimeout(() => {
  document.body.dataset.ready = 'true';
}, 1200);
