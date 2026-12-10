import * as THREE from './view/three.js';
import { createRemnantEncounter } from './game/remnant-encounter.js?v=upgrade1';
import { loadRemnant } from './view/remnant.js?v=bone1';
import { DUNGEON, MAX_FRAME_SECONDS } from './config.js';
import { createGame } from './game/game.js?v=upgrade1';
import { createUpgrades, formatMeasure } from './game/upgrades.js?v=items1';
import { createItems } from './game/items.js?v=items1';
import { PATH } from './game/path.js';
import { createInput } from './input.js?v=bone1';
import { createHud } from './ui/hud.js?v=play1';
import { createMinimap } from './ui/minimap.js';
import { createPreviewBoard } from './ui/preview-board.js?v=bone1';
import { createCameraRig } from './view/camera.js?v=sword-v3';
import { loadCharacter } from './view/character.js?v=bone1';
import { createPractice } from './view/practice.js?v=native1';
import { createGameAudio } from './view/audio.js?v=load1';
import { createCombatHud } from './ui/combat-hud.js';
import { createUpgradeChoice } from './ui/upgrade-choice.js?v=upgrade1';
import { createItemBar } from './ui/item-bar.js?v=items1';
import { createWorldView } from './view/world.js?v=bone1';

const $ = (id) => document.getElementById(id);

