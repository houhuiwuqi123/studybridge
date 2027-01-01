import type * as THREE from 'three-stage';
import { StageEngine, type Shot } from './engine';
import { KIDS, KID_PARTS, kidKey, kidModel, type KidPart } from './kid';
import { emojiCard, flapCard, printLines, textCard } from './cards';
import { FIGURES, figureCard, figureKey } from './figures';
import { SCENES } from './scenes';
import { toWorld, type StageScene } from './scenes/types';
import type { StageArt } from './scenes/data';
import { imageCard } from '../vendor/papercraft/paperkit-3d.js';
import type { PopAct, PopItem, PopStep, Spread } from '../types';

/**
 * 导演：把故事脚本的一页（Spread）摆到 3D 舞台上，替讲课控制器指挥纸片（StageView.vue 把它包成 BookApi）。
 *   换页：上一页的纸片倒下，镜头移到这一页的地点（spread.place），这一页的纸片立起来；
 *         同一个角色（同 id、同素材）留着，走到新位置。
 *   坐标：脚本里还是 1200 × 800 的跨页坐标，按场景的 area 换成地面坐标。
 * 不依赖 Vue（能单独拿来测试截图）。
 */
const EMOJI_RE = /^emoji:(.+)$/;

export interface DirectorOpts {
  /** public/stage/ 的网址（末尾带 /） */
  base: string;
  onFlap?: (size: number, up: boolean) => void;
  /** 这一课带的纸艺素材（脚本的 art 表）：数据场景的图、stand 纸片 asset 写 art.<key> 的图 */
  art?: Record<string, StageArt>;
}

/** 素材库的图（/media/...）接上接口地址（开发时网页和后端不在一个端口） */
const mediaUrl = (u: string) => (/^https?:/.test(u) ? u : String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '') + u);
const ART_RE = /^art\.([a-z0-9-]+)$/i;

interface Placed {
  item: PopItem;
  key: string;
  home: [number, number];
}

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((ok, bad) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => ok(i);
    i.onerror = () => bad(new Error('图片加载失败：' + url));
    i.src = url;
  });
}

/** 实测回正挪不挪（候选 5：进页、立起来之前按立好、合上的样子量好挪好，孩子看不到整排滑） */
const RECENTRE_MOVE = true;

export class StageDirector {
  readonly engine: StageEngine;
  readonly scene: StageScene;
  private kidImg: Record<string, Record<KidPart, HTMLImageElement>>;
  private placed = new Map<string, Placed>();
  /** 整张人物纸卡的图（用到才取） */
  private figImg: Record<string, HTMLImageElement> = {};
  private base: string;
  private art: Record<string, StageArt>;
  /** 这一课素材的图（用到才取） */
  private artImg: Record<string, HTMLImageElement> = {};
  /** 场景已经立起来了（第一页连场景一起立） */
  private opened = false;

  private constructor(engine: StageEngine, scene: StageScene, kidImg: Record<string, Record<KidPart, HTMLImageElement>>, base: string, art: Record<string, StageArt>) {
    this.engine = engine;
    this.base = base;
    this.art = art;
    this.scene = scene;
    this.kidImg = kidImg;
  }

  /** 取素材、搭场景、开始画（素材图约 2 MB，iPad 上搭场景一两秒） */
  static async create(host: HTMLElement, scene: string | StageScene, o: DirectorOpts) {
    const sc = typeof scene === 'string' ? SCENES[scene] : scene;
    if (!sc) throw new Error('没有这个场景：' + scene);
    const art = o.art ?? {};
    // 做好的场景：图在 public/stage/<dir>/；数据场景：图是这一课的素材（art 表的 key）
    const src = (f: string) => (sc.dir ? `${o.base}${sc.dir}/${f}` : art[f] ? mediaUrl(art[f].url) : '');
    const imgs: Record<string, HTMLImageElement> = {};
    const kidImg: Record<string, Record<KidPart, HTMLImageElement>> = {};
    await Promise.all([
      ...sc.images.map(async (f) => {
        imgs[f] = await loadImage(src(f));
      }),
      ...Object.entries(KIDS).flatMap(([k, d]) =>
        KID_PARTS.map(async (p) => {
          (kidImg[k] ??= {} as Record<KidPart, HTMLImageElement>)[p] = await loadImage(`${o.base}${d.dir}/${p}.webp`);
        }),
      ),
    ]);
    const shots = Object.values(sc.shots);
    const engine = new StageEngine(host, { ground: sc.ground, bounds: sc.bounds, shot: sc.shots[sc.home], shots, light: sc.light, lens: sc.lens, heroHeight: sc.heroHeight, onFlap: o.onFlap });
    sc.build(engine, (f) => {
      const i = imgs[f];
      if (!i) throw new Error(`场景 ${sc.key} 没有声明图片 ${f}`);
      return i;
    });
    engine.start();
    return new StageDirector(engine, sc, kidImg, o.base, art);
  }

  /** 场景本来就有、能点的东西（找一找可以用） */
  get props() {
    return this.scene.props;
  }
  item(id: string) {
    return this.placed.get(id)?.item;
  }
  /** 纸片的名字（找一找、名字牌）：脚本里的 label，场景道具的名字 */
  nameOf(id: string) {
    return this.placed.get(id)?.item.label || this.scene.props[id] || '';
  }

