import { MOVEMENT, PROGRESSION } from '../config.js';
import { advanceFloor } from './floor.js';
import { movePlayer } from './movement.js';

export function createGame() {
  const player = { u: MOVEMENT.start, speed: 0, floor: PROGRESSION.firstFloor, stride: 0 };

  function update(axis, dt) {
    movePlayer(player, axis, dt);
    advanceFloor(player);
  }

  return { player, update };
}
