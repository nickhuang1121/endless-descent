import { DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js?v=knights1';
import { PATH } from './game/path.js';
import { createInput } from './input.js?v=combat1';
import { createHud } from './ui/hud.js?v=play1';
import { createMinimap } from './ui/minimap.js';
import { createPreviewBoard } from './ui/preview-board.js?v=play1';
import { createCameraRig } from './view/camera.js?v=sword-v3';
import { loadCharacter } from './view/character.js?v=play1';
import { createPractice } from './view/practice.js?v=knights1';
import { createCombatHud } from './ui/combat-hud.js';
import { createWorldView } from './view/world.js';

const $ = (id) => document.getElementById(id);

function downloadLabel(name, { loaded = 0, total = 0 } = {}) {
  if (total > 0 && loaded >= total) return '正在準備' + name + '…';
  const mb = bytes => (bytes / 1_000_000).toFixed(1);
  if (total > 0) return `下載${name} · ${mb(loaded)} / ${mb(total)} MB`;
  return loaded ? `下載${name} · ${mb(loaded)} MB` : '正在下載' + name + '…';
}

export async function start() {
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
  const message = $('loading-message');
  const progress = $('loading-progress');
  message.textContent = '正在準備地城…';
  const view = createWorldView($('scene'), cameraRig, () => {
    message.textContent = '瀏覽器無法啟動 WebGL 2，請確認已開啟硬體加速。';
    $('loading-retry').hidden = false;
  });

  cameraRig.update(player, 0);
  view.render(0);
  $('loading').classList.add('world-ready');
  progress.hidden = false;
  message.textContent = downloadLabel('騎士');
  let character;
  try {
    character = await loadCharacter(view.scene, 'legacy', event => {
      message.textContent = downloadLabel('騎士', event);
      if (event.total > 0) {
        progress.max = event.total;
        progress.value = event.loaded;
      }
    });
  } catch (error) {
    message.textContent = '騎士載入失敗，請重新載入。';
    progress.hidden = true;
    $('loading-retry').hidden = false;
    console.error('Knight asset could not be loaded', error);
    return;
  }

  const motionButton = $('motion-open');
  const motionFile = $('motion-file');
  const motionStatus = $('motion-status');
  const previewControls = $('preview-controls');
  const switchButton = $('knight-switch');
  const switchStatus = $('knight-status');
  const roster = new Map([['legacy', { character, settings: null }]]);
  let busy = false;
  let motionReady = false;
  const practice = createPractice(view.scene, character);
  const combatHud = createCombatHud({ place: () => practice.place(player), clear: practice.clear });
  let impactTime = 0;
  let lastImpactSwing = -1;

  function updateControls() {
    const native = character.variant === 'v3';
    switchButton.disabled = busy;
    switchButton.setAttribute('aria-pressed', String(native));
    switchButton.title = native ? '切換至重定向騎士與動畫' : '切換至 V3 原始骨架與動畫';
    switchButton.textContent = native ? '騎士：V3 原始' : '騎士：重定向';
    motionButton.disabled = busy || native;
    motionButton.hidden = native;
  }

  function showMotion(settings) {
    motionReady = true;
    previewControls.disabled = false;
    $('preview-run').disabled = !settings.runGaitSpeed;
    const label = character.variant === 'v3' ? 'V3 原始骨架' : '重定向骨架';
    motionStatus.textContent = label + (settings.runGaitSpeed ? ' · 9 段遊戲動作' : ' · 8 段遊戲動作（缺少跑步）');
  }

  async function loadMotion(file, missingMessage) {
    if (busy || character.variant !== 'legacy') return;
    busy = true;
    updateControls();
    motionStatus.textContent = '讀取 V3 動畫中…';
    try {
      const settings = await character.loadSwordV3(file);
      roster.get('legacy').settings = settings;
      game.setMotionSettings(settings);
      practice.clear();
      impactTime = 0;
      previewBoard.reset();
      showMotion(settings);
    } catch (error) {
      motionStatus.textContent = missingMessage;
      console.warn('V3 motion pack could not be loaded', error.message);
    } finally {
      busy = false;
      updateControls();
    }
  }

  switchButton.addEventListener('click', async () => {
    if (busy) return;
    const target = character.variant === 'legacy' ? 'v3' : 'legacy';
    busy = true;
    updateControls();
    switchButton.textContent = '切換騎士中…';
    switchStatus.textContent = '';
    try {
      let entry = roster.get(target);
      if (!entry) {
        const label = target === 'v3' ? 'V3 騎士' : '重定向騎士';
        switchStatus.textContent = downloadLabel(label);
        const next = await loadCharacter(view.scene, target, event => {
          switchStatus.textContent = downloadLabel(label, event);
        });
        next.setActive(false);
        entry = { character: next, settings: null };
        roster.set(target, entry);
      }
      entry.settings ??= await entry.character.loadSwordV3(null);
      game.setMotionSettings(entry.settings, { preserveAction: motionReady });
      character.setActive(false);
      character = entry.character;
      character.setActive(true);
      practice.setCharacter(character);
      showMotion(entry.settings);
      previewBoard.setCharacter(character);
      switchStatus.textContent = '';
    } catch (error) {
      switchStatus.textContent = '切換失敗，請再按一次騎士按鈕。';
      console.warn('Knight switch failed', error);
    } finally {
      busy = false;
      updateControls();
    }
  });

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
  hud.ready();
}
