import type { StageArt, StageSceneData } from './stage/scenes/data';
/**
 * 立体书的“页面脚本”：一跨页 = 左页 + 右页（平铺的印刷内容）+ 立在书上的纸片机关（items）。
 * 坐标都是跨页坐标：整个跨页 1200 × 800，左页 x 0~600、右页 600~1200，y 从上（远处）到下（近处）。
 * 纸片立起来的高度方向叫 z。
 *
 * 课本讲课的脚本（PopLesson）以后由大模型按这个格式写，播放器（Book + LessonBar）负责演出来；
 * 素材按 key 引用后端素材库（asset 表），大模型只挑素材、摆位置、选机关。
 */
import type { Component } from 'vue';

export const SPREAD_W = 1200;
export const SPREAD_H = 800;
export const PAGE_W = 600;

/** 看书的角度：pitch 0 = 从正上方往下看，越大越接近平视；yaw = 把书在桌上转多少度（正数顺时针） */
export interface View {
  pitch: number;
  yaw: number;
  /** 绕哪个点转（跨页坐标），默认跨页中心 */
  pivot?: [number, number];
  /** 放大倍数，默认 1 */
  zoom?: number;
}

/** 方向：观察物体用。front = 从书的近处往远处看（孩子平时看书的方向） */
export type Dir = 'front' | 'back' | 'left' | 'right' | 'top';

/** 印在纸上的内容 */
export type Print =
  | { t: 'title'; text: string; sub?: string }
  | { t: 'text'; text: string; size?: 'big' | 'normal' | 'small' }
  | { t: 'tip'; text: string }
  | { t: 'list'; items: string[] }
  | { t: 'img'; asset: string; w: number; label?: string }
  /** 页眉小字：大写、加字距，像图版编号（“AI-01 · PLATE 02”） */
  | { t: 'kicker'; text: string; color?: string }
  /** 关键词卡：词、英文、一句话解释 */
  | { t: 'cards'; items: { term: string; en?: string; def: string }[] }
  /** 便签卡：图标 + 小标题 + 正文（谁在做这件事、真实任务的背景……） */
  | { t: 'note'; icon?: string; title: string; text: string; color?: string }
  /** 小正方体从某个方向看到的形状（自动算） */
  | { t: 'views'; cubes: number[][]; dir: Dir; label?: string; cell?: number; color?: string };

export interface PageSpec {
  /** 纸的颜色 */
  bg?: string;
  /** 整页插图（素材 key，或者 art:场景名，见 art.ts）：铺满这一页，印刷内容浮在上面 */
  art?: string;
  /** 一幅跨页大图只显示哪一半（Spread.art 用，脚本里不用写） */
  artHalf?: 'left' | 'right';
  prints?: Print[];
  /** 需要交互的页（书架、目录……）用组件 */
  component?: Component;
  props?: Record<string, unknown>;
}

interface ItemBase {
  id?: string;
  x: number;
  y: number;
  /** 跳到哪一章（房间里的东西） */
  go?: string;
  /** 点一下读出来的话 */
  say?: string;
  /** 名字牌（立在纸片前面） */
  label?: string;
  /** 一开始藏着，讲故事时再出场（act show） */
  hidden?: boolean;
}

/** 立起来的纸片：底边中点在 (x, y)，翻开书时从平躺立起来 */
export interface StandItem extends ItemBase {
  kind: 'stand';
  asset: string;
  w: number;
  /** 不填按素材的宽高比 */
  h?: number;
  /** 朝向：转多少度（0 面朝近处） */
  rot?: number;
  /** 离书页多高（贴在墙上的东西） */
  lift?: number;
  /** 立起来的角度，默认 90（完全立直）；墙可以稍微往后仰 */
  angle?: number;
}

/** 平铺在书页上的纸片（地毯、地图……） */
export interface FlatItem extends ItemBase {
  kind: 'flat';
  asset: string;
  w: number;
  h?: number;
  rot?: number;
}

/** 立体盒子：底面中心在 (x, y)，w 左右宽、d 前后深、h 高；每个面一张素材 */
export interface BoxItem extends ItemBase {
  kind: 'box';
  w: number;
  d: number;
  h: number;
  faces: Partial<Record<'front' | 'back' | 'left' | 'right' | 'top', string>>;
  rot?: number;
  color?: string;
}