  /** 摆上这一页：instant 不演（往回跳到中间、replace） */
  async enter(sp: Spread, { instant = false } = {}) {
    const E = this.engine;
    this.cur = sp;
    this.layoutReady = false;
    // 开发服务器：开书每一步的时间（测试 c5-r20：第 1 页名字牌比候选 4 晚约 5 s，查是哪一步慢）
    const T0 = performance.now();
    const mark = (k: string) => import.meta.env.DEV && console.warn('T:enter-step', JSON.stringify({ k, ms: Math.round(performance.now() - T0), si: sp.key, instant }));
    mark('start');
    await this.loadFigures(sp.items ?? []);
    mark('figures');
    const want = new Map<string, PopItem>();
    for (const it of sp.items ?? []) if (it.id) want.set(it.id, it);
    // 留下同一个角色，别的倒下拿走
    const keep: string[] = [];
    const drop: string[] = [];
    for (const [id, pl] of this.placed) {
      const n = want.get(id);
      if (n && this.keyOf(n) === pl.key) keep.push(id);
      else drop.push(id);
    }
    const shotName = sp.place && this.scene.shots[sp.place] ? sp.place : this.scene.home;
    E.setShot(this.scene.shots[shotName], instant);
    // 要孩子点 / 翻 / 数 / 找的纸片；带字的（翻盖、字卡、要点的字牌）和“一页 3 个以上要点的立牌”朝向对齐镜头（STYLE 13.10；
    // 设计总监 12-25 第 5 轮：《文具的家》文具盒字卡不在一排翻盖里，没对齐，斜约 15°、字基线斜 19°，规范 ≤ 8°）
    this.targets = targetsOf(sp);
    this.later = shownLater(sp);
    const tapStands = (sp.items ?? []).filter((it) => it.kind === 'stand' && it.id && this.targets.has(it.id));
    this.plane = new Set(
      (sp.items ?? [])
        .filter((it) => it.id && (it.kind === 'flap' || it.kind === 'sign' || (it.kind === 'panel' && this.targets.has(it.id)) || (tapStands.length >= 3 && tapStands.includes(it))))
        .map((it) => it.id!),
    );
    // 这一页的纸片先收进这一页的镜头（2026-12-25 用户发现：一上语文《我是中国人》“掀开红色的翻盖”，翻盖摆在镜头外看不见）
    // 一排 ≥ 2 张的翻盖（脚底前后差 ≤ 30）用上沿转轴：右转轴翻开往右伸出约 0.6 个宽，会压住同一排右边那张（设计总监 STYLE 13.10，12-25）
    const flaps = (sp.items ?? []).filter((it): it is PopItem & { kind: 'flap'; id: string } => it.kind === 'flap' && !!it.id && typeof it.y === 'number');
    this.topHinge = new Set(flaps.filter((a) => flaps.some((b) => b !== a && Math.abs((b.y as number) - (a.y as number)) <= 30)).map((a) => a.id));
    this.shot = this.scene.shots[shotName];
    this.fitShift = 0;
    this.fit = this.fitFor(sp.items ?? [], this.shot);
    if (drop.length && !instant) await E.fall(drop.map((id) => E.byId.get(id)!).filter(Boolean));
    mark('fell');
    for (const id of drop) {
      E.remove(id);
      this.placed.delete(id);
    }
    // 新的纸片：平躺着放好
    const fresh: string[] = [];
    let n = 0;
    for (const it of sp.items ?? []) {
      const id = it.id || `${sp.key}#${n++}`;
      const home = this.toW([it.x, it.y]);
      const old = this.placed.get(id);
      if (old) {
        old.item = it;
        old.home = home;
        continue;
      }
      const made = this.make(it, id, home);
      if (!made) continue;
      this.placed.set(id, { item: it, key: this.keyOf(it), home });
      fresh.push(id);
    }
    mark('made');
    // 回正在立起来之前做完（设计总监 c5 第 7 轮：孩子只看到“立起来”一个动作，不再立好后整排滑一下）
    this.prefit(instant ? [] : keep);
    mark('prefit');
    if (instant) {
      if (!this.opened) for (const p of E.pieces) if (p.shown) p.h.reset(1);
      this.opened = true;
      this.resetItems();
      void this.recentre(sp);
      return;
    }
    // 留下的角色走到这一页的位置（藏着的直接挪过去），该藏的藏起来
    const walks = keep.map((id) => {
      const pl = this.placed.get(id)!;
      const p = E.byId.get(id)!;
      if (pl.item.hidden) {
        E.setShownNow(id, false);
        E.placeNow(id, ...pl.home);
        return Promise.resolve();
      }
      if (!p.shown) {
        E.placeNow(id, ...pl.home);
        return E.show(id, true);
      }
      return E.walkTo(id, pl.home[0], pl.home[1], 1500, !!p.stride);
    });
    const rising = this.opened ? fresh.map((id) => E.byId.get(id)!).filter((p) => p.shown) : E.pieces.filter((p) => p.shown);
    this.opened = true;
    mark('rise-start');
    await Promise.all([E.rise(rising), ...walks]);
    mark('risen');
    await this.recentre(sp);
    mark('ready');
  }

