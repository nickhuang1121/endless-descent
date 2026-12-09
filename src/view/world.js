import * as THREE from './three.js';
import { DISPLAY } from '../config.js';
import { buildDungeon } from './dungeon.js';
import { THEME_ORANGE, createShared } from './materials.js';
import { createStoneTextures } from './textures.js?v=native1';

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

  const theme = THEME_ORANGE;
  const scene = new THREE.Scene();
  scene.background = theme.fogColor;
  scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

  const shared = createShared(theme);
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const textures = createStoneTextures(renderer, coarse ? DISPLAY.touchTextureSize : DISPLAY.desktopTextureSize);
  const dungeon = buildDungeon(theme, shared, textures, 1);
  scene.add(dungeon.group);
  cameraRig.setCollision(dungeon.cameraCollision);

  function resize() {
    const { innerWidth: width, innerHeight: height, devicePixelRatio } = window;
    const pixelRatio = Math.min(devicePixelRatio || 1, DISPLAY.maxPixelRatio);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    dungeon.setPixelScale(cameraRig.resize(width, height, pixelRatio));
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, DISPLAY.orientationDelayMs));
  resize();

  const clock = new THREE.Clock();
  return {
    renderer,
    scene,
    start(frame) {
      renderer.setAnimationLoop(() => frame(clock.getDelta()));
    },
    render(dt) {
      shared.uTime.value += dt;
      renderer.render(scene, cameraRig.camera);
    },
  };
}
