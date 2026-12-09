import { DISPLAY, DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js?v=combat1';
import { PATH } from './game/path.js';
import { createInput } from './input.js?v=combat1';
import { createHud } from './ui/hud.js';
import { createMinimap } from './ui/minimap.js';
import { createPreviewBoard } from './ui/preview-board.js?v=v3-pages';
import { createCameraRig } from './view/camera.js?v=sword-v3';
import { loadCharacter } from './view/character.js?v=combat1';
import { createPractice } from './view/practice.js';
import { createCombatHud } from './ui/combat-hud.js';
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
  const previewControls = $('preview-controls');
  let motionReady = false;
  const practice = createPractice(view.scene, character);
  const combatHud = createCombatHud({ place: () => practice.place(player), clear: practice.clear });
  let impactTime = 0;
  let lastImpactSwing = -1;

  async function loadMotion(file, missingMessage) {
    motionButton.disabled = true;
    motionStatus.textContent = '讀取 V3 動畫中…';
    try {
      const settings = await character.loadSwordV3(file);
      game.setMotionSettings(settings);
      practice.clear();
      impactTime = 0;
      previewBoard.reset();
      motionReady = true;
      previewControls.disabled = false;
      $('preview-run').disabled = !settings.runGaitSpeed;
      motionStatus.textContent = settings.runGaitSpeed ? 'V3 · 9 段動畫已載入' : 'V3 · 8 段動畫已載入（缺少跑步）';
    } catch (error) {
      motionStatus.textContent = missingMessage;
      console.warn('V3 motion pack could not be loaded', error.message);
    } finally {
      motionButton.disabled = false;
    }
  }

  motionButton.addEventListener('click', () => {
    motionButton.blur();
    motionFile.click();
  });
  motionFile.addEventListener('change', () => {
    const file = motionFile.files[0];
    motionFile.value = '';
    if (!file) return;
    loadMotion(file, '請選擇有效的 knight-v3-motion.json');
  });

  const input = createInput({ layer: $('touch') });
  const previewBoard = createPreviewBoard({
    board: $('preview-board'), animation: $('preview-animation'),
    replay: $('preview-replay'), blade: $('preview-blade'), bladeValue: $('preview-blade-value'),
    search: $('preview-search'), ip: $('preview-ip'), rm: $('preview-rm'),
    status: $('preview-library-status'), openLibrary: $('preview-library-open'), libraryFiles: $('preview-library-files'),
  }, character);
  hud.update(player.floor, 0);
  const drawMinimap = createMinimap($('minimap'));
  view.start((elapsed) => {
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    const command = input.read();
    const preview = motionReady ? previewBoard.sample(dt) : null;
    hud.update(player.floor, motionReady && (preview || practice.enabled || command.axis || command.guard ||
      command.attack || command.roll || command.technique) ? 1 : 0);

    // Sample fast cuts between rendered frames. A short slowdown on contact
    // preserves the input buffer and gives visual weight to a confirmed hit.
    const steps = practice.enabled && !preview ? Math.max(1, Math.ceil(dt * 60)) : 1;
    let practiceState;
    for (let i = 0; i < steps; i++) {
      const step = dt / steps;
      const slowed = Math.min(step, impactTime);
      impactTime -= slowed;
      const gameDt = step - slowed * 0.65;
      if (motionReady && !preview) game.update(command, gameDt);
      cameraRig.update(player, gameDt);
      character.update(player, preview ?? game.action, gameDt, cameraRig, Boolean(preview));
      practiceState = practice.update(player, game.action, gameDt, {
        active: game.action.active,
        parry: game.action.name === 'Parry' && game.action.time >= 0.035 && game.action.time <= 0.24,
        paused: !motionReady || Boolean(preview),
      });
      if (practiceState.parried) game.confirmParry();
      if (practiceState.hit && game.action.serial !== lastImpactSwing) {
        lastImpactSwing = game.action.serial;
        impactTime = 0.055;
      }
      command.roll = command.attack = false;
      command.technique = undefined;
    }
    combatHud.update(game.combatStatus(), practiceState, Boolean(preview));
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

  await loadMotion(null, 'V3 動畫載入失敗，可手動選擇檔案');
}

// Let the loading text paint before generating the level.
requestAnimationFrame(() => setTimeout(start, DISPLAY.loadingPaintDelayMs));
