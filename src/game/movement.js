import { MOVEMENT } from '../config.js?v=v3-run';
import { isOnStair } from './floor.js';

export function movePlayer(player, axis, dt, runAmount = 0, moveRate = 1) {
  const stairFactor = isOnStair(player.u) ? MOVEMENT.stairFactor : 1;
  const forwardSpeed = (MOVEMENT.forwardSpeed + runAmount * (MOVEMENT.runSpeed - MOVEMENT.forwardSpeed)) * moveRate;
  const target = axis * (axis > 0 ? forwardSpeed : MOVEMENT.backwardSpeed * moveRate) * stairFactor;
  player.speed += (target - player.speed) * (1 - Math.exp(-dt * MOVEMENT.acceleration));
  if (Math.abs(player.speed) < MOVEMENT.stopSpeed && axis === 0) player.speed = 0;

  const before = player.u;
  player.u = Math.max(MOVEMENT.min, player.u + player.speed * dt);
  // Measure distance before the floor wraps, so the camera's stride stays continuous.
  player.stride += Math.abs(player.u - before);
}