export async function start() {
  const game = createGame();
  const { player } = game;
  const upgrades = createUpgrades();
  const items = createItems();
  let choosing = false;
  let encounter;
  function subject() {
    const state = encounter?.state;
    if (!state) return null;
    return {
      hp: state.playerHp,
      maxHp: state.maxPlayerHp,
      heal(amount) { encounter.restore(amount); },
    };
  }
  const itemBar = createItemBar($('item-bar'), {
    blocked: () => choosing,
    onUse: (id) => items.use(id, subject()),
  });
  const paintItems = () => itemBar.sync(items.view(subject()));
  const upgradeChoice = createUpgradeChoice($('upgrade-choice'), (id) => {
    const picked = upgrades.pick(id);
    if (picked) {
      game.setPace(upgrades.pace());
      if (picked.id === 'maxHp') encounter?.restore(picked.step);
    }
    choosing = false;
  });
  const hud = createHud({
    floorCode: $('floor-code'),
    floorName: $('floor-name'),
    toast: $('toast'),
    hint: $('hint'),
    loading: $('loading'),
  });
  const cameraRig = createCameraRig();
  const message = $('loading-message');
  const showLoadError = (text, error) => {
    message.textContent = text;
    $('loading').classList.add('load-failed');
    $('loading-retry').hidden = false;
    console.error(text, error);
  };
  let view;
  try {
    view = createWorldView($('scene'), cameraRig, () => {
      showLoadError('瀏覽器無法啟動 WebGL 2，請確認已開啟硬體加速。');
    });
  } catch {
    return;
  }

  cameraRig.update(player, 0);
  view.render(0);
  const audio = createGameAudio();
  let character;
  let remnant;
  try {
    [character, remnant] = await Promise.all([
      loadCharacter(view.scene),
      loadRemnant(view.scene),
      audio.ready,
    ]);
  } catch (error) {
    showLoadError('載入失敗，請重新載入。', error);
    return;
  }

  game.setMotionSettings(character.settings);
  const enemyReadout = $('enemy-readout');
  const enemyDebug = $('enemy-debug');
  let fps = 60;
  const playerBlade = [new THREE.Vector3(), new THREE.Vector3()];
  encounter = createRemnantEncounter(remnant.settings, remnant.reactionDurations, player.floor, {
    bonusHp: () => upgrades.bonus('maxHp'),
    onRestart() {
      upgrades.reset();
      items.reset();
      game.setPace(upgrades.pace());
    },
  });
  const practice = createPractice(view.scene, character);
  const combatHud = createCombatHud({ place: () => practice.place(player), clear: practice.clear });

  const input = createInput({ layer: $('touch') });
  const previewBoard = createPreviewBoard({
    board: $('preview-board'), animation: $('preview-animation'),
    replay: $('preview-replay'), blade: $('preview-blade'), bladeValue: $('preview-blade-value'),
    search: $('preview-search'), ip: $('preview-ip'), rm: $('preview-rm'),
    status: $('preview-library-status'),
  }, character);
  $('preview-controls').disabled = false;
  hud.update(player.floor, 0);
  const drawMinimap = createMinimap($('minimap'));
  paintItems();
  const holdFrame = (dt) => {
    hud.update(player.floor, 1);
    cameraRig.update(player, 0);
    character.update(player, game.action, 0, cameraRig, false);
    drawMinimap(player.u);
    paintItems();
    view.render(dt);
  };
  view.start((elapsed) => {
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    fps += (1 / Math.max(dt, 1 / 240) - fps) * 0.08;
    if (character) game.setSwordHandling(character.swordHandling);
    const command = input.read();
    if (choosing) {
      holdFrame(dt);
      return;
    }
    const preview = previewBoard.sample(dt);
    hud.update(player.floor, (preview || practice.enabled || encounter?.state.engaged || command.axis || command.guard ||
      command.attack || command.roll || command.technique) ? 1 : 0);

    // Sweep fast blades between rendered frames on the normal gameplay clock.
    const swinging = game.action.active || game.striking(character.swingDelay);
    const steps = (practice.enabled || encounter?.state.engaged || swinging) && !preview ? Math.max(1, Math.ceil(dt * 60)) : 1;
    let practiceState;
    for (let i = 0; i < steps; i++) {
      const step = dt / steps;
      const floorBefore = player.floor;
      if (!preview) {
        const alive = !encounter || encounter.state.playerHp > 0;
        if (alive) {
          items.tick(step);
          game.update(command, step, encounter?.playerLimit(player));
        } else if (game.action.name === 'Hit') game.update({}, step);
      }
      if (!preview && player.floor > floorBefore && upgradeChoice.show(player.floor, upgrades.draft())) {
        choosing = true;
        break;
      }
      if (!preview && encounter?.advance(player, step)) {
        player.u = encounter.respawnU;
        player.stride = 0;
        game.setMotionSettings(character.settings);
        practice.clear();
      }
      cameraRig.update(player, step);
      character.update(player, preview ?? game.action, step, cameraRig, Boolean(preview));
      if (!preview && game.striking(character.swingDelay)) {
        audio.swing(game.action.name, game.action.serial, character.swordHandling?.scale ?? 1);
      }
      if (encounter) {
        if (!preview) {
          const blade = game.striking(character.swingDelay) && character.sampleBlade(...playerBlade) ? playerBlade : null;
          if (encounter.resolvePlayerHit(player, game.action, blade, () => upgrades.resolveStrike(items.damageBonus()))) {
            audio.skeletonHit();
            character.impact(game.action.serial);
          }
        }
        const enemyBlades = remnant.update(encounter.state, player, step, Boolean(preview));
        if (!preview) {
          const reaction = encounter.resolveEnemyHit(player, game.action, enemyBlades, index => {
            remnant.impact(index, encounter.state.enemies[index].swing);
          });
          if (reaction) {
            if (reaction === 'Hit') audio.armorHit();
            else audio.guard();
            if (reaction !== 'Block' && game.receiveImpact(reaction)) {
              character.update(player, game.action, step, cameraRig);
            }
          }
        }
      }
      practiceState = practice.update(player, game.action, step, {
        active: game.striking(character.swingDelay),
        parry: game.action.name === 'Parry' && game.action.time >= 0.035 && game.action.time <= 0.24,
        paused: Boolean(preview),
      });
      if (practiceState.parried) game.confirmParry();
      command.roll = command.attack = false;
      command.technique = undefined;
    }
    if (choosing) {
      holdFrame(dt);
      return;
    }
    combatHud.update(game.combatStatus(), practiceState, Boolean(preview));
    const enemy = encounter?.state;
    enemyReadout.hidden = Boolean(preview || !enemy || enemy.floor !== player.floor || !(enemy.engaged || enemy.status));
    if (!enemyReadout.hidden) {
      const alive = enemy.enemies.filter(foe => foe.hp > 0).length;
      const close = enemy.enemies.filter(foe => foe.engaged).map(foe => formatMeasure(foe.hp));
      const health = close.length ? ' · 交戰 ' + close.join('／') : '';
      const message = `殘甲骷髏剩 ${alive}/${enemy.enemies.length} · 騎士 ${formatMeasure(enemy.playerHp)}/${formatMeasure(enemy.maxPlayerHp)}` +
        health + (enemy.status ? ' · ' + enemy.status : '');
      if (enemyReadout.textContent !== message) enemyReadout.textContent = message;
    }
    enemyDebug.hidden = Boolean(preview || !encounter);
    if (!enemyDebug.hidden) {
      const presence = enemy.presence;
      const line = `敵人 ${presence.total} · 渲染 ${remnant?.rendered ?? 0} · 活躍 ${presence.active} · 休眠 ${presence.sleeping} · ${Math.round(fps)} FPS`;
      if (enemyDebug.textContent !== line) enemyDebug.textContent = line;
    }
    if (!preview) audio.footsteps(player, game.action.name);
    drawMinimap(player.u);
    paintItems();
    view.render(dt);
  });
  // Handy when tuning from the console.
  window.__descent = {
    player,
    upgrades,
    items,
    action: game.action,
    get enemy() { return encounter?.state; },
    camera: cameraRig.camera,
    renderer: view.renderer,
    scene: view.scene,
    PATH,
    CFG: DUNGEON,
  };

  hud.ready();
}
