import type { StoryCategory, StoryEra, StoryQuestionKind, StoryRegion } from '@/api/story';

export const STORY_CATEGORIES: Record<StoryCategory, { label: string; emoji: string; color: string; bg: string }> = {
  shanhai: { label: '山海经', emoji: '🐉', color: '#2b8a3e', bg: 'linear-gradient(135deg, #d3f9d8, #96f2d7)' },
  myth: { label: '神话传说', emoji: '🌈', color: '#5f3dc4', bg: 'linear-gradient(135deg, #e5dbff, #d0bfff)' },
  history: { label: '历史故事', emoji: '🏯', color: '#c2410c', bg: 'linear-gradient(135deg, #ffe8cc, #ffc9a3)' },
  idiom: { label: '成语故事', emoji: '📜', color: '#1864ab', bg: 'linear-gradient(135deg, #d0ebff, #a5d8ff)' },
  fable: { label: '寓言故事', emoji: '🦊', color: '#a61e4d', bg: 'linear-gradient(135deg, #ffdeeb, #fcc2d7)' },
};
export const storyCategoryOptions = Object.entries(STORY_CATEGORIES).map(([value, c]) => ({ label: `${c.emoji} ${c.label}`, value }));

export const STORY_REGIONS: Record<StoryRegion, { label: string; emoji: string; color: string }> = {
  cn: { label: '中国', emoji: '🏮', color: '#c92a2a' },
  world: { label: '世界', emoji: '🌍', color: '#1971c2' },
};
export const storyRegionOptions = Object.entries(STORY_REGIONS).map(([value, r]) => ({ label: `${r.emoji} ${r.label}`, value }));

export interface EraSide {
  /** 这个时期在中国 / 世界叫什么 */
  name: string;
  /** 给孩子看的一句话：这个时期发生了什么 */
  fact: string;
}

export interface StoryEraInfo {
  key: StoryEra;
  emoji: string;
  /** 时间范围（展示用） */
  range: string;
  cn: EraSide;
  world: EraSide;
}

/**
 * 时间长河：同一行是同一时期，左边中国、右边世界，方便孩子对照“同一时间，世界的另一边在发生什么”。
 * 时期边界只是大致划分，故事归到哪个时期由 era 字段决定。
 */
