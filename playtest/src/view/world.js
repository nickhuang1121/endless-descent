import * as THREE from './three.js';
import { createChest } from './relics.js';
import { DISPLAY } from '../config.js';
import { buildDungeon } from './dungeon.js';
import { THEME_ORANGE, createShared } from './materials.js';
import { createStoneTextures } from './textures.js';

// Recolour the existing baked light uniforms. No new lights, shaders or dungeon meshes.
const tints = {
  elite: [1, 0.39, 0.13],
  treasure: [1, 0.76, 0.25],
  blessing: [0.23, 0.89, 1],
  ambush: [0.63, 0.31, 1],
  boss: [1, 0.14, 0.08],
};
function floorLights(theme) {
  let kind;
  const targets = {};
  const keys = ['light', 'flameCore', 'flameMid', 'flameEdge', 'glow'];
  return (next, dt, immediate) => {
    if (next !== kind) {
      kind = next;
      const tint = tints[kind];
      for (const key of keys) targets[key] = THEME_ORANGE[key].clone();
      if (tint) {
        targets.light.setRGB(...tint).multiplyScalar(4.5);
        targets.glow.setRGB(...tint);
        targets.flameCore.setRGB(...tint).lerp(new THREE.Color(1, 1, 1), 0.5);
        targets.flameMid.setRGB(...tint);
        targets.flameEdge.setRGB(...tint).multiplyScalar(0.64);
      }
    }
    const blend = immediate ? 1 : 1 - Math.exp(-dt * 4);
    for (const key of keys) theme[key].lerp(targets[key], blend);
  };
}

export function createWorldView(canvas, cameraRig, onWebGLError) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    onWebGLError();
    throw err;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DISPLAY.exposure;

  const theme = Object.fromEntries(Object.entries(THEME_ORANGE).map(([key, value]) =>
    [key, value.isColor ? value.clone() : value]));
  const updateLights = floorLights(theme);
  const scene = new THREE.Scene();
  Object.defineProperty(scene.userData, 'firstPerson', { get: () => cameraRig.firstPerson });
  scene.background = theme.fogColor;
  scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

  const shared = createShared(theme);
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const textures = createStoneTextures(coarse ? DISPLAY.touchTextureSize : DISPLAY.desktopTextureSize);
  const dungeon = buildDungeon(theme, shared, textures, 1);
  scene.add(dungeon.group);
  cameraRig.setCollision(dungeon.cameraCollision);
  const updateChest = createChest(scene);

  function resize() {
    const width = Math.max(1, window.innerWidth), height = Math.max(1, window.innerHeight);
    const { devicePixelRatio } = window;
    const pixelRatio = Math.min(devicePixelRatio || 1, DISPLAY.maxPixelRatio);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    dungeon.setPixelScale(cameraRig.resize(width, height, pixelRatio));
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, DISPLAY.orientationDelayMs));
  resize();

  let loop, paused = false, previous;
  function syncLoop() {
    previous = undefined;
    renderer.setAnimationLoop(paused ? null : loop);
  }
  return {
    renderer,
    scene,
    start(frame) {
      loop = now => {
        const elapsed = previous == null ? 0 : (now - previous) / 1000;
        previous = now;
        frame(Math.max(0, elapsed));
      };
      syncLoop();
    },
    setPaused(value) {
      if (paused === value) return;
      paused = value;
      if (loop) syncLoop();
    },
    setReducedMotion(value) {
      scene.userData.reducedMotion = Boolean(value);
    },
    render(dt, state, player) {
      if (paused) return;
      if (!scene.userData.reducedMotion) shared.uTime.value += dt;
      if (state && player) {
        updateLights(state.kind ?? 'normal', dt, scene.userData.reducedMotion);
        updateChest(state, player, dt, shared.uTime.value);
      }
      renderer.render(scene, cameraRig.camera);
    },
  };
}
