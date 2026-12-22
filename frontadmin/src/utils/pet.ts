/**
 * 学习助手的“养成”状态：饱食、心情、成长值、零食
 *   零食靠学习获得（每完成一个任务 +1，每天再送 2 个），用来喂助手；陪它玩、摸摸头会让它开心
 *   完成任务的零食只由孩子端（web/ 的小书屋）按“今天完成数比上次记下的多了几个”发，记录放在 tasks 里跟着同步，换设备也不会重复发
 *   饱食和心情会随时间慢慢下降，但助手不会生病或离开——只是会说“肚子饿了”，提醒孩子去完成任务
 *   存储：以浏览器本地为主（打开就有、断网也能玩），每次改动后几秒在后台同步到服务器；
 *   换了设备 / 清了缓存，打开时和服务器比一比最后改动时间（updated），谁新用谁
 */
import { getTutorPet, saveTutorPet } from '@/api/ai';

export interface PetState {
  /** 饱食 0~100 */
  satiety: number;
  /** 心情 0~100 */
  joy: number;
  /** 成长值（累计） */
  exp: number;
  /** 手里的零食 */
  snacks: number;
  ts: number;
  day: string;
  /** 穿戴的装扮：每个位置一件 */
  outfit: Partial<Record<OutfitSlot, string>>;
  /** 今天玩小游戏得过几次奖励（每天前 5 次有） */
  games: number;
  /** 最后一次被孩子改动的时间（毫秒）；时间流逝造成的变化不算 */
  updated?: number;
  /** 完成任务的零食已经发到哪了：哪天、那天已奖励过的完成数（孩子端用） */
  tasks?: { day: string; done: number };
  /** 已经以插画样子见过孩子、说过“还是我”的形象（孩子端书屋，插画助手） */
  met?: string[];
}

/** 装扮：帽子、眼镜、围巾、手里拿的；随等级解锁 */
export type OutfitSlot = 'hat' | 'glasses' | 'neck' | 'hand';
export const OUTFIT_SLOTS: { slot: OutfitSlot; label: string }[] = [
  { slot: 'hat', label: '头上' },
  { slot: 'glasses', label: '眼镜' },
  { slot: 'neck', label: '脖子' },
  { slot: 'hand', label: '手里' },
];
export interface OutfitItem {
  key: string;
  slot: OutfitSlot;
  emoji: string;
  name: string;
  /** 几级解锁 */
  level: number;
}
export const OUTFITS: OutfitItem[] = [
  { key: 'bow', slot: 'hat', emoji: '🎀', name: '蝴蝶结', level: 1 },
  { key: 'cap', slot: 'hat', emoji: '🧢', name: '鸭舌帽', level: 1 },
  { key: 'flower', slot: 'hat', emoji: '🌸', name: '小花', level: 2 },
  { key: 'tophat', slot: 'hat', emoji: '🎩', name: '礼帽', level: 3 },
  { key: 'grad', slot: 'hat', emoji: '🎓', name: '博士帽', level: 5 },
  { key: 'crown', slot: 'hat', emoji: '👑', name: '皇冠', level: 7 },
  { key: 'glasses', slot: 'glasses', emoji: '👓', name: '眼镜', level: 2 },
  { key: 'shades', slot: 'glasses', emoji: '🕶️', name: '墨镜', level: 4 },
  { key: 'scarf', slot: 'neck', emoji: '🧣', name: '围巾', level: 1 },
  { key: 'tie', slot: 'neck', emoji: '👔', name: '领带', level: 3 },
  { key: 'medal', slot: 'neck', emoji: '🏅', name: '奖牌', level: 6 },
  { key: 'balloon', slot: 'hand', emoji: '🎈', name: '气球', level: 1 },
  { key: 'lolly', slot: 'hand', emoji: '🍭', name: '棒棒糖', level: 2 },
  { key: 'book', slot: 'hand', emoji: '📚', name: '书', level: 3 },
  { key: 'flag', slot: 'hand', emoji: '🚩', name: '小旗', level: 4 },
  { key: 'scope', slot: 'hand', emoji: '🔭', name: '望远镜', level: 6 },
];
/** 升到这一级新解锁的装扮 */
export const unlockedAt = (level: number) => OUTFITS.filter((o) => o.level === level);
export const MAX_GAME_REWARDS = 5;

const KEY = 'STUDYBRIDGES_PET_';
export const MAX_SNACKS = 9;
const today = () => new Date().toLocaleDateString('sv');
const clamp = (n: number, min = 0, max = 100) => Math.min(max, Math.max(min, n));

/** 时间流逝：每小时饱食 -5（不低于 30，2026-12-21 验收 S10：不靠“饿肚子”催孩子）、心情 -3（不低于 20）；新的一天送 2 个零食 */
export const SATIETY_FLOOR = 30;
export function tickPet(s: PetState): PetState {
  const hours = (Date.now() - s.ts) / 3600000;
  if (hours > 0.02) {
    s.satiety = clamp(s.satiety - hours * 5, Math.min(SATIETY_FLOOR, s.satiety));
    s.joy = clamp(s.joy - hours * 3, 20);
    s.ts = Date.now();
  }
  if (s.day !== today()) {
    s.day = today();
    s.snacks = Math.min(MAX_SNACKS, s.snacks + 2);
    s.games = 0;
  }
  return s;
}

export function loadPet(id: number): PetState {
  let raw: Partial<PetState> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY + id) || '{}');
  } catch {
    /* 忽略 */
  }
  return normalize(raw);
}
const writeLocal = (id: number, s: PetState) => {
  try {
    localStorage.setItem(KEY + id, JSON.stringify(s));
  } catch {
    /* 隐私模式下忽略 */
  }
};
/** 孩子改了状态：马上存本地，几秒后同步到服务器 */
export function savePet(id: number, s: PetState) {
  s.updated = Date.now();
  writeLocal(id, s);
  schedulePush(id, s);
}