export const STORY_ERAS: StoryEraInfo[] = [
  {
    key: 'legend',
    emoji: '🌌',
    range: '神话时代',
    cn: { name: '远古神话', fact: '盘古开天、女娲补天、《山海经》里的异兽，都是祖先想象出来的世界。《山海经》大约写成于战国到汉代。' },
    world: { name: '各民族的神话', fact: '古希腊人说众神住在奥林匹斯山上，北欧人讲雷神托尔的故事——每个民族都用神话解释天地万物。' },
  },
  {
    key: 'early',
    emoji: '🏺',
    range: '约前 3000 – 前 771 年',
    cn: { name: '夏 · 商 · 西周', fact: '大约公元前 2070 年出现了夏朝；商朝人把文字刻在龟甲和兽骨上，叫甲骨文，是我们能读懂的最早的汉字之一。' },
    world: { name: '古埃及 · 两河流域', fact: '古埃及人建起了金字塔，两河流域的苏美尔人发明了楔形文字，刻在泥板上。' },
  },
  {
    key: 'axial',
    emoji: '🎋',
    range: '前 770 – 前 221 年',
    cn: { name: '春秋战国', fact: '孔子、老子、孟子、韩非子……诸子百家争着讲道理，很多成语和寓言就出自这个时候。' },
    world: { name: '古希腊', fact: '苏格拉底、柏拉图在雅典讨论问题，伊索讲寓言，阿基米德研究浮力和杠杆。' },
  },
  {
    key: 'empire',
    emoji: '🏛️',
    range: '前 221 – 约公元 200 年',
    cn: { name: '秦 · 汉', fact: '秦始皇统一了文字和度量衡；汉朝开辟丝绸之路，蔡伦改进了造纸术，张衡造出了地动仪。' },
    world: { name: '古罗马', fact: '罗马人修了四通八达的大路，所以有“条条大路通罗马”的说法。丝绸之路把汉朝和罗马连了起来。' },
  },
  {
    key: 'division',
    emoji: '⚔️',
    range: '约 200 – 589 年',
    cn: { name: '三国 · 两晋 · 南北朝', fact: '东汉末年群雄并起，后来魏、蜀、吴三国鼎立，之后南北分裂了好几百年；祖冲之把圆周率算到了小数点后第七位。' },
    world: { name: '罗马帝国分裂', fact: '罗马帝国分成东西两半，公元 476 年西罗马帝国灭亡，欧洲慢慢进入中世纪。' },
  },
  {
    key: 'tang',
    emoji: '🏮',
    range: '581 – 960 年',
    cn: { name: '隋 · 唐 · 五代', fact: '隋朝开凿了大运河；唐朝的长安是当时世界上最大的城市之一，李白、杜甫写下了许多好诗。' },
    world: { name: '中世纪早期', fact: '欧洲分成许多王国；阿拉伯学者翻译、保存了大量古希腊的书，后来又传回了欧洲。' },
  },
  {
    key: 'song',
    emoji: '🧭',
    range: '960 – 1368 年',
    cn: { name: '宋 · 元', fact: '活字印刷、指南针、火药在宋朝得到改进和广泛使用；元朝时，《马可·波罗游记》让欧洲人对中国充满好奇。' },
    world: { name: '中世纪盛期', fact: '欧洲盖起了高高的大教堂，巴黎、牛津等最早的一批大学陆续出现。' },
  },
  {
    key: 'ming',
    emoji: '⛵',
    range: '1368 – 1840 年',
    cn: { name: '明 · 清', fact: '郑和七下西洋；今天看到的长城大多是明朝修的，北京的故宫也是明朝建的。' },
    world: { name: '文艺复兴 · 大航海', fact: '达·芬奇画出《蒙娜丽莎》，哥伦布横渡大西洋，伽利略、牛顿用实验和数学研究大自然。' },
  },
  {
    key: 'modern',
    emoji: '🚂',
    range: '1840 年 – 今天',
    cn: { name: '近现代', fact: '中国经历了艰难的岁月，许多人为国家奋斗：詹天佑修铁路，后来又有了新中国、高铁和载人航天。' },
    world: { name: '工业革命与现代', fact: '蒸汽机、电灯、飞机、电脑接连出现，世界变化得越来越快。' },
  },
];
export const ERA_MAP = Object.fromEntries(STORY_ERAS.map((e) => [e.key, e])) as Record<StoryEra, StoryEraInfo>;
export const storyEraOptions = STORY_ERAS.map((e) => ({ label: `${e.emoji} ${e.cn.name} / ${e.world.name}（${e.range}）`, value: e.key }));
/** 时期在中国或世界那条线上的名字 */
export const eraName = (era: StoryEra, region: StoryRegion) => ERA_MAP[era]?.[region].name ?? '';

/** 时间轴排序：先按时期，再按年份（神话没有年份排最前） */
export const byTimeline = <T extends { era: StoryEra; year: number | null; id: number }>(a: T, b: T) =>
  STORY_ERAS.findIndex((e) => e.key === a.era) - STORY_ERAS.findIndex((e) => e.key === b.era) || (a.year ?? -99999) - (b.year ?? -99999) || a.id - b.id;

/** 年份写法：-250 → 公元前 250 年 */
export const yearText = (y: number | null) => (y === null ? '' : y < 0 ? `公元前 ${-y} 年` : `公元 ${y} 年`);

