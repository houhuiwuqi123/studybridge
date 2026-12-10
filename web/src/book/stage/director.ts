import type * as THREE from 'three-stage';
import { StageEngine } from './engine';
import { KIDS, KID_PARTS, kidKey, kidModel, type KidPart } from './kid';
import { emojiCard, flapCard, printLines, textCard } from './cards';
import { FIGURES, figureCard, figureKey } from './figures';
import { SCENES } from './scenes';
import { toWorld, type StageScene } from './scenes/types';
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
}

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
  /** 场景已经立起来了（第一页连场景一起立） */
  private opened = false;

  private constructor(engine: StageEngine, scene: StageScene, kidImg: Record<string, Record<KidPart, HTMLImageElement>>, base: string) {
    this.engine = engine;
    this.base = base;
    this.scene = scene;
    this.kidImg = kidImg;
  }

  /** 取素材、搭场景、开始画（素材图约 2 MB，iPad 上搭场景一两秒） */
  static async create(host: HTMLElement, sceneKey: string, o: DirectorOpts) {
    const sc = SCENES[sceneKey];
    if (!sc) throw new Error('没有这个场景：' + sceneKey);
    const imgs: Record<string, HTMLImageElement> = {};
    const kidImg: Record<string, Record<KidPart, HTMLImageElement>> = {};
    await Promise.all([
      ...sc.images.map(async (f) => {
        imgs[f] = await loadImage(`${o.base}${sc.dir}/${f}`);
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
    return new StageDirector(engine, sc, kidImg, o.base);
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
      const home = toWorld(this.scene, [it.x, it.y]);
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
    if (from) E.placeNow(id, ...toWorld(this.scene, from));
    const [x, z] = to ? toWorld(this.scene, to) : (pl?.home ?? [p.x, p.z]);
    await E.walkTo(id, x, z, ms, walk || !!p.stride);
  }
  placeNow(id: string, to: [number, number]) {
    this.engine.placeNow(id, ...toWorld(this.scene, to));
  }
  /** 立着的纸片的画面位置（名字牌、气泡、找一找的字） */
  project(id: string, k?: number) {
    return this.engine.project(id, k);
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
      if (kk) {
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