// ---------------------------------------------------------------- 后台同步
const DIRTY = 'STUDYBRIDGES_PET_DIRTY_';
const PUSH_DELAY = 3000;
const pushTimers = new Map<number, number>();
const setDirty = (id: number, on: boolean) => {
  try {
    if (on) localStorage.setItem(DIRTY + id, '1');
    else localStorage.removeItem(DIRTY + id);
  } catch {
    /* 忽略 */
  }
};
const isDirty = (id: number) => {
  try {
    return localStorage.getItem(DIRTY + id) === '1';
  } catch {
    return false;
  }
};
/** 连着改（喂食、摸头一下点好几次）只在停下来 3 秒后传一次 */
function schedulePush(id: number, s: PetState) {
  if (!id) return;
  setDirty(id, true);
  clearTimeout(pushTimers.get(id));
  pushTimers.set(id, window.setTimeout(() => void pushPet(id, { ...s, outfit: { ...s.outfit } }), PUSH_DELAY));
}
/** 把本地这份传上去；传失败就留着“待同步”记号，下次打开或联网时再传 */
async function pushPet(id: number, s: PetState): Promise<PetState | null> {
  pushTimers.delete(id);
  try {
    const r = await saveTutorPet(id, s, s.updated ?? Date.now());
    setDirty(id, false);
    // 别的设备刚改过、比这份新：用服务器上的
    if (!r.applied && r.state) {
      const next = normalize({ ...r.state, updated: r.updated });
      writeLocal(id, next);
      return next;
    }
  } catch {
    /* 断网 / 服务器出错：保持待同步 */
  }
  return null;
}
const normalize = (raw: Partial<PetState>): PetState => {
  const s: PetState = { satiety: 70, joy: 70, exp: 0, snacks: 2, ts: Date.now(), day: today(), outfit: {}, games: 0, ...raw };
  if (!s.outfit || typeof s.outfit !== 'object') s.outfit = {};
  return tickPet(s);
};
/**
 * 打开时和服务器对一下：服务器的更新就用服务器的（返回新状态），本地的更新或还没传上去就把本地的传上去
 *   本地什么都没有（换了设备 / 清了缓存）时一定用服务器的
 */
export async function syncPet(id: number): Promise<PetState | null> {
  if (!id) return null;
  let hasLocal = false;
  try {
    hasLocal = localStorage.getItem(KEY + id) !== null;
  } catch {
    /* 忽略 */
  }
  const local = loadPet(id);
  let remote: { state: PetState | null; updated: number };
  try {
    remote = await getTutorPet(id);
  } catch {
    return null;
  }
  const lu = hasLocal ? (local.updated ?? 0) : -1;
  if (remote.state && remote.updated > lu) {
    const next = normalize({ ...remote.state, updated: remote.updated });
    writeLocal(id, next);
    setDirty(id, false);
    return next;
  }
  // 服务器上还没有（比如这次更新之前只存在本地的）也传上去
  if (hasLocal && (isDirty(id) || !remote.state || lu > remote.updated)) return pushPet(id, { ...local, updated: local.updated ?? Date.now() });
  return null;
}
/** 页面关掉 / 切走前，把还在等的同步立刻发出去 */
export function flushPets() {
  for (const [id, t] of pushTimers) {
    clearTimeout(t);
    void pushPet(id, loadPet(id));
  }
}

/** 等级：升到下一级需要 20 + 等级 × 10 成长值 */
export function levelOf(exp: number) {
  let level = 1;
  let need = 30;
  let cur = exp;
  while (cur >= need) {
    cur -= need;
    level++;
    need = 20 + level * 10;
  }
  return { level, cur, need };
}
const TITLES = ['小小芽', '好奇宝宝', '小探索家', '小学者', '智多星', '星际旅人'];
export const petTitle = (level: number) => TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 2))];

export const FOODS = ['🍎', '🍪', '🍓', '🍌', '🥕', '🍰'];
export const TOYS = ['🎾', '⚽', '🪀', '🎈'];

/** 喂食：+25 饱食、+5 心情、+3 成长；太饱（≥ 95）不吃 */
export const feedPet = (s: PetState) => {
  s.snacks--;
  s.satiety = clamp(s.satiety + 25);
  s.joy = clamp(s.joy + 5);
  s.exp += 3;
};
/** 玩耍：+15 心情、-4 饱食、+2 成长 */
export const playPet = (s: PetState) => {
  s.joy = clamp(s.joy + 15);
  s.satiety = clamp(s.satiety - 4, Math.min(SATIETY_FLOOR, s.satiety));
  s.exp += 2;
};
/** 摸头：+3 心情 */
export const patPet = (s: PetState) => {
  s.joy = clamp(s.joy + 3);
};
/** 孩子完成任务：零食 +1、心情 +10、成长 +5 */
export const rewardPet = (s: PetState) => {
  s.snacks = Math.min(MAX_SNACKS, s.snacks + 1);
  s.joy = clamp(s.joy + 10);
  s.exp += 5;
};
/** 玩小游戏（猜拳、猜谜）：每天前 5 次 +6 心情、+2 成长，之后只是玩 */
export const gamePet = (s: PetState) => {
  if (s.games >= MAX_GAME_REWARDS) return false;
  s.games++;
  s.joy = clamp(s.joy + 6);
  s.exp += 2;
  return true;
};
/** 穿上 / 脱下一件装扮（再点一次同一件就是脱下） */
export const wearPet = (s: PetState, item: OutfitItem) => {
  s.outfit = { ...s.outfit, [item.slot]: s.outfit[item.slot] === item.key ? '' : item.key };
};