/** 对照年表的色带：[名称, 开始年, 结束年, 所属时期]（显示时下一段的开始即上一段的结束） */
export type Period = [string, number, number, StoryEra];
export const CN_PERIODS: Period[] = [
  ['传说时代', -3000, -2070, 'legend'],
  ['夏', -2070, -1600, 'early'],
  ['商', -1600, -1046, 'early'],
  ['西周', -1046, -770, 'early'],
  ['春秋', -770, -475, 'axial'],
  ['战国', -475, -221, 'axial'],
  ['秦', -221, -202, 'empire'],
  ['西汉', -202, 25, 'empire'],
  ['东汉', 25, 220, 'empire'],
  ['三国', 220, 266, 'division'],
  ['晋', 266, 420, 'division'],
  ['南北朝', 420, 581, 'division'],
  ['隋', 581, 618, 'tang'],
  ['唐', 618, 907, 'tang'],
  ['五代', 907, 960, 'tang'],
  ['宋', 960, 1271, 'song'],
  ['元', 1271, 1368, 'song'],
  ['明', 1368, 1644, 'ming'],
  ['清', 1644, 1912, 'ming'],
  ['民国', 1912, 1949, 'modern'],
  ['新中国', 1949, 2026, 'modern'],
];
export const WORLD_PERIODS: Period[] = [
  ['古埃及 · 两河流域', -3000, -800, 'early'],
  ['古希腊', -800, -146, 'axial'],
  ['古罗马', -146, 476, 'empire'],
  ['中世纪', 476, 1453, 'tang'],
  ['文艺复兴 · 大航海', 1453, 1650, 'ming'],
  ['科学革命 · 启蒙', 1650, 1760, 'ming'],
  ['工业革命', 1760, 1914, 'modern'],
  ['现代', 1914, 2026, 'modern'],
];
/**
 * 分段比例尺：越早的年代压缩得越多，否则近两千年会挤成一小条。
 * [年份, 位置 0~1]
 */
const SCALE: [number, number][] = [
  [-3000, 0],
  [-1000, 0.18],
  [0, 0.4],
  [1000, 0.63],
  [1500, 0.79],
  [2026, 1],
];
export const yearPos = (y: number) => {
  if (y <= SCALE[0][0]) return 0;
  for (let i = 1; i < SCALE.length; i++) {
    const [y1, p1] = SCALE[i];
    const [y0, p0] = SCALE[i - 1];
    if (y <= y1) return p0 + ((y - y0) / (y1 - y0)) * (p1 - p0);
  }
  return 1;
};
export const YEAR_TICKS = [-3000, -2000, -1000, -500, 0, 500, 1000, 1500, 1800, 2000];
export const tickText = (y: number) => (y < 0 ? `前${-y}` : y === 0 ? '公元元年' : `${y}`);

/** 神话时代在时间轴上用这个年份表示（比最早刻度还早） */
export const MYTH_YEAR = -9999;
/** 各时期的开始年份，用于“拖到某一年 → 属于哪个时期” */
const ERA_START: [StoryEra, number][] = [
  ['early', -3000],
  ['axial', -770],
  ['empire', -221],
  // 东汉末年群雄并起（曹操、赤壁之战）习惯上归入三国故事
  ['division', 200],
  ['tang', 581],
  ['song', 960],
  ['ming', 1368],
  ['modern', 1840],
];
export const eraOfYear = (y: number): StoryEra => {
  if (y < -3000) return 'legend';
  let era: StoryEra = 'early';
  for (const [k, start] of ERA_START) if (y >= start) era = k;
  return era;
};
/** 某一年在中国 / 世界色带上的名称 */
export const periodAt = (list: Period[], y: number) => (y < -3000 ? '神话时代' : (list.find(([, start], i) => y >= start && y < (list[i + 1]?.[1] ?? 99999))?.[0] ?? '—'));
export const periodRange = (list: Period[], y: number) => {
  const i = list.findIndex(([, start], j) => y >= start && y < (list[j + 1]?.[1] ?? 99999));
  if (i < 0) return '';
  const [, start, end] = list[i];
  const to = list[i + 1]?.[1] ?? end;
  return `${tickText(start)} — ${to >= 2026 ? '今' : tickText(to)}`;
};
/** 时间轴上的年份文字（神话 / 公元前 / 公元） */
export const yearLabelOf = (y: number) => (y <= MYTH_YEAR ? '神话时代' : yearText(y === 0 ? 1 : y));

/**
 * 地图上每个时期显示的地名（[名称, 经度, 纬度, 地区]），让孩子知道当时的国家和地区叫什么。
 * 只标大致位置，不画疆域边界。
 */
