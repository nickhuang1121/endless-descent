import { DISPLAY, DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js?v=sword-v3';
import { PATH } from './game/path.js';
import { createInput } from './input.js?v=sword-v3';
import { createHud } from './ui/hud.js';
import { createMinimap } from './ui/minimap.js';
import { createCameraRig } from './view/camera.js?v=sword-v3';
import { loadCharacter } from './view/character.js?v=sword-v3';
import { createWorldView } from './view/world.js';

const $ = (id) => document.getElementById(id);

async function start() {
  const game = createGame();
  const { player } = game;
  const hud = createHud({
    floorCode: $('floor-code'),
    floorName: $('floor-name'),
    toast: $('toast'),
    hint: $('hint'),
    loading: $('loading'),
  });
  const cameraRig = createCameraRig();
  const view = createWorldView($('scene'), cameraRig, hud.showWebGLError);
  let character;
  try {
    character = await loadCharacter(view.scene);
  } catch (error) {
    $('loading').textContent = '騎士模型載入失敗，請重新整理頁面。';
    console.error('Knight asset could not be loaded', error);
    return;
  }

  const motionButton = $('motion-open');
  const motionFile = $('motion-file');
  const motionStatus = $('motion-status');
  motionButton.disabled = false;
  motionButton.addEventListener('click', () => {
    motionButton.blur();
    motionFile.click();
  });
  motionFile.addEventListener('change', async () => {
    const file = motionFile.files[0];
    motionFile.value = '';
    if (!file) return;
    motionButton.disabled = true;
    motionStatus.textContent = '讀取動畫中…';
    try {
      const settings = await character.loadSwordV3(file);
      game.setMotionSettings(settings);
      motionStatus.textContent = 'V3 · Attack1 已載入';
    } catch (error) {
      motionStatus.textContent = '請選擇 knight-v3-motion.json';
      console.warn('Local motion pack could not be loaded', error.message);
    } finally {
      motionButton.disabled = false;
    }
  });

  const input = createInput({ layer: $('touch') });
  hud.update(player.floor, 0);
  const drawMinimap = createMinimap($('minimap'));
  const comboCue = $('combo-cue');
  let previousStrike = 0;

  view.start((elapsed) => {
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    const command = input.read();
    game.update(command, dt);
    hud.update(player.floor, command.axis || command.guard || command.attack || command.roll);
    const nextStrike = game.nextStrike;
    if (nextStrike !== previousStrike) {
      comboCue.textContent = nextStrike ? `可接第 ${nextStrike} 段` : '';
      previousStrike = nextStrike;
    }
    cameraRig.update(player, dt);
    character.update(player, game.action, dt, cameraRig);
    drawMinimap(player.u);
    view.render(dt);
  });
  hud.ready();

  // Handy when tuning from the console.
  window.__descent = {
    player,
    action: game.action,
    camera: cameraRig.camera,
    renderer: view.renderer,
    scene: view.scene,
    PATH,
    CFG: DUNGEON,
  };
}

// Let the loading text paint before generating the level.
requestAnimationFrame(() => setTimeout(start, DISPLAY.loadingPaintDelayMs));
