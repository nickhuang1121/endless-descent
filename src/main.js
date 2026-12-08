import { CAMERA, DISPLAY, DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js';
import { PATH } from './game/path.js';
import { createInput } from './input.js';
import { createHud } from './ui/hud.js';
import { createMinimap } from './ui/minimap.js';
import { createCameraRig } from './view/camera.js';
import { createWorldView } from './view/world.js';

const $ = (id) => document.getElementById(id);

function start() {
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
  const input = createInput({ layer: $('touch'), stick: $('stick'), knob: $('knob') });
  hud.update(player.floor, 0);
  const drawMinimap = createMinimap($('minimap'));

  view.start((elapsed) => {
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    const axis = input.axis;
    game.update(axis, dt);
    hud.update(player.floor, axis);
    cameraRig.update(player, dt);
    drawMinimap(player.u);
    view.render(dt);
  });
  hud.ready();

  // Handy when tuning from the console.
  window.__descent = {
    player,
    camera: cameraRig.camera,
    renderer: view.renderer,
    scene: view.scene,
    PATH,
    CFG: { ...DUNGEON, EYE: CAMERA.eyeHeight },
  };
}

// Let the loading text paint before generating the level.
requestAnimationFrame(() => setTimeout(start, DISPLAY.loadingPaintDelayMs));