export const ERA_PLACES: Record<StoryEra, [string, number, number, StoryRegion][]> = {
  legend: [
    ['华夏', 112, 35, 'cn'],
    ['昆仑（神话）', 86, 36, 'cn'],
    ['希腊', 22, 39, 'world'],
    ['北欧', 14, 63, 'world'],
    ['埃及', 31, 26, 'world'],
  ],
  early: [
    ['夏 · 商 · 周', 112, 35.5, 'cn'],
    ['古埃及', 31, 26, 'world'],
    ['两河流域', 45, 33, 'world'],
    ['迈锡尼', 22.7, 37.2, 'world'],
    ['古印度', 72, 27, 'world'],
  ],
  axial: [
    ['秦', 107.5, 34.8, 'cn'],
    ['楚', 112.5, 30.2, 'cn'],
    ['齐', 118.8, 36.4, 'cn'],
    ['燕', 116.5, 40.3, 'cn'],
    ['赵', 113.2, 37.8, 'cn'],
    ['魏', 113.5, 35.3, 'cn'],
    ['韩', 112.2, 34.0, 'cn'],
    ['吴', 120.0, 31.8, 'cn'],
    ['越', 120.6, 29.4, 'cn'],
    ['希腊城邦', 22.5, 38.5, 'world'],
    ['波斯帝国', 54, 32, 'world'],
    ['罗马', 12.5, 42.5, 'world'],
    ['迦太基', 10.2, 36.0, 'world'],
  ],
  empire: [
    ['汉', 110, 33, 'cn'],
    ['匈奴', 105, 44, 'cn'],
    ['西域', 83, 41, 'cn'],
    ['罗马帝国', 15, 43, 'world'],
    ['安息', 54, 33, 'world'],
    ['贵霜', 70, 33, 'world'],
  ],
  division: [
    ['魏', 113, 36, 'cn'],
    ['蜀', 104, 30.5, 'cn'],
    ['吴', 117.5, 29.5, 'cn'],
    ['西罗马', 9, 44, 'world'],
    ['东罗马', 31, 38.5, 'world'],
    ['萨珊波斯', 53, 32, 'world'],
    ['笈多王朝', 82, 24, 'world'],
  ],
  tang: [
    ['唐', 110, 33, 'cn'],
    ['吐蕃', 90, 31.5, 'cn'],
    ['新罗', 128, 36, 'cn'],
    ['日本', 137, 36, 'cn'],
    ['阿拉伯帝国', 44, 28, 'world'],
    ['法兰克王国', 4, 47.5, 'world'],
    ['拜占庭', 31, 39, 'world'],
  ],
  song: [
    ['宋', 115, 30, 'cn'],
    ['辽 / 金', 120, 43.5, 'cn'],
    ['西夏', 105.5, 38.5, 'cn'],
    ['大理', 100.5, 25, 'cn'],
    ['神圣罗马帝国', 11, 50, 'world'],
    ['法兰西', 2, 46.5, 'world'],
    ['英格兰', -1.5, 52.5, 'world'],
  ],
  ming: [
    ['明 / 清', 112, 32, 'cn'],
    ['西班牙', -4, 40, 'world'],
    ['葡萄牙', -8.3, 39.5, 'world'],
    ['奥斯曼帝国', 33, 39, 'world'],
    ['莫卧儿帝国', 77, 24, 'world'],
  ],
  modern: [
    ['中国', 104, 35, 'cn'],
    ['英国', -2, 53, 'world'],
    ['法国', 2.5, 46.5, 'world'],
    ['美国', -98, 39, 'world'],
    ['俄罗斯', 60, 58, 'world'],
  ],
};

export const STORY_QUESTION_KINDS: Record<StoryQuestionKind, { label: string; emoji: string; tip: string }> = {
  predict: { label: '猜一猜', emoji: '🔮', tip: '先猜猜看，下一页揭晓' },
  why: { label: '想一想', emoji: '🤔', tip: '为什么会这样？' },
  logic: { label: '动动脑', emoji: '🧠', tip: '用道理想一想' },
  open: { label: '说一说', emoji: '💬', tip: '没有标准答案，说出你的想法' },
};
export const storyKindOptions = Object.entries(STORY_QUESTION_KINDS).map(([value, k]) => ({ label: `${k.emoji} ${k.label}`, value }));