  /**
   * 收过的页：纸片立好以后，按这一页镜头停好的样子量一次纸片（脚本写 x / y 的）立好、合上时看得见的左右边，
   * 整组平移到左右留边一样（只平移，不再缩）。设计总监 12-25 第 5 轮兜底第 1 条：第 2、3 页实测整排比 fitFor 的估计偏右约 0.05 个屏宽
   * （原因还在查，见 fitPlan / T:fitpos），留边 194 / 100。后面“走到哪”的跨页坐标也加同一平移（fitShift）
   */
  private async recentre(sp: Spread) {
    const E = this.engine;
    if (this.cur !== sp) return;
    try {
      // 回正已经在进页、立起来之前做完（prefit）；这里立好后再量一次只打日志，对一对（开发服务器）
      if (import.meta.env.DEV) this.recentreNow();
      // 名字牌要按停好的真镜头摆：等镜头停好（云端一秒几帧、镜头移过去要好几秒，最多等 10 秒）
      const t0 = performance.now();
      while (!E.camSettled() && performance.now() - t0 < 10000 && this.cur === sp) await new Promise((r) => requestAnimationFrame(r));
    } finally {
      if (this.cur === sp) this.layoutReady = true;
    }
  }
  /**
   * 这一页摆好了没有（纸片立好、镜头停好、回正完）：名字牌等它再选位置（测试 12-25 1ce2df0：进第 4 页镜头还在移、
   * 小星头顶 5 个位置全被判出界，第一次露出来在脚下压着 f11，随后才跳到头顶）
   */
  layoutReady = false;
  /**
   * 进页、纸片立起来之前回正（候选 5）：按每件纸片摆到这一页的位置、立好、合上的样子，用这一页镜头停好时量左右边，
   * 整组平移到左右留边一样（最多 8% 屏宽）。新纸片和藏着的直接挪；walkers（留下、看得见、要走过去的）改走到挪好的位置
   */
  private prefit(walkers: string[]) {
    if (!this.fit || !this.shot) return;
    const E = this.engine;
    const all = [...this.placed].filter(([, pl]) => typeof pl.item.x === 'number' && typeof pl.item.y === 'number').map(([id]) => id);
    // 藏着的纸片不算，除非它是这一页要点 / 找 / 翻 / 数的目标：迟早要出来、孩子要点它（测试员 en3 01-01：英语拼读的单词卡
    // 开头藏着、第 0 步才出来，回正只按人算，最左那张出画 29～46 px，右边空 270 px）
    // 架构师 01-01（art-work/review/arch-prefit-0101.md）：和 fitFor 用同一组“这一页某一步会看得见的”——开头看得见的、
    // 某一步 show 出来的（later），加上找一找的目标（播放器让它出场，acts 里没有，靠 targets 补）
    const ids = all.filter((id) => !this.placed.get(id)!.item.hidden || this.later.has(id) || this.targets.has(id));
    const at = new Map(ids.map((id) => [id, this.placed.get(id)!.home] as [string, [number, number]]));
    const ext = E.extentIn(ids, this.shot, at);
    if (!ext) return;
    const W = E.viewW;
    const want = (W - ext.r - ext.l) / 2;
    // 最多挪 8% 屏宽：估计和实测差的本来只有 0.05 屏宽左右，量到挪更多的多半是量错了，宁可不挪
    const cap = W * 0.08;
    const dpx = Math.max(-cap, Math.min(cap, want));
    if (import.meta.env.DEV) console.warn('T:recentre', JSON.stringify({ pre: true, l: Math.round(ext.l), r: Math.round(W - ext.r), want: Math.round(want), dpx: Math.round(dpx), n: ids.length }));
    if (!RECENTRE_MOVE || Math.abs(dpx) < 8) return;
    const view = E.shotView(this.shot);
    const dn = (2 * dpx) / W;
    this.fitShift += dn;
    const walk = new Set(walkers);
    for (const id of all) {
      const pl = this.placed.get(id)!;
      pl.home = this.shiftW(pl.home, dn, view);
      if (!walk.has(id) || pl.item.hidden || !E.byId.get(id)?.shown) E.placeNow(id, ...pl.home);
    }
  }
  /** 立好以后再量一次（开发服务器只打日志 T:recentre，和进页前量的对一对；不再挪） */
  private recentreNow() {
    if (!import.meta.env.DEV) return;
    if (!this.fit || !this.shot) return;
    const E = this.engine;
    const ids = [...this.placed].filter(([id, pl]) => typeof pl.item.x === 'number' && typeof pl.item.y === 'number' && this.shownNow(id)).map(([id]) => id);
    const opened = ids.some((id) => (E.byId.get(id)?.openK ?? 0) > 0.01);
    const ext = E.extentIn(ids, this.shot);
    if (!ext) return;
    const W = E.viewW;
    const want = (W - ext.r - ext.l) / 2;
    console.warn('T:recentre', JSON.stringify({ pre: false, l: Math.round(ext.l), r: Math.round(W - ext.r), want: Math.round(want), dpx: 0, n: ids.length, opened }));
  }
  /** 地面点往屏幕右边挪 dn（屏幕横向单位，同一远近线性） */
  private shiftW([x, z]: [number, number], dn: number, view = this.engine.shotView(this.shot!)): [number, number] {
    const [rx, rz] = view.right;
    const k = view.ndcX(x + rx, z + rz) - view.ndcX(x, z);
    if (!k) return [x, z];
    const d = dn / k;
    return [x + rx * d, z + rz * d];
  }
  private fitShift = 0;
  /** 正在进的这一页（量回正时页已经换了就不动） */
  private cur: Spread | null = null;

