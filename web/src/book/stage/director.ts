import type * as THREE from 'three-stage';
import { StageEngine, type Shot } from './engine';
import { KIDS, KID_PARTS, kidKey, kidModel, type KidPart } from './kid';
import { emojiCard, flapCard, printLines, textCard } from './cards';
import { FIGURES, figureCard, figureKey } from './figures';
import { SCENES } from './scenes';
import { toWorld, type StageScene } from './scenes/types';
import type { StageArt } from './scenes/data';
import { imageCard } from '../vendor/papercraft/paperkit-3d.js';
import type { PopItem, Spread } from '../types';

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
    await this.loadFigures(sp.items ?? []);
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
    // 这一页的纸片先收进这一页的镜头（2026-12-25 用户发现：一上语文《我是中国人》“掀开红色的翻盖”，翻盖摆在镜头外看不见）
    this.fit = this.fitFor(sp.items ?? [], this.scene.shots[shotName]);
    if (drop.length && !instant) await E.fall(drop.map((id) => E.byId.get(id)!).filter(Boolean));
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
    if (instant) {
      if (!this.opened) for (const p of E.pieces) if (p.shown) p.h.reset(1);
      this.opened = true;
      this.resetItems();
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
    await Promise.all([E.rise(rising), ...walks]);
  }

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
  project(id: string, k?: number) {
    return this.engine.project(id, k);
  }
  /** 挡住这几张纸片的布景淡掉（空数组淡回来） */
  fadeCover(ids: string[], instant = false) {
    this.engine.fadeCover(ids, instant);
  }
  /** 纸片在画面上的框（头顶、脚底、半宽，CSS px） */
  box(id: string, hop = true) {
    return this.engine.box(id, hop);
  }
  /** 跳到最高时抬多少 CSS px */
  hopPx(id: string) {
    return this.engine.hopPx(id);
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
  /** 跨页坐标 → 地面坐标，再按这一页的镜头收进画面 */
  private toW(p: [number, number]): [number, number] {
    const w = toWorld(this.scene, p);
    return this.fit ? this.fit(w) : w;
  }
  /**
   * 纸片收进镜头（2026-12-25）：故事脚本按 2D 图画书写跨页坐标（左页一排 x 100～530、右页一排 x 700～1100），
   * 3D 舞台的镜头却对着这一页的地点，离地点远的纸片出画或只露半张（本机 637 课扫出 431 张，115 张是要孩子点的）。
   * 按这一页的镜头把这一页所有纸片（含先藏着、后面才出来的）投到屏幕，连同半宽算左右边：
   *   整体超出 ±FIT_X 时先整体左右平移；平移也放不下，再以中心按比例往里收（排法、先后不变）。
   * 脚底落到屏幕下边 −FIT_Y 以下的（离镜头太近，只 37 课几张），往远处推到 −FIT_Y。
   * 后面“走到哪”的跨页坐标也按同一换算（move / placeNow）
   */
  private fitFor(items: PopItem[], shot: Shot): ((p: [number, number]) => [number, number]) | null {
    const FIT_X = 0.88;
    const FIT_Y = 0.88;
    const view = this.engine.shotView(shot);
    const [rx, rz] = view.right;
    // 往屏幕右边挪 1 个地面单位，屏幕上动多少（同一远近是线性的）
    const per = (x: number, z: number) => view.ndcX(x + rx, z + rz) - view.ndcX(x, z);
    let lo = Infinity;
    let hi = -Infinity;
    let low = false;
    // 每张：中心 n、往左占 L、往右占 R（都是屏幕横向）
    const spans: [number, number, number][] = [];
    const ids: string[] = [];
    for (const it of items) {
      if (typeof it.x !== 'number' || typeof it.y !== 'number') continue;
      const [x, z] = toWorld(this.scene, [it.x, it.y]);
      const n = view.ndcX(x, z);
      const [l, r] = this.reach(it);
      const k = per(x, z);
      spans.push([n, k * l, k * r]);
      ids.push(it.id ?? '');
      lo = Math.min(lo, n - k * l);
      hi = Math.max(hi, n + k * r);
      if (view.ndcY(x, z) < -FIT_Y) low = true;
    }
    if (import.meta.env.DEV) this.fitEst = {};
    if (!Number.isFinite(lo) || (lo >= -FIT_X && hi <= FIT_X && !low)) return null;
    let map: (n: number) => number;
    if (lo >= -FIT_X && hi <= FIT_X) map = (n) => n;
    else if (hi - lo <= 2 * FIT_X) {
      const s = lo < -FIT_X ? -FIT_X - lo : FIT_X - hi;
      map = (n) => n + s;
    } else {
      // 整体放不下：中心之间的距离按 f 收、每张自己的宽度不变（测试 12-25 第 2 轮核对：以前连宽度一起算进比例，两头那张还出半张），
      // 找最大的 f，使有一个平移 s 让每张 f·n + s − L ≥ −FIT_X、f·n + s + R ≤ FIT_X
      const room = (f: number) => {
        let a = -Infinity;
        let b = Infinity;
        for (const [n, L, R] of spans) {
          a = Math.max(a, -FIT_X + L - f * n);
          b = Math.min(b, FIT_X - R - f * n);
        }
        return [a, b] as const;
      };
      let f0 = 0;
      let f1 = 1;
      for (let i = 0; i < 20; i++) {
        const f = (f0 + f1) / 2;
        const [a, b] = room(f);
        if (a <= b) f0 = f;
        else f1 = f;
      }
      const [a, b] = room(f0);
      const s = a <= b ? (a + b) / 2 : 0;
      map = (n) => f0 * n + s;
    }
    // 开发服务器：每张估的左右边（屏幕横向 −1～1，收进镜头后），测试员拿去和真实的屏幕框比，核 reach 的 1.3 和 0.42
    if (import.meta.env.DEV) {
      this.fitEst = {};
      spans.forEach(([n, L, R], i) => {
        const m = map(n);
        if (ids[i]) this.fitEst[ids[i]] = [m - L, m + R];
      });
    }
    // 往远处（屏幕上方）对应的地面方向
    const [fx, fz] = [rz, -rx];
    return ([x0, z0]) => {
      let x = x0;
      let z = z0;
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
   * 翻盖的盖子装在右边、翻开转 2.0 弧度，往右多伸出约 0.42 个宽：右边按翻开后算（翻开了也要整张在画里）
   */
  private reach(it: PopItem): [number, number] {
    const M = 1.3;
    if (it.kind === 'flap') {
      const h = Math.max(1.2, Math.min(3, this.worldW(it.h)));
      const w = h * Math.max(0.7, Math.min(1.6, it.w / it.h));
      return [(w / 2) * M, (w / 2 + w * 0.42) * M];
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
        height = KIDS[kk].height;
        sway = 0.08;
      } else if (this.figImg[it.asset]) {
        height = FIGURES[it.asset].height;
        node = figureCard(this.figImg[it.asset], paper, height);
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
      const f = flapCard(paper, height, { cover: it.cover, under: printLines(it.under), color: it.color, ratio: Math.max(0.7, Math.min(1.6, it.w / it.h)) });
      node = f.node;
      open = f.open;
    }
    if (!node) return null;
    E.piece(node, { id, x, z, height, pick: true, stride, sway, hidden: !!it.hidden, open });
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
