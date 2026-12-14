const labels = {
  languageName: ['繁體中文', 'English'], switchLanguage: ['切換為英文', 'Switch to Traditional Chinese'],
  loading: ['載入中…', 'Loading…'],
  start: ['開始冒險', 'Start adventure'], continueRun: ['繼續冒險', 'Continue'],
  paused: ['暫停', 'Paused'], resume: ['繼續', 'Resume'], retry: ['再戰一次', 'Try again'],
  clearProgress: ['清除進度', 'Reset progress'], resetTitle: ['清除進度？', 'Reset progress?'],
  resetDescription: ['本局、最深紀錄和教學進度將永久清除。設定會保留。',
    'This permanently erases your run, best floor and tutorial progress. Your settings stay the same.'],
  erase: ['確認清除', 'Erase'], cancel: ['取消', 'Cancel'], clearing: ['清除中…', 'Resetting…'],
  resetUnavailable: ['無法確認存檔狀態，請重新載入遊戲。', 'Save status unknown. Reload the game to check.'],
  resetFailed: ['清除失敗，請稍後再試。', 'Could not reset progress. Try again later.'],
  fallen: ['冒險結束', 'You fell'], best: ['最深紀錄', 'Deepest floor'], record: ['突破紀錄', 'New record'],
  time: ['存活', 'Survived'], kills: ['擊殺', 'Kills'], pause: ['暫停', 'Pause'],
  choice: ['地城祝福', 'Blessings'], pick: ['三選一', 'Choose one'], health: ['生命', 'Health'],
  move: ['上滑前進', 'Swipe up to move'], drag: ['向上拖曳或按 W', 'Drag up or hold W'],
  moveAgain: ['上滑繼續', 'Swipe up to continue'], guardMouse: ['按住右鍵或 K 防禦', 'Hold right-click or K to block'],
  attack: ['輕點出劍', 'Tap to strike'], click: ['點擊或按 J 出劍', 'Click or press J to strike'],
  guard: ['按住防禦', 'Hold to block'], roll: ['快下滑翻滾', 'Swipe down to roll'],
  parry: ['招架', 'Parried'], counter: ['輕點反擊', 'Tap to counter'], counterMouse: ['點擊反擊', 'Click to counter'],
  useHerb: ['草藥 +30% 生命', 'Herb +30% HP'], useRage: ['憤怒 +50% 傷害 · 20s', 'Rage +50% · 20s'],
  timeParry: ['防禦中橫滑招架', 'Block and swipe sideways to parry'],
  keyParry: ['F 招架', 'F to parry'], padParry: ['Y 招架', 'Y to parry'],
  keyJump: ['E 跳劈破防', 'E to break guard'], padJump: ['RT 跳劈破防', 'RT to break guard'],
  break: ['按住上滑破防', 'Hold and swipe up to break guard'],
  herb: ['草藥', 'Herb'], rage: ['憤怒藥水', 'Rage'], items: ['補給', 'Supplies'],
  sound: ['音效', 'Sound'], motion: ['減少動態', 'Reduce motion'], perspective: ['視角', 'View'],
  first: ['第一人稱', 'First person'], third: ['第三人稱', 'Third person'],
  on: ['開', 'On'], off: ['關', 'Off'], lang: ['語言', 'Language'], help: ['操作', 'Controls'],
  skeleton: ['骷髏', 'Skeleton'], berserker: ['狂骨', 'Berserker'], guardEnemy: ['鐵衛', 'Sentinel'],
  heavy: ['重甲衛士', 'Ironclad'], elite: ['骸骨騎士', 'Death knight'], boss: ['地城守門者', 'Gatekeeper'],
  ambush: ['伏擊', 'Ambush'], blessing: ['聖泉', 'Sanctuary'], treasure: ['藏寶室', 'Vault'],
  chest: ['寶箱', 'Treasure'], block: ['格擋', 'Blocked'], dodge: ['閃避', 'Dodged'],
  phase: ['狂怒', 'Enraged'], crit: ['暴擊', 'Critical'], again: ['重新載入', 'Reload'],
  fail: ['無法載入地城，請確認 WebGL 2 已開啟。', 'Could not load the dungeon. Check WebGL 2 support.'],
  combo: ['連擊', 'Chain'], heal: ['恢復', 'Heal'],
  movePad: ['左搖桿向上', 'Left stick up'], attackPad: ['A 出劍', 'A to strike'],
  guardPad: ['按住 X 防禦', 'Hold X to block'], rollPad: ['B 翻滾', 'B to roll'],
  advance: ['前進 / 後退', 'Advance / retreat'], strike: ['攻擊 / 連擊', 'Strike / chain'],
  swipe: ['斜斬', 'Side cut'], leap: ['跳劈破防', 'Jump strike'], avoid: ['後滾', 'Roll'],
  deflect: ['招架', 'Parry'], shield: ['防禦', 'Block'], consume: ['使用道具', 'Use supplies'],
  updown: ['上下拖曳', 'Drag up / down'], tap: ['輕點', 'Tap'], hold: ['按住', 'Hold'],
  sideways: ['左右滑', 'Swipe sideways'], downward: ['快下滑', 'Swipe down'],
  high: ['按住再上滑', 'Hold + swipe up'], sidewaysHold: ['按住再橫滑', 'Hold + swipe across'],
  slots: ['點道具', 'Tap an item'], keyMouse: ['滑鼠可用相同手勢。右鍵防禦。', 'Use the same gestures with a mouse. Right-click to block.'],
  fast: ['上滑自動疾行，遇敵停下。招架或後滾後輕點反擊。', 'Flick up to run to the next foe. Tap after a parry or roll to counter.'],
};

const perks = {
  damage: ['磨刃', 'Honed edge', '所有攻擊傷害', 'All strike damage'],
  attackSpeed: ['迅擊', 'Quick draw', '加快出招與收招', 'Faster swings and recovery'],
  maxHp: ['鐵心', 'Iron heart', '增加生命上限並補回等量生命', 'Gain 1 max HP and heal 1 HP'],
  moveSpeed: ['疾風', 'Tailwind', '加快移動', 'Faster movement'],
  rollSpeed: ['影步', 'Shadow step', '後滾更快，提早反擊', 'Roll faster and counter sooner'],
  crit: ['破綻', 'Weak spot', '機率造成 1.5 倍傷害', 'Chance to deal 1.5× damage'],
  lifesteal: ['汲魂', 'Soul drain', '擊殺時機率恢復 1 生命', 'Chance to heal 1 HP on a kill'],
  lastStand: ['背水一戰', 'Last stand', '生命剩 35% 以下時增傷', 'Extra damage at 35% HP or less'],
  riposte: ['鏡刃', 'Mirror blade', '招架後反擊增傷', 'Stronger counters after parrying'],
  reaper: ['連斬', 'Reaper', '第二段起連擊增傷', 'More damage after the first hit'],
};

export function words(language) {
  const index = language === 'zh-Hant' ? 0 : 1;
  const t = id => labels[id]?.[index] ?? '';
  t.perk = id => [perks[id][index], perks[id][index + 2]];
  t.english = Boolean(index);
  return t;
}