  /** 这一页用到的人物纸卡图先取来（取不到的退回成写名字的卡片） */
  private async loadFigures(items: PopItem[]) {
    const need = new Set<string>();
    for (const it of items) if (it.kind === 'stand' && figureKey(it.asset) && !this.figImg[it.asset]) need.add(it.asset);
    const arts = new Set<string>();
    for (const it of items) {
      const k = it.kind === 'stand' ? ART_RE.exec(it.asset)?.[1] : undefined;
      if (k && this.art[k] && !this.artImg[k]) arts.add(k);
    }
    await Promise.all(
      [...arts].map((k) =>
        loadImage(mediaUrl(this.art[k].url)).then(
          (i) => (this.artImg[k] = i),
          () => undefined,
        ),
      ),
    );
    await Promise.all(
      [...need].map((k) =>
        loadImage(this.base + FIGURES[k].file).then(
          (i) => (this.figImg[k] = i),
          () => undefined,
        ),
      ),
    );
  }

  /** 回到这一页刚摆好的样子（重讲、往回跳步）：位置、出场都复原，不演 */
  resetItems() {
    const E = this.engine;
    for (const [id, pl] of this.placed) {
      E.placeNow(id, ...pl.home);
      E.setShownNow(id, !pl.item.hidden);
      E.setOpen(id, false, true);
    }
    E.setTalk('');
    E.focus([]);
  }
  shownNow(id: string) {
    return !!this.engine.byId.get(id)?.shown;
  }
  /** 跨页坐标 → 走过去 */
  async move(id: string, to?: [number, number], from?: [number, number], ms = 1400, walk = false) {
    const E = this.engine;
    const p = E.byId.get(id);
    const pl = this.placed.get(id);
    if (!p) return;
    if (from) E.placeNow(id, ...this.toW(from));
    const [x, z] = to ? this.toW(to) : (pl?.home ?? [p.x, p.z]);
    await E.walkTo(id, x, z, ms, walk || !!p.stride);
  }
  placeNow(id: string, to: [number, number]) {
    this.engine.placeNow(id, ...this.toW(to));
  }
  /** 立着的纸片的画面位置（名字牌、气泡、找一找的字） */
  standing(id: string) {
    return this.engine.standing(id);
  }
  project(id: string, k?: number) {
    return this.engine.project(id, k);
  }
  /** 挡住这几张纸片的布景淡掉（空数组淡回来） */
  fadeCover(ids: string[], instant = false) {
    this.engine.fadeCover(ids, instant);
  }
  /** 纸片在画面上的框（头顶、脚底、半宽，CSS px） */
  /** 翻开着的翻盖连盖子在画面上的框（没翻开 null） */
  openRect(id: string) {
    return this.engine.openRect(id);
  }
  box(id: string, hop = true) {
    return this.engine.box(id, hop);
  }
  /** 跳到最高时抬多少 CSS px */
  hopPx(id: string) {
    return this.engine.hopPx(id);
  }
  /** 按立好、没跳的样子算的框（藏着的也算） */
  boxStood(id: string) {
    return this.engine.boxStood(id);
  }
  /** 现在跳的话跳到最高抬多少 CSS px（按规则算，不看跳没跳过） */
  hopPeakPx(id: string, rest?: ReadonlyMap<string, { x: number; top: number; foot: number; hw: number }>) {
    return this.engine.hopPeakPx(id, rest);
  }
  /** 能点的纸片 id（点在空地上返回 null） */
  pick(clientX: number, clientY: number) {
    return this.engine.pickAt(clientX, clientY);
  }
  dispose() {
    this.engine.dispose();
    this.placed.clear();
  }

