// Seconds in the baked 30 FPS clips. The standalone first attack includes
// recovery; a second tap branches out at the end of the Stage1 segment.
export const ACTION = {
  attackSeconds: 38 / 30,
  comboJoinSeconds: 21 / 30,
  comboLeadSeconds: 0.2,
  comboGraceSeconds: 0.13,
  comboSeconds: 44 / 30,
  finisherJoinSeconds: 41 / 30,
  finisherSeconds: 46 / 30,
  rollSeconds: 36 / 30,
  rollDistance: 4.67,
  walkThreshold: 0.06,
};

// Normalized backwards displacement sampled at 30 FPS from Roll_Bw_RM.
// The visual clip has the corresponding planar root translation removed.
export const ROLL_CURVE = [
  0, 0.00266, 0.00927, 0.01774, 0.02599, 0.03193, 0.03486, 0.03938, 0.05125,
  0.07615, 0.11843, 0.17568, 0.24323, 0.31636, 0.39074, 0.46302, 0.53158,
  0.59504, 0.65197, 0.70089, 0.74082, 0.77271, 0.79792, 0.81761, 0.83273,
  0.84409, 0.85269, 0.86036, 0.86916, 0.88121, 0.89866, 0.92255, 0.94934,
  0.97434, 0.99280, 1, 1,
];
