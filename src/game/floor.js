import { DUNGEON, PROGRESSION } from '../config.js';
import { PATH } from './path.js';

const transitionAt = PATH.FLOOR_LEN + DUNGEON.STAIR_RUN * PROGRESSION.stairTransitionFraction;

export function isOnStair(u) {
  return u < DUNGEON.STAIR_RUN || u > PATH.FLOOR_LEN;
}

export function advanceFloor(player) {
  // The exit stair overlaps a shifted copy of the next entry stair.
  // Keep the overshoot so the player lands at the matching point on that copy.
  if (player.u >= transitionAt) {
    player.u -= PATH.FLOOR_LEN;
    player.floor++;
  }
}