  // ---------------------------------------------------------------- 做纸片
  private keyOf(it: PopItem) {
    return it.kind === 'stand' ? `stand:${it.asset}` : it.kind;
  }
  // ---------------------------------------------------------------- 纸片收进镜头
  /** 这一页的“收进镜头”换算（null：本来就在镜头里，不用挪） */
  private fit: ((p: [number, number]) => [number, number]) | null = null;
  /** 开发服务器：这一页每张纸片估的左右边（fitFor 用的，屏幕横向 −1～1）；不用挪的页是空的 */
  fitEst: Record<string, [number, number]> = {};
  /** 开发服务器：每张收完以后脚底中心该在的屏幕横向位置（map(n)），测试员拿去和 engine.box 的真实脚底比，找估计整体偏的原因（测试 12-25 ac48f92：第 2、3 页 est 比实测整体偏左 0.04～0.07） */
  fitPlan: Record<string, number> = {};
  /** 这一页新做的纸片整体缩多少（放不下时先整排一起缩，≥ 0.8，STYLE 13.10） */
  fitScale = 1;
  /** 这一页还是放不下（缩到 0.8、中心距也挤到头）：开发服务器打 T:fit-crowded，后端检查报出来改脚本 */
  fitCrowded = false;
  private targets = new Set<string>();
  /** 这一页某一步 show 出来的纸片（开头藏着，后面会出来；回正要算进去） */
  private later = new Set<string>();
  private plane = new Set<string>();
  /** 这一页用上沿转轴的翻盖（一排 ≥ 2 张） */
  private topHinge = new Set<string>();
  /** 这一页的镜头 */
  private shot: Shot | null = null;
  /**
   * 上沿转轴的盖子翻多少（弧度）：刚好翻过从转轴看镜头的视线再多 8°，从镜头看是一条最窄的牛皮纸背面
   * （固定 155° 时离镜头视线 15～25°，盖子在画面上一大块，压住后排的脚；测试 12-25）。
   * 视线仰角按这张翻盖在镜头正面方向上离镜头多远算；最少 120°、最多 165°
   */
  private lidAngle(x: number, z: number, top: number) {
    const s = this.shot;
    if (!s) return 2.7;
    const yaw = ((s.yaw ?? 0) * Math.PI) / 180;
    const p = (s.pitch * Math.PI) / 180;
    const cy = s.target[1] + Math.sin(p) * s.dist;
    const cx = s.target[0] + Math.sin(yaw) * Math.cos(p) * s.dist;
    const cz = s.target[2] + Math.cos(yaw) * Math.cos(p) * s.dist;
    const dn = (cx - x) * Math.sin(yaw) + (cz - z) * Math.cos(yaw);
    const elev = Math.atan2(cy - top, Math.max(0.1, dn));
    return Math.max((120 * Math.PI) / 180, Math.min((165 * Math.PI) / 180, Math.PI / 2 + elev + (8 * Math.PI) / 180));
  }
  /** 跨页坐标 → 地面坐标，再按这一页的镜头收进画面 */
  private toW(p: [number, number]): [number, number] {
    const w = toWorld(this.scene, p);
    if (!this.fit) return w;
    const f = this.fit(w);
    return this.fitShift && this.shot ? this.shiftW(f, this.fitShift) : f;
  }
  /**
   * 纸片收进镜头（2026-12-25）：故事脚本按 2D 图画书写跨页坐标（左页一排 x 100～530、右页一排 x 700～1100），
   * 3D 舞台的镜头却对着这一页的地点，离地点远的纸片出画或只露半张（本机 637 课扫出 431 张，115 张是要孩子点的）。
   * 按这一页的镜头把这一页所有纸片（含先藏着、后面才出来的）投到屏幕，连同半宽算左右边：
   *   整体超出 ±FIT_X 时先整体左右平移；平移也放不下，再以中心按比例往里收（排法、先后不变）。
   * 要点的纸片连名字牌落进字幕区的（设计总监 STYLE 13.9，12-25：目标块和字幕框缝 ≥ 8），整页一起往远处推（关系不变，最多推到原来大小的 0.9）；
   * 再有脚底落到屏幕下边 −FIT_Y 以下的（离镜头太近，只 37 课几张），单张往远处推到 −FIT_Y。
   * 后面“走到哪”的跨页坐标也按同一换算（move / placeNow）
   */
  private fitFor(items: PopItem[], shot: Shot): ((p: [number, number]) => [number, number]) | null {
    const FIT_X = 0.88;
    const FIT_Y = 0.88;
    const view = this.engine.shotView(shot);
    const [rx, rz] = view.right;
    // 往屏幕右边挪 1 个地面单位，屏幕上动多少（同一远近是线性的）
    const per = (x: number, z: number) => view.ndcX(x + rx, z + rz) - view.ndcX(x, z);
    // 往远处（屏幕上方）对应的地面方向
    const [fx, fz] = [rz, -rx];
    // ① 要点的纸片连名字牌不进字幕区：目标块的线 = 字幕框上沿（视口高 − 108）再留 8，名字牌约 4 + 26 → 脚底 ≤ 视口高 − 146。
    //    最低那个目标过线，整页一起往远处推 push（关系不变）；最多 2.4（镜头 22 远，推 2.4 约是原来大小的 0.9）
    const H = this.engine.viewH;
    const T_LINE = 1 - (2 * (H - 146)) / H;
    let tLow: [number, number, number] | null = null;
    for (const it of items) {
      if (!it.id || !this.targets.has(it.id) || typeof it.x !== 'number' || typeof it.y !== 'number') continue;
      const [x, z] = toWorld(this.scene, [it.x, it.y]);
      const y = view.ndcY(x, z);
      if (!tLow || y < tLow[0]) tLow = [y, x, z];
    }
    let push = 0;
    if (tLow && tLow[0] < T_LINE) {
      const [, tx, tz] = tLow;
      let a = 0;
      let b = 2.4;
      if (view.ndcY(tx + fx * b, tz + fz * b) >= T_LINE) {
        for (let i = 0; i < 12; i++) {
          const m = (a + b) / 2;
          if (view.ndcY(tx + fx * m, tz + fz * m) < T_LINE) a = m;
          else b = m;
        }
      }
      push = b;
      if (import.meta.env.DEV) console.info('T:fit-push', JSON.stringify({ push: Math.round(push * 100) / 100 }));
    }
    let low = false;
    // ② 每张（推过以后）：中心 n、往左占 L、往右占 R（都是屏幕横向）；翻盖往画面外侧多出来的另记（outC + outK × |位置|）
    const base: [number, number, number][] = [];
    const outC: number[] = [];
    const outK: number[] = [];
    const ids: string[] = [];
    const feet: number[] = [];
    for (const it of items) {
      if (typeof it.x !== 'number' || typeof it.y !== 'number') continue;
      const [x0, z0] = toWorld(this.scene, [it.x, it.y]);
      const [x, z] = [x0 + fx * push, z0 + fz * push];
      const n = view.ndcX(x, z);
      const [l, r] = this.reach(it);
      const k = per(x, z);
      base.push([n, k * l, k * r]);
      // 翻盖往画面外侧（离中线远的那边）多出来的，屏幕横向单位、按离中线远近（测试 12-25 两轮实测拟合）：
      //   合上的牌子透视下比估的宽 ≈ 0.06 × |n|；上沿转轴的盖子翻起来再多伸 ≈ 0.02 + 0.18 × |n|。
      //   n 要用收进镜头以后的位置（测试 12-25 177b56a：按收之前的位置算，第 2 页平移 0.36、缩 0.84 后左边多留 0.12、右边少留 0.06，
      //   估到 −0.88 判成放不下，整排白缩到 0.76），所以下面按收完的位置再算两遍
      const top = it.kind === 'flap' && !!it.id && this.topHinge.has(it.id);
      outC.push(top ? 0.02 : 0);
      outK.push(it.kind === 'flap' ? 0.06 + (top ? 0.18 : 0) : 0);
      ids.push(it.id ?? '');
      feet.push(view.ndcY(x, z));
      if (view.ndcY(x, z) < -FIT_Y) low = true;
    }
    const withOut = (pos: number[]): [number, number, number][] =>
      base.map(([n, L, R], i) => {
        if (!outK[i]) return [n, L, R];
        const out = outC[i] + outK[i] * Math.abs(pos[i]);
        return pos[i] < 0 ? [n, L + out, R] : [n, L, R + out];
      });
    if (import.meta.env.DEV) {
      this.fitEst = {};
      this.fitPlan = {};
    }
    // ③ 收：放得下就不动；放不下先整体平移、再整排缩、再收空当（spans 是含外侧留位的左右）
    const solve = (spans: [number, number, number][], force: boolean): ((n: number) => number) | null => {
      this.fitScale = 1;
      this.fitCrowded = false;
      let lo = Infinity;
      let hi = -Infinity;
      for (const [n, L, R] of spans) {
        lo = Math.min(lo, n - L);
        hi = Math.max(hi, n + R);
      }
      if (!Number.isFinite(lo)) return null;
      if (lo >= -FIT_X && hi <= FIT_X && !low && !push && !force) return null;
      let map: ((n: number) => number) | undefined;
      if (lo >= -FIT_X && hi <= FIT_X) map = (n) => n;
      else if (hi - lo <= 2 * FIT_X) {
        const s = lo < -FIT_X ? -FIT_X - lo : FIT_X - hi;
        map = (n) => n + s;
      } else {
        // 整体放不下（设计总监 STYLE 13.10 的顺序）：
        //   ① 整排一起缩：纸片大小和中心距同一个比例 s（≥ 0.8），纸片之间的关系不变；
        //   ② 缩到 0.8 还放不下：大小停在 0.8，再挤中心距 f；含要点纸片的同一排相邻两张不许因此叠上（留 ≥ GAP）；
        //   ③ 还放不下：照 ② 能挤多少挤多少，记 fitCrowded（开发服务器打 T:fit-crowded），由后端检查报出来改脚本。
        // room(f, w)：中心距按 f、宽度按 w 时，能让每张都在 ±FIT_X 里的平移区间 [a, b]（a > b 就是放不下）
        const room = (f: number, w: number) => {
          let a = -Infinity;
          let b = Infinity;
          for (const [n, L, R] of spans) {
            a = Math.max(a, -FIT_X + w * L - f * n);
            b = Math.min(b, FIT_X - w * R - f * n);
          }
          return [a, b] as const;
        };
        const ok = (f: number, w: number) => {
          const [a, b] = room(f, w);
          return a <= b;
        };
        const S_MIN = 0.8;
        const GAP = 0.02; // 约 12 CSS px（1180 宽）
        let f = 1;
        let w = 1;
        if (ok(S_MIN, S_MIN)) {
          let s0 = S_MIN;
          let s1 = 1;
          for (let i = 0; i < 16; i++) {
            const s = (s0 + s1) / 2;
            if (ok(s, s)) s0 = s;
            else s1 = s;
          }
          f = w = s0;
        } else {
          // ② 大小停在 0.8，先收空当：从左到右相邻两张之间的空当（边到边）超过“水位”的压到水位，
          //    已经挨着 / 叠着的不动（一排挨着的人物不会被挤到一起，只收中间大片的空地；12-25《我是中国人》第 1 页：
          //    左页一排六个小朋友、右页远处一张翻盖，整页按比例挤会把小朋友挤叠）。水位最低 GAP（约 12 px）
          w = S_MIN;
          const order = spans.map((_, i) => i).sort((i, j) => spans[i][0] - spans[j][0]);
          const gaps = order.slice(1).map((j, k) => {
            const i = order[k];
            return spans[j][0] - w * spans[j][1] - (spans[i][0] + w * spans[i][2]);
          });
          const layout = (level: number) => {
            const pos = new Array<number>(spans.length);
            pos[order[0]] = spans[order[0]][0];
            order.slice(1).forEach((j, k) => {
              const i = order[k];
              const g = gaps[k] > level ? level : gaps[k];
              pos[j] = pos[i] + w * spans[i][2] + g + w * spans[j][1];
            });
            let l = Infinity;
            let r = -Infinity;
            spans.forEach(([, L, R], i) => {
              l = Math.min(l, pos[i] - w * L);
              r = Math.max(r, pos[i] + w * R);
            });
            return { pos, l, r };
          };
          const top = Math.max(GAP, ...gaps);
          let lay = layout(GAP);
          if (lay.r - lay.l <= 2 * FIT_X) {
            let l0 = GAP;
            let l1 = top;
            for (let i = 0; i < 20; i++) {
              const m = (l0 + l1) / 2;
              if (layout(m).r - layout(m).l <= 2 * FIT_X) l0 = m;
              else l1 = m;
            }
            lay = layout(l0);
            const shift = -(lay.l + lay.r) / 2;
            // 分段线性：每张的中心 n → 新位置；两张之间按比例插，两头外面平移（后面“走到哪”的跨页坐标也按这个换）
            const knots = order.map((i) => [spans[i][0], lay.pos[i] + shift] as const);
            this.fitScale = w;
            map = (n) => {
              if (n <= knots[0][0]) return n - knots[0][0] + knots[0][1];
              for (let k = 1; k < knots.length; k++) {
                const [n1, p1] = knots[k];
                if (n <= n1) {
                  const [n0, p0] = knots[k - 1];
                  return n1 - n0 < 1e-6 ? p1 : p0 + ((n - n0) / (n1 - n0)) * (p1 - p0);
                }
              }
              const [nl, pl] = knots[knots.length - 1];
              return n - nl + pl;
            };
          } else {
            // ③ 空当都收到 GAP 还放不下：按比例挤中心距（会叠），记 fitCrowded，后端检查报出来改脚本
            let f0 = 0;
            let f1 = S_MIN;
            for (let i = 0; i < 20; i++) {
              const m = (f0 + f1) / 2;
              if (ok(m, w)) f0 = m;
              else f1 = m;
            }
            f = f0;
            this.fitCrowded = true;
            if (import.meta.env.DEV) console.warn('T:fit-crowded', JSON.stringify({ f: Math.round(f * 100) / 100, ids }));
          }
        }
        if (!map!) {
          const [a, b] = room(f, w);
          const s = a <= b ? (a + b) / 2 : 0;
          this.fitScale = w;
          map = (n) => f * n + s;
        }
      }
      return map!;
    };
    // 第一遍按原位置算外侧留位；放得下就整页不动。放不下的按收完的位置重算留位再收，两遍就稳了
    let spans = withOut(base.map(([n]) => n));
    const first = solve(spans, false);
    if (!first) return null;
    let map: (n: number) => number = first;
    for (let it = 0; it < 2; it++) {
      const m: (n: number) => number = map;
      spans = withOut(base.map(([n]) => m(n)));
      map = solve(spans, true) ?? m;
    }
    // 开发服务器：每张估的左右边（屏幕横向 −1～1，收进镜头后），测试员拿去和真实的屏幕框比，核 reach 的 1.3 和 0.6
    if (import.meta.env.DEV) {
      this.fitEst = {};
      this.fitPlan = {};
      spans.forEach(([n, L, R], i) => {
        const m = map(n);
        if (ids[i]) {
          this.fitEst[ids[i]] = [m - L * this.fitScale, m + R * this.fitScale];
          this.fitPlan[ids[i]] = m;
        }
      });
    }
    return ([x0, z0]) => {
      let x = x0 + fx * push;
      let z = z0 + fz * push;
      const n = view.ndcX(x, z);
      const k = per(x, z);
      if (k) {
        const d = (map(n) - n) / k;
        x += rx * d;
        z += rz * d;
      }
      // 脚底在屏幕下边外：往远处推，二分找刚好到 −FIT_Y 的地方（最多推 8 个单位）
      if (view.ndcY(x, z) < -FIT_Y) {
        let a = 0;
        let b = 8;
        for (let i = 0; i < 12; i++) {
          const m = (a + b) / 2;
          if (view.ndcY(x + fx * m, z + fz * m) < -FIT_Y) a = m;
          else b = m;
        }
        x += fx * b;
        z += fz * b;
      }
      return [x, z];
    };
  }
  /**
   * 纸片往左、往右各占多宽（地面单位），fitFor 用。按画出来的真实大小（和 make 同一算法）再乘 1.3：
   * 纸片斜着朝镜头、带厚度，屏幕上比正面宽（测试 12-25：翻盖 w 120 算 3 单位，画出来的框 318 px，右边出画 11 px）。
   * 翻盖的盖子装在右边、翻开转 2.0 弧度，往右多伸出约 0.6 个宽（测试 12-25 实测：0.55 还少 7～11%）：右边按翻开后算（翻开了也要整张在画里）
   */
  private reach(it: PopItem): [number, number] {
    const M = 1.3;
    if (it.kind === 'flap') {
      const h = Math.max(1.2, Math.min(3, this.worldW(it.h)));
      const w = h * Math.max(0.7, Math.min(1.6, it.w / it.h));
      // 上沿转轴的（一排的）翻开不往右伸；盖子朝镜头斜着立在上面、透视下往画面外侧多出的那点在 fitFor 里按位置加（lidOut）
      if (it.id && this.topHinge.has(it.id)) return [(w / 2) * M, (w / 2) * M];
      return [(w / 2) * M, (w / 2 + w * 0.6) * M];
    }
    const half = (this.worldW('w' in it && typeof it.w === 'number' ? it.w : 60) / 2) * M;
    return [half, half];
  }
  /** 跨页宽度 → 地面宽度 */
  private worldW(w: number) {
    const a = this.scene.area;
    return (w / 1200) * (a.x1 - a.x0);
  }
  private make(it: PopItem, id: string, [x, z]: [number, number]) {
    const E = this.engine;
    const paper = E.paper;
    let node: THREE.Object3D | null = null;
    let height = 2;
    let stride: ((w: number, g: number) => void) | undefined;
    let sway = 0;
    let open: ((k: number) => void) | undefined;
    // 人物：提醒光圈按纸片底边量（STYLE 13.10 人物照旧）
    let figure = false;
    if (it.kind === 'stand') {
      const kk = kidKey(it.asset);
      const em = EMOJI_RE.exec(it.asset);
      const ak = ART_RE.exec(it.asset)?.[1];
      if (ak && this.artImg[ak]) {
        // 这一课的纸艺素材：一张图做成有厚度、有剪口的纸卡（人物背面素纸）
        height = this.art[ak].h;
        node = imageCard(this.artImg[ak], { height, paper, thickness: 0.05, back: 'kraft', contact: 0.2, cross: !!this.art[ak].cross });
        sway = this.art[ak].cross ? 0.5 : 0.08;
      } else if (kk) {
        const m = kidModel(this.kidImg[kk], paper, KIDS[kk].height);
        node = m.node;
        stride = m.stride;
        figure = true;
        height = KIDS[kk].height;
        sway = 0.08;
      } else if (this.figImg[it.asset]) {
        height = FIGURES[it.asset].height;
        node = figureCard(this.figImg[it.asset], paper, height);
        figure = true;
        sway = 0.08;
      } else {
        height = Math.max(1.1, Math.min(2.2, this.worldW(it.w) * 0.9));
        node = em ? emojiCard(em[1], paper, height) : textCard(paper, height * 0.7, { lines: [it.label || '？'] });
        sway = 0.12;
      }
    } else if (it.kind === 'sign') {
      height = Math.max(0.9, Math.min(2.2, this.worldW(it.w ?? 90) * 0.6));
      node = textCard(paper, height, { lines: [it.text], color: it.color, ratio: 1.7 });
    } else if (it.kind === 'panel') {
      height = Math.max(1.2, Math.min(3.5, this.worldW(it.h)));
      node = textCard(paper, height, { lines: it.lines ?? [], emoji: it.emoji, color: it.color, ratio: Math.max(0.6, Math.min(2.2, it.w / it.h)) });
    } else if (it.kind === 'flap') {
      height = Math.max(1.2, Math.min(3, this.worldW(it.h)));
      const f = flapCard(paper, height, { cover: it.cover, under: printLines(it.under), color: it.color, ratio: Math.max(0.7, Math.min(1.6, it.w / it.h)), hinge: this.topHinge.has(id) ? 'top' : 'right', lidAngle: this.topHinge.has(id) ? this.lidAngle(x, z, height * (this.fitScale < 1 ? this.fitScale : 1)) : undefined });
      node = f.node;
      open = f.open;
    }
    if (!node) return null;
    // 这一页放不下、整排一起缩（fitFor）
    if (this.fitScale < 1) {
      node.scale.setScalar(this.fitScale);
      height *= this.fitScale;
    }
    // 翻盖、一排要点的立牌：和镜头正面平行，随机扭不超过 ±3°（STYLE 13.10）；人物、布景照旧朝镜头那个点 ±10°
    const yaw = this.plane.has(id) ? E.planeYaw(3) : undefined;
    E.piece(node, { id, x, z, height, pick: true, stride, sway, hidden: !!it.hidden, open, yaw, figure });
    return id;
  }