/** 小正方体搭成的形状：cubes 是 [x, y, z] 格子坐标（x 向右、y 向近处、z 向上），底面中心在 (x, y) */
export interface BlocksItem extends ItemBase {
  kind: 'blocks';
  size: number;
  cubes: number[][];
  /** 拉条 / 转盘可以换形状：第几个 */
  variants?: number[][][];
  color?: string;
  rot?: number;
}

/** 翻盖：盖着的一张小纸片，掀开看到下面印的内容 */
export interface FlapItem extends ItemBase {
  kind: 'flap';
  w: number;
  h: number;
  cover: string;
  color?: string;
  under: Print;
}

/** 转盘：拖着转；drives 带动别的纸片一起转（id 是那个纸片的 id） */
export interface WheelItem extends ItemBase {
  kind: 'wheel';
  r: number;
  drives?: string;
  /** 转盘边上的刻度字 */
  marks?: string[];
  color?: string;
}

/** 拉条：沿 x 方向拉，停在第几格；drives 让那个纸片换成第几个形状（blocks.variants） */
export interface PullItem extends ItemBase {
  kind: 'pull';
  len: number;
  stops: string[];
  drives?: string;
  color?: string;
}

/** 立起来的卡片：墙、背景板、书的封面……纯色 + 花纹，可以写字 */
export interface PanelItem extends ItemBase {
  kind: 'panel';
  w: number;
  h: number;
  color: string;
  pattern?: 'dots' | 'stripes' | 'stars' | 'plain';
  /** 卡片上的字：第一行大字，后面小字 */
  lines?: string[];
  emoji?: string;
  rot?: number;
  angle?: number;
}

/** 立起来的小牌子（写字） */
export interface SignItem extends ItemBase {
  kind: 'sign';
  text: string;
  w?: number;
  color?: string;
  rot?: number;
}

export type PopItem = StandItem | PanelItem | FlatItem | BoxItem | BlocksItem | FlapItem | WheelItem | PullItem | SignItem;

/** 一跨页 */
export interface Spread {
  key: string;
  /** 顶上书签显示的名字 */
  title: string;
  left: PageSpec;
  right: PageSpec;
  items?: PopItem[];
  view?: View;
  /** 能不能拖动转书：范围和松手后是否弹回 */
  free?: { yaw?: [number, number]; pitch?: [number, number]; spring?: boolean };
  /** 跨页大插图：铺满左右两页（左页左半、右页右半） */
  art?: string;
  /** 3D 舞台（PopLesson.stage）：这一页镜头对着场景里的哪儿（场景的镜头名，如“升旗台”；不写就是全景） */
  place?: string;
  /** 从前面 / 左边 / 上面看的时候对着哪儿（不写就用 view 的中心和放大倍数）：整本书摆正时中心在两页中间，转着看要对准右页的东西 */
  lookAt?: { pivot: [number, number]; zoom?: number };
}

// ---------------------------------------------------------------- 讲课脚本

/** 讲到这一步时自动做的动作（讲座模式下也用来替孩子完成任务） */
/**
 * 讲到这一步时书上发生的事（按顺序一个接一个演，和朗读同时进行）：
 *   open / close 翻盖；set 转盘 / 拉条；view 换角度
 *   move 角色走过去 / 车开过去：to 走到哪（页面坐标），from 从哪里出发（不写就是现在的位置），walk 一跳一跳地走（人、动物）
 *   show / hide 出场 / 退场；hop 跳一下；wait 停一会儿
 */
export type PopAct =
  | { id: string; op: 'open' | 'close' }
  | { id: string; op: 'set'; value: number }
  | { op: 'view'; view: Dir | View }
  | { op: 'move'; id: string; to?: [number, number]; from?: [number, number]; ms?: number; walk?: boolean }
  | { op: 'show' | 'hide' | 'hop'; id: string }
  | { op: 'wait'; ms: number }
  /** 故事里得到一样东西，放进书包（翻到后面的页还在，后面的故事要用它） */
  | { op: 'gain'; emoji: string; name: string };

