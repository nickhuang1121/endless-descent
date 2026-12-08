import { CAMERA, DISPLAY, DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js';
import { PATH } from './game/path.js';
import { createInput } from './input.js';
import { createHud } from './ui/hud.js';
import { createMinimap } from './ui/minimap.js';
import { createCameraRig } from './view/camera.js';
import { loadCharacter } from './view/character.js';
import { createWorldView } from './view/world.js';

const $ = (id) => document.getElementById(id);

const viewPreference = 'endless-descent.view';

function initialView() {
  try {
    return localStorage.getItem(viewPreference) === 'third' ? 'third' : 'first';
  } catch {
    return 'first';
  }
}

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
  const cameraRig = createCameraRig(initialView());
  const view = createWorldView($('scene'), cameraRig, hud.showWebGLError);
  let character;
  try {
    character = await loadCharacter(view.scene);
  } catch (error) {
    $('loading').textContent = '武士模型載入失敗，請重新整理頁面。';
    console.error('Samurai asset could not be loaded', error);
    return;
  }

  function updateViewButton() {
    const third = cameraRig.mode === 'third';
    $('view-toggle').setAttribute('aria-pressed', String(third));
    $('view-label').textContent = third ? '第三人稱' : '第一人稱';
  }
  function toggleView() {
    const mode = cameraRig.toggleMode();
    updateViewButton();
    try {
      localStorage.setItem(viewPreference, mode);
    } catch {
      // The current session still supports both views when storage is unavailable.
    }
  }
  updateViewButton();
  const input = createInput({ layer: $('touch'), toggleView });
  hud.update(player.floor, 0);
  const drawMinimap = createMinimap($('minimap'));

  view.start((elapsed) => {
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    const command = input.read();
    game.update(command, dt);
    hud.update(player.floor, command.axis || command.guard || command.attack || command.roll);
    cameraRig.update(player, dt, game.action);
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
    CFG: { ...DUNGEON, EYE: CAMERA.eyeHeight },
  };
}

// Let the loading text paint before generating the level.
requestAnimationFrame(() => setTimeout(start, DISPLAY.loadingPaintDelayMs));
