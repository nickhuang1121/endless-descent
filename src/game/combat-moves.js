export const PLAYER_REACTIONS = { Hit: 'RM/Hit_Bw', GuardHit: 'RM/Defense_Hit_Bw' };

// Active and recovery windows are seconds on the shipped 30 Hz clips.
// Planar travel is authored for the dungeon path; the library has XZ motion removed.
export function combatMoves(settings) {
  const clips = settings.clipDurations ?? {};
  const moves = {};
  function add(name, label, clip, active, options = {}) {
    const duration = clips[clip];
    if (!duration || (options.back && !clips[options.back])) return;
    moves[name] = { label, clip, active, ...options,
      duration: duration - (options.offset ?? 0) + (clips[options.back] ?? 0) };
  }
  add('Hit', '受擊', PLAYER_REACTIONS.Hit);
  // Reserved for unblockable attacks. An ordinary block holds the guard pose.
  add('GuardHit', '防禦受擊', PLAYER_REACTIONS.GuardHit);
  moves.Attack = { label: '直落斬', duration: settings.attackSeconds, active: [0.29, 0.44],
    join: settings.comboJoinSeconds, next: 'Combo', number: 2 };
  moves.Combo = { label: '連環斬', duration: settings.comboSeconds, active: [0.31, 0.46],
    join: settings.finisherJoinSeconds, next: 'Finisher', number: 3 };
  moves.Finisher = { label: '突刺收式', duration: settings.finisherSeconds, active: [0.24, 0.43] };
  add('LeftCut', '左斜斬', 'IP/Attack9_Stage1', [0.39, 0.55], {
    join: clips['IP/Attack9_Stage1'], back: 'IP/Attack9_Stage1_Back', next: 'LeftReturn', opposite: 'RightCut', number: 2,
    guardAt: 0.8, travel: [0.14, 0.52, 0.48],
  });
  add('LeftReturn', '折返斬', 'IP/Attack9_Stage2', [0.19, 0.34], { guardAt: 0.52 });
  add('RightCut', '右斜斬', 'IP/Attack5_Stage1', [0.36, 0.52], {
    join: clips['IP/Attack5_Stage1'], back: 'IP/Attack5_Stage1_Back', next: 'RightReturn', opposite: 'LeftCut', number: 2,
    guardAt: 0.55,
  });
  add('RightReturn', '回身橫斬', 'IP/Attack5_Stage2', [0.25, 0.4], {
    join: clips['IP/Attack5_Stage2'], back: 'IP/Attack5_Stage2_Back', next: 'RightFinish', number: 3,
    guardAt: 0.52,
  });
  // Attack9's native second swing takes the weapon across to the right.
  add('RightCrossCut', '右斜斬', 'IP/Attack9_Stage2', [0.19, 0.34], {
    join: 0.34, opposite: 'LeftCut', guardAt: 0.52,
  });
  add('RightFinish', '旋斬收式', 'IP/Attack5_Stage3', [0.12, 0.27], { guardAt: 0.6 });
  add('DashCut', '衝步橫掃', 'RM/DashAttack', [0.39, 0.56], { travel: [0.06, 0.5, 2.15] });
  add('JumpCut', '騰空落斬', 'RM/JumpAttack', [0.39, 0.55], { travel: [0.08, 0.51, 1.05] });
  add('RollCut', '起身掃斬', 'RM/RollAttack', [0.11, 0.26], { offset: 0.6, travel: [0.02, 0.24, 0.55] });
  add('Parry', '架劍還擊', 'RM/ParryAttack', [0.30, 0.46]);
  add('Riposte', '截擊', 'RM/ParryAttack_AttackOnly', [0.07, 0.21]);
  if (clips['RM/Parry_Start'] && moves.Riposte) {
    moves.Deflect = { label: '招架成功', clip: 'RM/Parry_Start',
      offset: clips['RM/Parry_Start'], duration: 0.55 };
  }
  return moves;
}

export function travelAt(time, [start, end, distance]) {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return distance * t * t * (3 - 2 * t);
}
