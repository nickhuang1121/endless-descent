export const DUNGEON = {
  S: 48,            // side of each loop (centre line)
  RC: 7,            // corner radius
  W: 5,             // corridor width
  HC: 5.4,          // corridor height
  STAIR_RUN: 12,    // horizontal length of a staircase
  STAIR_RISE: 7,    // height between two floors
  STEPS: 28,
  STAIR_W: 3,       // stair tunnel width
  STAIR_H: 3.2,     // stair tunnel clear height
  PILLAR_W: 0.9,    // pillar size along the corridor
  PILLAR_D: 0.55,   // how far pillars stick out of the wall
  SPRING: 2.6,      // height where arches start
  BAY: 5.5,         // target distance between pillars
};

export const MOVEMENT = {
  start: 1.5,
  min: 1.2, // the way back up is sealed
  forwardSpeed: 2.25,
  backwardSpeed: 1.55,
  stairFactor: 0.72,
  acceleration: 9,
  stopSpeed: 0.01,
};

export const PROGRESSION = {
  firstFloor: 1,
  stairTransitionFraction: 0.5,
};

export const CAMERA = {
  eyeHeight: 1.65,
  lookAhead: 3.2,
  lookDown: 0.12,
  turnSmoothing: 7,
  strideLength: 0.8,
  bob: 0.045,
  rollDip: 0.16,
  sway: 0.025,
  minVerticalFov: 62,
  maxVerticalFov: 86,
  horizontalHalfFov: 46,
  near: 0.08,
  far: 160,
  thirdDistance: 3.05,
  thirdHeight: 2.03,
  thirdPivotHeight: 1.1,
  thirdLookAhead: 1.15,
  thirdLookHeight: 1.24,
  shoulderOffset: 0.26,
  switchSmoothing: 8,
  boomRecovery: 5,
  collisionRadius: 0.2,
  collisionCell: 0.2,
  fullBodyClearance: 0.55,
};

export const DISPLAY = {
  maxPixelRatio: 2,
  touchTextureSize: 512,
  desktopTextureSize: 1024,
  exposure: 1.0,
  orientationDelayMs: 200,
  loadingPaintDelayMs: 30,
  floorToastMs: 2200,
};

export const MINIMAP = {
  sampleDistance: 1.5,
  redrawDistance: 0.3,
  scale: 0.44,
  padding: 4,
};

export const INPUT = {
  holdMs: 300,
  tapSlopPx: 12,
  dragPx: 16,
  fullDragPx: 68,
  rollPx: 56,
  rollWindowMs: 170,
  rollSpeedPxMs: 0.65,
  verticalBias: 1.2,
};

export const MAX_FRAME_SECONDS = 0.05;

export const CHARACTER = {
  actionBlendSeconds: 0.13,
  forwardGaitSpeed: 1.57,
  backwardGaitSpeed: 1.15,
  maxGaitRate: 1.65,
  rollFramingLift: 0.14,
  sleeveDrop: 0.58,
  sleevePullback: 0.34,
  firstPersonOffset: { x: 0.14, y: -0.06, z: 0.72 },
};