  // ---------------------------------------------------------------- 转给舞台
  show(id: string, on: boolean) {
    return this.engine.show(id, on);
  }
  /** 翻盖打开 / 合上（instant：往回跳步、重讲时直接摆到位） */
  setOpen(id: string, on: boolean, instant = false) {
    this.engine.setOpen(id, on, instant);
  }
  hop(id: string) {
    return this.engine.hop(id);
  }
  setTalk(id: string) {
    this.engine.setTalk(id);
  }
  focus(ids: string[]) {
    this.engine.focus(ids);
  }
}

/** 这一页各步（连选错时演的后果）里 show 出来的纸片 */
function shownLater(sp: Spread) {
  const out = new Set<string>();
  const steps = (sp as Spread & { steps?: PopStep[] }).steps ?? [];
  const add = (acts?: PopAct[]) => {
    for (const a of acts ?? []) if (a.op === 'show') out.add(a.id);
  };
  for (const st of steps) {
    add(st.acts);
    for (const w of st.ask?.wrong ?? []) add(w?.acts);
  }
  return out;
}

/** 这一页要孩子点 / 翻 / 数 / 找的纸片 id（设计总监 13.10：朝向、交叠判据按“目标”算） */
function targetsOf(sp: Spread) {
  const out = new Set<string>();
  // 播放器传进来的是课的那一页展开（lessonSpreads 的 ...s），带着 steps；类型 Spread 上没写
  const steps = (sp as Spread & { steps?: PopStep[] }).steps ?? [];
  for (const st of steps) {
    const t = st.task;
    if (!t) continue;
    if ('id' in t && t.id) out.add(t.id);
    if (t.type === 'find') for (const x of t.things) out.add(x.id);
    if (t.type === 'count') for (const x of t.things) out.add(x);
  }
  return out;
}