/** 互动模式下请孩子动手做的事 */
export type PopTask =
  | { type: 'view'; dir: Dir; hint: string }
  | { type: 'open'; id: string; hint: string }
  /** wrong：停在别的格子上时演出后果、说为什么不对（拉条的格子序号 → 一句话） */
  | { type: 'set'; id: string; value: number; hint: string; wrong?: Record<number, string> }
  | { type: 'tap'; id: string; hint: string }
  /**
   * 找一找（2026-12-09，一二年级识字、英语单词；参考 Papermorph 的 listen-and-find）：角色一样一样地要（asks 按顺序），孩子在画面里点。
   * things：这一页能点的纸片和它们的名字（点到别的也跳一下、念出名字，从不说“错”）；who：要东西的角色
   */
  | { type: 'find'; hint: string; who?: string; things: { id: string; word: string }[]; asks: string[] }
  /**
   * 数一数（打磨第 10 条）：孩子一个一个点着数，点到的头上出现 1、2、3……并读出来，点过的不重复数；
   * 数完 who 说“数到 n，一共 n unit！”。things：要数的纸片（这一步看得见的、id 以 prefix 开头的立着的纸片），从左到右
   */
  | { type: 'count'; hint: string; things: string[]; unit: string; who?: string; lang?: 'en' }; // lang：英语课用英文数，unit 是英文复数名词

/** 停下来问孩子：选项可以是字，也可以是小正方体的形状图 */
export interface PopAsk {
  q: string;
  options: ({ text: string } | { views: { cubes: number[][]; dir: Dir }; text?: string } | { asset: string; text?: string })[];
  answer: number;
  explain: string;
  /**
   * 选错时演出后果（按选项序号，正确的那个不填）：先做 acts（比如把书转到后面，让孩子自己看到藏着的方块），再说 say。
   * 不填就只说“再想想”。演完书会转回这一页原来的角度
   */
  wrong?: ({ say: string; acts?: PopAct[] } | null)[];
  /** 猜一猜、预测题（2026-12-21 S3）：选什么都接住、不判对错，说“你猜好啦，我们掀开看看！”就往下揭晓 */
  guess?: boolean;
}

export interface PopStep {
  say: string;
  /** 一闪一闪提醒孩子看哪几个纸片 */
  focus?: string[];
  view?: Dir | View;
  acts?: PopAct[];
  /** 这句话是谁说的：这个角色说话时晃动、头上冒气泡（旁白不写） */
  who?: string;
  task?: PopTask;
  ask?: PopAsk;
}

export interface LessonSpread extends Omit<Spread, 'key' | 'title'> {
  title: string;
  steps: PopStep[];
}

export interface PopHomework {
  type: 'choice' | 'judge';
  stem: string;
  options?: string[];
  /** choice：正确选项序号；judge：1 对 0 错 */
  answer: number;
  explain?: string;
  views?: { cubes: number[][]; dir: Dir }[];
}

/** 作业页一题一题做的进度（HomeworkPage，左右两页共用一份） */
export interface HomeworkState {
    /** 现在做第几题 */
    cur: number;
    /** 这一题最后选的 */
    picked: number;
    /** 这一题选错过的 */
    tried: number[];
    /** 每题结果：1 第一次就对，2 第二次才对，0 没对 */
    results: number[];
    done: boolean;
    score: number;
}

export interface PopLesson {
  key: string;
  subject: string;
  title: string;
  goal: string;
  /** 今天我学会了（2026-12-22 打磨第 9 条）：2～3 句孩子的话，讲完时学习助手一句一句读；没写的课纸条只说“故事讲完啦！” */
  learned?: string[];
  /**
   * picture：图画书（2026-12-07）——每跨页一幅整图，讲的话印在左页底下、要做的事印在右页底下（和朗读同步）；
   * 一课是一个连着的故事，每翻一页故事往前走一步，前一页得到的东西（gain）后一页接着用
   */
  layout?: 'picture';
  /**
   * 3D 纸艺舞台（2026-12-09）：写了场景名（book/stage/scenes，如 schoolyard）就不翻书，整课在这个 3D 场景里演：
   * 每页是场景里的一个地点（LessonSpread.place），纸片的坐标还是跨页坐标（按场景的 area 换成地面位置）
   */
  stage?: string;
  /** 用数据写的场景（2026-12-13，脚本里 stage 写成对象）：有它就在这个场景里演，不看 stage */
  stageScene?: StageSceneData;
  /** 这一课带的纸艺素材（脚本的 art 表）：数据场景的图、stand 纸片 asset 写 art.<key> */
  stageArt?: Record<string, StageArt>;
  spreads: LessonSpread[];
  homework: PopHomework[];
  /** 故事课提前合成好的声音（2026-12-13，CosyVoice 3）：这句话 → 声音地址。后端取课时给，不写在脚本里 */
  voice?: Record<string, string>;
}
