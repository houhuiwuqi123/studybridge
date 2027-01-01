import * as THREE from 'three';
import { PlushPet, type PetPose } from '@/components/tutor/pet3d/plush';
import { GROUND, PET_DOOR, PET_HOUSE, PET_INSIDE, YARD } from './yard';
import { PetArt, hasArt, helperArtOn, type ArtPose } from './PetArt';
import { prof } from '@/utils/frameProf';
import { playOn } from './trial';

/** 大房子的门（右墙，朝着院子）：门外站的地方、进门后在屋里站的地方（门边，不挡家具） */
const ROOM_DOOR_OUT = { x: 6.7, z: 2.6 };
/** 助手进屋后站的地方（挪家具时这里不让放东西） */
// 12-21 box 测试：原来 (4.2, 3.1) 在屏幕上正好叠在单词宝箱前面。挪到屋子前沿、屏幕上不在任何功能家具前面的地方
export const ROOM_SPOT = { x: 1.8, z: 4.0 };

/**
 * 学习助手住在院子里：用 frontadmin 的 3D 毛绒形象（PlushPet，嵌进书屋场景里画）。
 * 只在院子和自己的小屋里活动：自己溜达、回小屋睡觉、出门；可以被拎起来放到院子别处、甩出去（撞到篱笆弹回来）；
 * “跟我走”时跟着手指。不管怎么动都出不了院子、不穿过小屋的墙。
 * 表情、心情、小动作由外面的“大脑”（helper/useHelper）通过 setPose 设置；走路、被拎、飞这些由这里管
 */

/** 在院子里的身高（比家具高一些，正脸看得清） */
const HEIGHT = 1.9;
/** 往后仰一点：镜头从斜上方往下看，仰一点脸就正对着镜头 */
const LEAN = 0.42;
/** 身体最多偏离“面朝镜头”多少（走路时也基本看得到正脸） */
const FACE_MAX = 0.75;
const CAM = Math.PI / 4;
const SPEED = 1.5;
/** 新走法（试玩开关后面，设计总监 STYLE 15）：起步 0.4 s 到全速、停步 0.45 s 收住（每帧变化不到全速的 10%） */
const ACC = SPEED / 0.4;
const DEC = SPEED / 0.45;
/** 原地转身多快（180° 约 0.75 s）、边走边拐最快多少（不超过 360°/s） */
const TURN = 4.2;
const TURN_WALK = Math.PI * 0.85;
/** 方向差超过这么多先原地转身，转到差这么多以内才迈出去（测试 c5-r24：走着拐最快 297°/s、朝向和走的方向差 17～24°） */
const TURN_IN_PLACE = Math.PI / 3;
const TURN_DONE = 0.12;
/** 原地转完还有只脚离原位多远就在节奏里补一步（毛绒并脚门槛 SETTLE_MIN1 是 0.12，这里低一点先收掉） */
const CLOSE_MIN = 0.1;
/** 原地转身前头先转多久（设计总监 15.2：头早 80～120 ms） */
const HEAD_LEAD = 0.1;
/** 停下后转向镜头：差 ≥ 这么多才迈步转（小于它不转，免得原地扭），转的速度 */
// 设计总监走路第 12 轮：≤ 30° 不迈步（只转上身和头）；每 60° 一步；从走着停下到站定合计 ≤ 1 s
const IDLE_TURN_MIN = 0.52;
// 4.2（同原地转身）：转 154° 原来 1.43 s 才站定（测试走路第 15 轮），要 ≤ 1 s
const IDLE_TURN = 4.2;
/** 起步 / 慢速时方向差超过这么多先原地转 */
const START_TURN = 0.26;
/** 原地转身后起步前，脚尖和身子差多少以内算对齐（15°，测试员 c7a / c7c） */
const ALIGN_MAX = 0.26;
/** 收步收到这么慢才停（第 5 轮：0.1 时最后一帧 0.15 → 0 占 10.1%） */
const COAST_MIN = 0.05;
/** 拐角弧的半径（身高的倍数；设计总监 ≥ 0.5 H） */
const ARC_R = 0.55;
/** 身体半径：离篱笆、小屋墙至少这么远，免得身体嵌进去 */
const BODY = 0.55;
const GRAVITY = 22;

type Point = { x: number; z: number };
export type Landing = { bounces: number; caught: boolean };

export class PetActor {
  readonly group = new THREE.Group();
  private pet: PlushPet;
  private body = new THREE.Group();
  private pos = new THREE.Vector2(9.4, 1.6);
  private heading = Math.PI / 4;
  private route: Point[] = [];
  private onArrive: (() => void) | null = null;
  private lift = 0;
  private liftTarget = 0;
  private zzz: THREE.Sprite;
  /** 外面（大脑）设的姿势：心情、表情、动作、被摸 */
  private brain: Partial<PetPose> = {};
  held = false;
  inside = false;
  /** 跟着孩子进了大房子（屋里是学习的地方，助手在门边陪着；院子才是玩耍的地方） */
  inRoom = false;
  /** 要跟着进屋（往门口走的路上孩子又出门、或关了“跟我进屋”，就不进了） */
  private wantRoom = false;
  /** 在屋里，或者正往大房子门口走：自己溜达、回小屋、拎起来、跟我走都先不管（不然走去门口的路线会被打断） */
  get roomBound() {
    return this.inRoom || this.wantRoom;
  }
  following = false;
  private followUntil = 0;
  private followPt: Point | null = null;
  /** 被甩出去：水平速度（单位 / 秒）、竖直速度、撞了几次篱笆 */
  private fly: { vx: number; vz: number; vy: number; bounces: number } | null = null;
  /** 落地（或在空中被接住）时告诉外面 */
  onLand: ((l: Landing) => void) | null = null;
  private screen = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  height = HEIGHT;
  /** 家长上传的自定义形象：做成一张纸片立牌，代替毛绒模型 */
  private card: THREE.Group | null = null;
  private cardUrl = '';
  private cardT = 0;
  /** 插画助手（试用开关后面，PetArt.ts）：读好了就代替毛绒模型 */
  private art: PetArt | null = null;
  private readonly artFlag = helperArtOn();
  /** 新走法：按走过的距离迈步、缓起缓停、先转身（试玩开关后面） */
  private readonly newWalk = playOn();
  private v = 0;
  private wasWalking = false;
  private turning = false;
  private turnWait = 0;
  private gait = { phase: 0.1, dx: 0, dz: 0, len: 0.5, k: 0, turn: 0, cx: 0, cz: 0, floor: 0, ahead: 0 };
  private _gw = new THREE.Vector3();
  private kind: string;
  private outfitOn = false;
  /** 手里的小道具（吃东西时抱在怀里） */
  private prop = '';
  private readonly reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  /** 往屏幕左边走（插画用往左走的那张）；上一帧在哪 */
  private goingLeft = false;
  private lastPos = new THREE.Vector2();
  private camera: THREE.Camera | null = null;
  /** 测试用：固定离地高度（看影子） */
  private testLiftH: number | null = null;
  /** 测试用：固定手里的东西（大脑做完动作会把道具清掉，测试摆的不能被它清） */
  private testProp: string | null = null;
  /** 自定义形象立牌在开关后面也用插画的软影子（spec 第 4 节） */
  private cardShadow: THREE.Mesh | null = null;
  /** 某个形象第一次以插画出现（大脑说“还是我”） */
  onArt: ((kind: string) => void) | null = null;

  constructor(kind: string) {
    this.kind = kind;
    this.pet = new PlushPet(null, kind);
    this.group.add(this.body);
    // 先转朝向再往后让（缩一下按自己的前后倾）
    this.body.rotation.order = 'YXZ';
    this.body.add(this.pet.holder);
    this.fit();
    this.zzz = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzzTex(), transparent: true, depthTest: false }));
    this.zzz.scale.set(0.9, 0.6, 1);
    this.zzz.position.set(PET_HOUSE.x + 0.6, GROUND + 3.0, PET_HOUSE.z + 0.4);
    this.zzz.visible = false;
    this.zzz.renderOrder = 11;
    this.place();
    this.lastPos.copy(this.pos);
    this.syncArt();
  }

  /** 加到场景里（Zzz 也一起） */
  addTo(scene: THREE.Scene) {
    scene.add(this.group, this.zzz);
  }

  setKind(kind: string) {
    this.kind = kind;
    this.pet.setKind(kind);
    this.fit();
    this.syncArt();
  }

  /** 插画在用着（读好了、开关开着、这只画好了、没戴装扮、不是自定义形象） */
  get artOn() {
    return !!this.art?.ready;
  }
  /**
   * 该不该用插画：开关开着、这个形象画好了、不是家长上传的形象、没戴装扮（装扮贴图还没画，开关后面先退回 3D，产品决定 2）
   */
  private syncArt() {
    const want = this.artFlag && hasArt(this.kind) && !this.cardUrl && !this.outfitOn;
    if (want && this.art?.kind === this.kind) return;
    if (this.art) {
      this.art.dispose();
      this.art = null;
      this.pet.holder.visible = !this.card;
    }
    if (!want) return;
    const art = new PetArt(
      this.kind,
      () => {
        if (this.art !== art) return;
        this.pet.holder.visible = false;
        art.setTint(this.tintNow);
        this.onArt?.(this.kind);
      },
      () => {
        if (this.art !== art) return;
        console.warn('[pet] 插画读不出来，先用毛绒模型', this.kind);
        art.dispose();
        this.art = null;
        this.pet.holder.visible = !this.card;
      },
    );
    this.art = art;
    this.group.add(art.root);
  }
  /**
   * 3D 模型看得见的部分（含耳羽、装扮）在屏幕上的最高点（screenY 把世界坐标换成屏幕 y，ppu 每世界单位多少像素）。
   * 只算看得见的网格，不算地上的影子（平面）、藏起来的上传形象卡片和插画。先用包围球（正交相机下投成同半径的圆）
   * 排出可能最高的几个网格，再把它们的顶点投上去取真正的最高点
   * （测试 12-22：轴对齐包围盒后面的角偏高 37～55 px；包围球在耳羽尖锥上又偏高约 5.5 px）
   */
  modelTop(screen: (v: THREE.Vector3, out: THREE.Vector2) => void, ppu: number) {
    const now = performance.now();
    if (this.topMemo && now - this.topMemo.at < 150) {
      if (import.meta.env.DEV && prof.on) prof.count('top.hit');
      return this.topMemo.top;
    }
    if (import.meta.env.DEV && prof.on) prof.count('top.miss');
    const c = new THREE.Vector3();
    const o2 = new THREE.Vector2();
    const list: { m: THREE.Mesh; top: number }[] = [];
    this.pet.holder.updateMatrixWorld();
    this.pet.holder.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.geometry instanceof THREE.PlaneGeometry || furOf(m) === 'skip') return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const s = m.geometry.boundingSphere!;
      screen(c.copy(s.center).applyMatrix4(m.matrixWorld), o2);
      const fur = furOf(m);
      const extra = fur && fur !== 'skip' ? fur.len * FUR_EDGE : 0;
      list.push({ m, top: o2.y - (s.radius + extra) * m.matrixWorld.getMaxScaleOnAxis() * ppu });
    });
    list.sort((a, b) => a.top - b.top);
    let best = Infinity;
    for (const { m, top } of list) {
      if (top >= best) break;
      const pos = m.geometry.getAttribute('position');
      if (!pos || (m as THREE.InstancedMesh).isInstancedMesh) {
        best = Math.min(best, top);
        continue;
      }
      forEachFurVertex(m, c, () => {
        screen(c, o2);
        if (o2.y < best) best = o2.y;
      });
    }
    this.topMemo = { at: now, top: best };
    return best;
  }
  private topMemo: { at: number; top: number } | null = null;
  /** 计量用（ARCH 5.1）：清掉 modelTop / modelSides 的 150 ms 缓存，量“不命中一次”多贵 */
  clearMemo() {
    this.topMemo = null;
    this.sidesMemo = null;
  }
  /**
   * 看得见的模型（含毛、耳羽）在屏幕 y0～y1 这一条里的左右外沿（像素）：侧放气泡的尖按它离头 6～8（设计总监 第 9 条第 3 轮：
   * 不按包围盒的竖边量，侧身时包围盒比脸宽一截）。先用包围球筛掉够不着这一条的网格，再投顶点。
   * 150 ms 内重复问直接给上次的（每帧都问，不要每帧投一遍顶点）
   */
  private sidesMemo: { at: number; y0: number; y1: number; l: number; r: number } | null = null;
  modelSides(screen: (v: THREE.Vector3, out: THREE.Vector2) => void, y0: number, y1: number, ppu: number) {
    const now = performance.now();
    const m0 = this.sidesMemo;
    if (m0 && now - m0.at < 150 && Math.abs(m0.y0 - y0) < 2 && Math.abs(m0.y1 - y1) < 2) {
      if (import.meta.env.DEV && prof.on) prof.count('sides.hit');
      return m0;
    }
    if (import.meta.env.DEV && prof.on) prof.count('sides.miss');
    const c = new THREE.Vector3();
    const o2 = new THREE.Vector2();
    let l = Infinity;
    let r = -Infinity;
    this.pet.holder.updateMatrixWorld();
    this.pet.holder.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.geometry instanceof THREE.PlaneGeometry || furOf(m) === 'skip') return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const s = m.geometry.boundingSphere!;
      screen(c.copy(s.center).applyMatrix4(m.matrixWorld), o2);
      const fur = furOf(m);
      const rad = (s.radius + (fur && fur !== 'skip' ? fur.len * FUR_EDGE : 0)) * m.matrixWorld.getMaxScaleOnAxis() * ppu;
      if (o2.y + rad < y0 || o2.y - rad > y1) return;
      if (!m.geometry.getAttribute('position') || (m as THREE.InstancedMesh).isInstancedMesh) return;
      forEachFurVertex(m, c, () => {
        screen(c, o2);
        if (o2.y < y0 || o2.y > y1) return;
        if (o2.x < l) l = o2.x;
        if (o2.x > r) r = o2.x;
      });
    });
    this.sidesMemo = { at: now, y0, y1, l, r };
    return this.sidesMemo;
  }
  /**
   * 看得见的 3D 模型（含毛、耳羽、翅膀、脚、装扮）在屏幕上的包围盒（像素）：萤火虫在助手那块淡掉用（设计总监 pet3d 第 3 轮）。
   * 每帧都要，所以不投顶点：每个网格的包围盒 8 个角投上去（毛按看得见的毛边往外放），几十个网格、几百次投影
   */
  /**
   * 家长上传的立牌（纸板，不透明的长方形）在画面上的框；没换立牌、还没载入返回 null。
   * 萤火虫靠近助手淡掉用（测试 12-25：换立牌后 petShield 返回 null，萤火虫叠在立牌上不淡）
   */
  uploadRect(screen: (v: THREE.Vector3, out: THREE.Vector2) => void) {
    const board = this.card?.children[0] as THREE.Mesh | undefined;
    if (!board?.isMesh || !this.card?.visible) return null;
    board.updateWorldMatrix(true, false); // 连父级一起更新（同 modelRect）
    if (!board.geometry.boundingBox) board.geometry.computeBoundingBox();
    const bb = board.geometry.boundingBox!;
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (let i = 0; i < 8; i++) {
      _rc.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(board.matrixWorld);
      screen(_rc, _ro);
      if (_ro.x < l) l = _ro.x;
      if (_ro.x > r) r = _ro.x;
      if (_ro.y < t) t = _ro.y;
      if (_ro.y > b) b = _ro.y;
    }
    return { l, t, r, b };
  }
  modelRect(screen: (v: THREE.Vector3, out: THREE.Vector2) => void) {
    const c = _rc;
    const o2 = _ro;
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    this.pet.holder.updateWorldMatrix(true, true); // 连父级一起更新：父级 group 这一帧刚挪过（测试 12-25：瞬移后一帧包围盒偏 54 px）
    this.pet.holder.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.geometry instanceof THREE.PlaneGeometry) return;
      const fur = furOf(m);
      if (fur === 'skip') return;
      const im = m as THREE.InstancedMesh;
      let bb: THREE.Box3 | null;
      if (im.isInstancedMesh) {
        if (!im.boundingBox) im.computeBoundingBox();
        bb = im.boundingBox;
      } else {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        bb = m.geometry.boundingBox;
      }
      if (!bb || bb.isEmpty()) return;
      const e = fur ? fur.len * FUR_EDGE : 0;
      for (let i = 0; i < 8; i++) {
        c.set(i & 1 ? bb.max.x + e : bb.min.x - e, i & 2 ? bb.max.y + e : bb.min.y - e, i & 4 ? bb.max.z + e : bb.min.z - e).applyMatrix4(m.matrixWorld);
        screen(c, o2);
        if (o2.x < l) l = o2.x;
        if (o2.x > r) r = o2.x;
        if (o2.y < t) t = o2.y;
        if (o2.y > b) b = o2.y;
      }
    });
    return Number.isFinite(l) ? { l, t, r, b } : null;
  }
  /** 3D 毛绒模型（看得见时；插画助手、自定义图片立牌时为 null）：RoomScene 排前后用 */
  get plushRoot(): THREE.Object3D | null {
    return this.pet.holder.visible && !this.artOn ? this.pet.holder : null;
  }
  /** 手里的小道具（emoji） */
  setProp(p: string) {
    this.prop = p;
  }
  /** 正在说话（气泡开着） */
  private talking = false;
  /** 新走法背对着走时要说话：先停下、迈步转回来、站着说，气泡收了再接着走（测试员 c7a：边说边往远处走成了倒着走） */
  private talkHold = false;
  /** 要停下来说，可这里不许停（名字牌底下）：接着走到能停的地方再停；这期间身子照常跟着走的方向（不拧成倒着走） */
  private talkWait = false;
  /** 现在站的地方能不能停下（RoomScene 给：屋里按 stopOk，名字牌底下不停；设计总监 15.7 第 4 节 01-01） */
  stopHereOk: (() => boolean) | null = null;
  setTalking(on: boolean) {
    this.talking = on;
    if (!on) this.talkHold = this.talkWait = false;
    this.talkHoldT = 0;
  }
  /** 为说话停住了多久：最长的气泡（问“想学哪一个？”）12 s，过了 14 s 还停着就放开接着走（测试员 c8f：去躺挑好终点 2400 帧一步不走，route 在、v 0） */
  private talkHoldT = 0;

  /**
   * 自定义形象（图片地址；空 = 用毛绒模型）：图片贴在一张有奶油色纸边的立牌上，底下一个小纸托，
   * 总是正对镜头；走路时一蹦一蹦，被摸时左右晃。图片加载不了就还是毛绒模型
   */
  setImage(url: string) {
    if (url === this.cardUrl) return;
    this.cardUrl = url;
    this.dropCard();
    this.syncArt();
    if (!url) return;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      url,
      (tex) => {
        if (url !== this.cardUrl) return void tex.dispose();
        tex.colorSpace = THREE.SRGBColorSpace;
        const img = tex.image as { width: number; height: number };
        this.card = buildCard(tex, img.width / Math.max(1, img.height));
        this.body.add(this.card);
        this.pet.holder.visible = false;
        if (this.artFlag) this.cardArtStyle();
      },
      undefined,
      () => console.warn('[pet] 自定义形象加载失败，先用毛绒模型', url),
    );
  }
  private dropCard() {
    if (!this.card) return;
    this.card.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of [m.material].flat() as THREE.MeshStandardMaterial[]) {
        mat.map?.dispose();
        mat.dispose();
      }
    });
    this.card.removeFromParent();
    this.card = null;
    this.pet.holder.visible = !this.art?.ready;
    if (this.cardShadow) {
      this.cardShadow.geometry.dispose();
      (this.cardShadow.material as THREE.Material).dispose();
      this.cardShadow.removeFromParent();
      this.cardShadow = null;
    }
  }
  /** 开关后面：自定义立牌不投真影子，换成和插画助手一样的地上软影子；染色跟插画一套 */
  private cardArtStyle() {
    const c = this.card;
    if (!c) return;
    c.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    this.cardShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 32),
      new THREE.MeshBasicMaterial({ color: 0x5a3a26, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false }),
    );
    this.cardShadow.rotation.x = -Math.PI / 2;
    this.cardShadow.scale.set(HEIGHT * 0.6, HEIGHT * 0.3, 1);
    this.cardShadow.userData.noHit = true;
    this.group.add(this.cardShadow);
    this.applyTint();
  }
  setOutfit(o: Parameters<PlushPet['setOutfit']>[0]) {
    this.pet.setOutfit(o);
    this.markShadows();
    this.outfitOn = Object.values(o ?? {}).some(Boolean);
    this.syncArt();
  }
  setPose(p: Partial<PetPose>) {
    Object.assign(this.brain, p);
  }
  /**
   * 毛发不受场景灯光影响，按昼夜调暗。屋里和家具一起偏暖（设计总监 12-22：院子里的冷月光让毛在暖深棕的家具旁发灰紫）：
   * 屋里夜里 0xa69480（比家具 0x8a7468 亮一档，助手是主角；iPad 上发橙就换备用 0xa08a7c）、傍晚 0xf0d2b4；院子里照旧。进出门 0.6 秒渐变
   */
  private lightMode: 'day' | 'dusk' | 'night' = 'day';
  private tintNow = new THREE.Color(0xffffff);
  private tintFrom = new THREE.Color(0xffffff);
  private tintTo = new THREE.Color(0xffffff);
  private tintT = 1;
  setLight(mode: 'day' | 'dusk' | 'night') {
    this.lightMode = mode;
    this.retint(true);
  }
  private tintFor() {
    const m = this.lightMode;
    // 插画（含开关后面的自定义立牌）：屋里和插画家具同一套（夜里带灯家具那档 0xa08470）；
    // 院子里夜里 0x948690（月光雪地，红最大、蓝略大于绿）、傍晚 0xf0c8a8（设计总监 放进书屋第 1 轮）
    if (this.art || (this.artFlag && this.card)) {
      if (this.inRoom) return m === 'night' ? 0xa08470 : m === 'dusk' ? 0xf0d2b4 : 0xffffff;
      return m === 'night' ? 0x948690 : m === 'dusk' ? 0xf0c8a8 : 0xffffff;
    }
    if (this.inRoom) return m === 'night' ? 0xa69480 : m === 'dusk' ? 0xf0d2b4 : 0xffffff;
    return m === 'night' ? 0x8a93c8 : m === 'dusk' ? 0xf0c8a8 : 0xffffff;
  }
  /** now：马上换（换昼夜时）；否则从现在的颜色渐变过去（进出门） */
  private retint(now = false) {
    const to = this.tintFor();
    if (this.tintTo.getHex() === to && (this.tintT >= 1 || !now)) return;
    this.tintTo.setHex(to);
    if (now) {
      this.tintNow.setHex(to);
      this.tintT = 1;
      this.applyTint();
    } else {
      this.tintFrom.copy(this.tintNow);
      this.tintT = 0;
    }
  }
  private stepTint(dt: number) {
    if (this.tintTo.getHex() !== this.tintFor()) this.retint();
    if (this.tintT >= 1) return;
    this.tintT = Math.min(1, this.tintT + dt / 0.6);
    this.tintNow.copy(this.tintFrom).lerp(this.tintTo, this.tintT);
    this.applyTint();
  }
  private applyTint() {
    this.pet.setTint(this.tintNow);
    this.art?.setTint(this.tintNow);
    if (this.artFlag && this.card)
      this.card.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if ((o as THREE.Mesh).isMesh && m?.color) m.color.copy(this.tintNow).multiply(new THREE.Color(o.userData.baseColor ?? (o.userData.baseColor = m.color.getHex())));
      });
  }

  /** 缩放到院子里的大小（大约到书桌那么高） */
  private fit() {
    this.pet.holder.rotation.x = 0;
    this.pet.holder.scale.setScalar(1);
    this.pet.holder.updateMatrixWorld(true);
    const box = new THREE.Box3();
    this.pet.holder.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry.type !== 'PlaneGeometry') box.expandByObject(m);
    });
    const h = box.isEmpty() ? 3.6 : box.max.y - box.min.y;
    this.pet.holder.scale.setScalar(HEIGHT / Math.max(0.5, h));
    this.pet.holder.rotation.x = -LEAN;
    this.height = HEIGHT;
    this.markShadows();
  }

  /**
   * 影子：场景里有真的阴影，PlushPet 自带的那块假影子（贴在脚下的平面）藏起来，免得两层影子、被拎起来时影子也跟着飞；
   * 毛发一层层的壳只让最里面一层投影
   */
  private markShadows() {
    this.pet.holder.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry.type === 'PlaneGeometry' && m.parent === this.pet.holder) {
        m.visible = false;
        return;
      }
      const shell = (m.material as THREE.ShaderMaterial).uniforms?.uShell?.value as number | undefined;
      m.castShadow = shell === undefined || shell === 0;
    });
  }

  // ---------------------------------------------------------------- 走动
  get busy() {
    return this.route.length > 0 || this.held || this.following || !!this.fly || !!this.gag;
  }
  /** 停下多久了（秒，performance.now 算）：停步后 1 s 内不做站着的小动作（设计总监敲屏幕第 1 轮） */
  private movedAt = 0;
  get stillFor() {
    return (performance.now() - this.movedAt) / 1000;
  }
  /** 敲屏幕（knock.ts）这一段在演的动作：knock-peek / knock-tap …；'' 不演 */
  private gag = '';
  setGag(key: string) {
    // 开心（玩完球、敲屏幕好啦）：每拍一下手出一组拍手动势线，最多 2 下（STYLE 15.6）
    if (key === 'knock-yay' && this.gag !== 'knock-yay') this.yayT = 0;
    this.gag = key;
  }
  /** 正顺着路线走（还没站好） */
  get walking() {
    return this.route.length > 0;
  }
  /** 缩一下从开始过了几秒（-1 = 没在缩） */
  private flinchT = -1;
  /** 缩一下一共多久：进 0.08、停 0.08、回 0.2 */
  static readonly FLINCH = 0.36;
  /**
   * 被球撞上缩一下（设计总监 12-29 STYLE 15.3 第 2 版：3° / 0.97 在小助手上只挪 1～2 px 看不出来）：
   * 整只往后让 6°（头再晚 60 ms 多 3°，在 plush 里）、压扁到 0.94，回的时候弹到 1.02 再回 1；挤眼闭紧 0.2 s、耳朵抖一下。
   * 身子不平移（平移会带着脚滑）、不跳、手不动、不出汗滴；不借 knock-oops，也不做新的全局姿势
   */
  flinch() {
    this.flinchT = 0;
    this.pet.flinchFace();
  }
  private stepFlinch(dt: number) {
    if (this.flinchT < 0) return;
    this.flinchT += dt;
    const t = this.flinchT;
    const ease = (x: number) => x * x * (3 - 2 * x);
    let lean: number;
    let sy: number;
    if (t < 0.08) {
      lean = ease(t / 0.08);
      sy = 1 - 0.06 * lean;
    } else if (t < 0.16) {
      lean = 1;
      sy = 0.94;
    } else if (t < PetActor.FLINCH) {
      const u = (t - 0.16) / 0.2;
      lean = 1 - ease(u);
      sy = u < 0.6 ? 0.94 + 0.08 * ease(u / 0.6) : 1.02 - 0.02 * ease((u - 0.6) / 0.4);
    } else {
      this.flinchT = -1;
      this.body.rotation.x = 0;
      this.body.scale.set(1, 1, 1);
      return;
    }
    this.body.rotation.x = -lean * ((6 * Math.PI) / 180);
    const sx = 1 + (1 - sy) / 2;
    this.body.scale.set(sx, sy, sx);
  }
  /** 演的时候站着要朝哪（玩皮球：朝球、朝要踢的方向）；null = 照常转向镜头 */
  private gagFace: number | null = null;
  /** 演的那一段要它朝的方向已经转到了（差 < 3°） */
  get gagFaced() {
    if (this.gagFace === null) return true;
    // 朝向转到了、身子也转到它能转到的地方（身子离面朝镜头最多 ±0.75，横着踢转不到踢的方向：测试员皮球第 12 轮，face 干站 1.6 s）
    const w = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(w(this.gagFace - this.heading)) < 0.05 && Math.abs(w(this.faceOff - this.faceWant())) < 0.05;
  }
  setGagFace(a: number | null) {
    this.gagFace = a;
  }
  /** 玩皮球：踢的那只脚往前伸多少（毛绒内部单位）；null 用默认 */
  private kickReach: number | null = null;
  /** 踢的那只脚往哪伸（世界朝向）；null 顺着身子 */
  private kickAim: number | null = null;
  setKickReach(r: { reach: number; aim: number } | null) {
    this.kickReach = r?.reach ?? null;
    this.kickAim = r?.aim ?? null;
  }
  /** 哈气画画（knock.ts）：画的那只手的关节角（null 放手）、雾在哪一侧 */
  private armAim: { side: 1 | -1; x: number; z: number } | null = null;
  private fogSide = 1;
  setArmAim(a: { side: 1 | -1; x: number; z: number } | null) {
    this.armAim = a;
  }
  /** 哈气画画：头和眼睛跟着笔尖（−1～1，null 放开） */
  private fogGaze: { x: number; y: number; px?: number; py?: number } | null = null;
  setFogGaze(g: { x: number; y: number; px?: number; py?: number } | null) {
    this.fogGaze = g;
  }
  setFogSide(s: 1 | -1) {
    this.fogSide = s;
  }
  /** 插画形象没有毛绒的手：画画时手不跟线（线照画） */
  get canAim() {
    return !this.art?.ready;
  }
  /** 头的中心和横向半径（世界）；插画形象没有 3D 头，给 null（按身子框估） */
  headBall() {
    return this.art?.ready ? null : this.pet.headBall();
  }
  pawAt(side: 1 | -1, x: number, z: number, out = new THREE.Vector3()) {
    return this.pet.pawAt(side, x, z, out);
  }
  armRot(side: 1 | -1) {
    return this.pet.armRot(side);
  }
  /** 毛绒内部 1 单位在世界里多长（脚挪多少按这个换算） */
  footScale() {
    return this.pet.footScale();
  }
  toeLen() {
    return this.pet.toeLen();
  }
  footGap(c: THREE.Vector3, r: number) {
    return this.pet.footGap(c, r);
  }
  footHomeWorld() {
    return this.pet.footHomeWorld();
  }
  feetDown() {
    return this.pet.feet().every((f) => f.down);
  }
  /** 踢的那只脚还伸出去多远 */
  kickOut() {
    return this.pet.kickOut();
  }
  /** 不走了（玩皮球被点助手收掉：测试员皮球第 3 轮，菜单弹了还在往站位走） */
  /** hard：当帧停住，不再顺着余速滑（被球撞上缩一下、溜达中接球：测试员 1862843 溜达中被撞滑了 0.247，设计总监“身子不平移”） */
  /** 小特效事件（RoomScene 接到 RoomFx） */
  onFx: ((e: 'land' | 'wake' | 'stop' | 'clap') => void) | null = null;
  private landsSeen = -1;
  private yayT = -1;
  private fxPeakV = 0;
  private stepFxEvents(dt: number, walking: boolean) {
    if (!this.onFx) return;
    const n = this.pet.lands;
    if (this.landsSeen >= 0 && n !== this.landsSeen && !this.held && !this.fly) this.onFx(this.pet.landBy === 'nap-up' ? 'wake' : 'land');
    this.landsSeen = n;
    if (this.yayT >= 0) {
      const t0 = this.yayT;
      this.yayT += dt;
      for (const at of [0.2, 0.6]) if (t0 < at && this.yayT >= at && this.gag === 'knock-yay') this.onFx('clap');
      if (this.yayT > 1) this.yayT = -1;
    }
    // 跟着手指快走（这一趟最高 ≥ 1.0 /s）停下：小烟尘（普通走路、普通停步不出；测试员 fx1：原来峰速衰减，刹车 0.45 s 后只剩 0.61）
    if (walking) {
      if (this.following) this.fxPeakV = Math.max(this.fxPeakV, this.v);
    } else {
      if (this.fxPeakV >= 1.0) this.onFx('stop');
      this.fxPeakV = 0;
    }
  }
  /** 探针（只给测试用，项目经理 12-29 动作收尾 ①②）：模型的落脚 / 并脚 / 踢脚状态 + 这边的转身状态 */
  probe() {
    if (!import.meta.env.DEV) return null;
    return {
      ...this.pet.probe(),
      phase: +this.gait.phase.toFixed(3),
      idleTurn: this.idleTurn,
      turning: this.turning,
      turnStepA: +this.turnStepA.toFixed(3),
      strideStepA: +this.strideStepA.toFixed(3),
      heading: +this.heading.toFixed(3),
      v: +this.v.toFixed(3),
    };
  }
  /** 世界里多高（= 屏幕上 Hs 对应的长度） */
  get worldH() {
    return this.height * this.group.scale.x;
  }
  /** 两只脚在世界里的位置 */
  feetWorld() {
    return this.pet.feet().map((f) => ({ x: f.at.x, y: f.at.y, z: f.at.z }));
  }
  stopWalk(hard = false) {
    // 被撞刹停：小烟尘
    if (hard && this.v > 0.3) this.onFx?.('stop');
    // 0.1 s 内刹到 0（设计总监 15.3：一帧归 0 太硬）；刹的那几帧照常走步子，摆着的脚就近落下
    if (hard && this.v > 0) this.quickDec = this.v / 0.1;
    if (!this.route.length) return;
    this.route = [];
    this.onArrive = null;
  }
  /** 站定了：没在走、没在原地转身、速度 0（敲屏幕走到前面以后等它站好再开始） */
  get settled() {
    return !this.route.length && !this.idleTurn && !this.turning && this.v === 0 && !this.held && !this.following && !this.fly && !this.inside;
  }
  /** 敲屏幕的那只爪子尖在世界里（插画助手没有爪子，按头往下一点） */
  pawWorld() {
    if (this.art?.ready) return this.headWorld().add(new THREE.Vector3(0, -0.9, 0));
    return this.pet.pawWorld();
  }
  /** 院子里能不能直着走到 to（不出院子、不穿过小屋）：只判断不走 */
  yardOk(to: Point) {
    if (this.inRoom || this.inside || this.roomBound) return false;
    const p = clampYard(to.x, to.z, this.where());
    return Math.abs(p.x - to.x) < 1e-6 && Math.abs(p.z - to.z) < 1e-6 && !crossesHouse(this.where(), p);
  }
  get flying() {
    return !!this.fly;
  }

  /** 在院子里随便走到一个地方 */
  wander() {
    if (this.held || this.following || this.fly || this.roomBound) return false;
    if (this.inside) return this.comeOut(), true;
    this.walk([randomSpot(this.where())]);
    return true;
  }

  /** 回小屋（睡觉 / 躲起来）：在小屋旁边的话先走到门前，再进门 */
  goHome(then?: () => void) {
    if (this.inside || this.roomBound) return then?.();
    this.following = false;
    const front = PET_HOUSE.z1 + BODY + 0.3;
    const route: Point[] = [];
    if (this.pos.y < front) route.push({ x: this.pos.x, z: front });
    route.push(PET_DOOR, PET_INSIDE);
    this.walk(route, () => {
      this.inside = true;
      this.group.visible = false;
      then?.();
    });
  }

  comeOut(then?: () => void) {
    if (!this.inside) return then?.();
    this.inside = false;
    this.group.visible = true;
    this.zzz.visible = false;
    this.pos.set(PET_INSIDE.x, PET_INSIDE.z);
    this.walk([PET_DOOR, randomSpot(PET_DOOR)], then);
  }

  setSleeping(on: boolean) {
    this.zzz.visible = on && this.inside;
  }

  // ---------------------------------------------------------------- 睡懒觉（nap.ts）：院子里看得见的地方坐着睡
  private napping = false;
  private napStatic = false;
  private napSide = 1;
  private zzzT = 0;
  private zzzHide = 0;
  get isNapping() {
    return this.napping;
  }
  /** 直接坐在 p 睡着（从小屋里出来、不走过去：打开书屋那一刻它就在那儿睡） */
  napAt(p: Point, reduced: boolean) {
    this.following = false;
    this.fly = null;
    this.held = false;
    this.liftTarget = this.lift = 0;
    this.inside = false;
    this.group.visible = true;
    this.route = [];
    this.onArrive = null;
    this.v = 0;
    this.pos.set(p.x, p.z);
    this.heading = Math.PI / 4;
    this.napping = true;
    this.napStatic = reduced;
    this.zzzT = 0;
    this.zzzHide = 0;
  }
  napEnd() {
    if (!this.napping) return;
    this.napping = false;
    // Zzz 放回小屋顶上（夜里回小屋睡用的那个）
    this.zzz.visible = false;
    this.zzz.material.opacity = 1;
    this.zzz.scale.set(0.9, 0.6, 1);
    this.zzz.position.set(PET_HOUSE.x + 0.6, GROUND + 3.0, PET_HOUSE.z + 0.4);
  }
  setNapSide(s: number) {
    this.napSide = s;
  }
  /** Zzz 当场“噗”掉，0.5 s 后重新冒 */
  zzzPoof() {
    this.zzzHide = 0.5;
    this.zzzT = 0;
  }
  /** Zzz 每 4 秒从头顶右上飘出一个、2.5 s 淡出（减少动态：静止的一个） */
  private stepZzz(dt: number) {
    if (!this.napping) return;
    const z = this.zzz;
    if (this.zzzHide > 0) {
      this.zzzHide -= dt;
      z.visible = false;
      return;
    }
    this.zzzT += dt;
    const u = this.napStatic ? 0.6 : this.zzzT % 4;
    const h = this.headWorld();
    z.visible = u < 2.5;
    z.position.set(h.x + 0.45, h.y - 0.1 + u * 0.22, h.z);
    z.scale.set(0.6, 0.4, 1);
    z.material.opacity = this.napStatic ? 1 : u < 0.3 ? u / 0.3 : Math.max(0, 1 - (u - 0.3) / 2.2);
  }

  // ---------------------------------------------------------------- 跟着进出大房子
  /** 跟孩子进屋：在院子里先走到大房子门口，进门后站到屋里门边（在小屋里就先出来） */
  enterRoom(then?: () => void) {
    if (this.inRoom) return then?.();
    this.following = false;
    this.fly = null;
    this.held = false;
    this.liftTarget = 0;
    this.wantRoom = true;
    const go = () => {
      if (!this.wantRoom) return;
      this.walk([ROOM_DOOR_OUT], () => {
        if (!this.wantRoom) return;
        this.inRoom = true;
        this.route = [];
        this.pos.set(ROOM_SPOT.x, ROOM_SPOT.z);
        this.heading = Math.PI / 4;
        then?.();
      });
    };
    if (this.inside) this.comeOut(go);
    else go();
  }
  /** 直接站在屋里（打开书屋时已经在屋里） */
  placeInRoom() {
    this.wantRoom = true;
    this.inside = false;
    this.group.visible = true;
    this.inRoom = true;
    this.route = [];
    this.pos.set(ROOM_SPOT.x, ROOM_SPOT.z);
  }
  /** 只给测试用（box 上的测试员截图）：直接站到屋里的 (x, z) */
  testPlace(x: number, z: number) {
    this.placeInRoom();
    this.pos.set(x, z);
  }
  /** 只给测试用：正在走的路直接走到终点（云端截图帧率低，靠时间走的走不完），到了该做的事照做 */
  testFinish() {
    for (let i = 0; i < 4 && (this.route.length || this.fly); i++) {
      if (this.fly) {
        this.fly = null;
        this.lift = this.liftTarget = 0;
      }
      const end = this.route[this.route.length - 1];
      if (!end) break;
      this.pos.set(end.x, end.z);
      this.route = [];
      const cb = this.onArrive;
      this.onArrive = null;
      cb?.();
    }
    this.lift = this.liftTarget;
    this.tintT = 1;
    // 进屋后颜色要按屋里的重算（测试 12-22 第 2 轮：定的还是院子的值）
    this.tintTo.setHex(this.tintFor());
    this.tintNow.copy(this.tintTo);
    this.applyTint();
  }
  /** 只给测试用：插画固定摆一个姿势（null = 恢复），可以带上手里的东西（F 抱零食） */
  testPose(p: ArtPose | null, prop?: string) {
    if (this.art) this.art.force = p;
    this.testProp = p === null ? null : (prop ?? this.testProp);
  }
  /** 只给测试用：固定离地高度（null = 恢复） */
  testLift(h: number | null) {
    this.testLiftH = h;
  }
  /** 跟孩子出门：从大房子门口出来，回到院子里 */
  leaveRoom(then?: () => void) {
    if (!this.inRoom) {
      // 还在往门口走（或刚从小屋出来）：不进了，就停在院子里
      if (this.wantRoom) {
        this.wantRoom = false;
        this.route = [];
        this.onArrive = null;
      }
      return then?.();
    }
    this.wantRoom = false;
    this.inRoom = false;
    this.pos.set(ROOM_DOOR_OUT.x, ROOM_DOOR_OUT.z);
    this.walk([randomSpot(ROOM_DOOR_OUT)], then);
  }

  /** 在屋里走一段路（自己玩、去捣蛋）；不在屋里、被拎着、正走着就不走 */
  /** 院子里走到 to（RoomScene 挑好的停点）：在院子里、不穿过小屋才走 */
  yardWalk(to: Point, then?: () => void) {
    if (this.inRoom || this.inside || this.roomBound || this.busy) return false;
    const p = clampYard(to.x, to.z, this.where());
    if (Math.abs(p.x - to.x) > 1e-6 || Math.abs(p.z - to.z) > 1e-6 || crossesHouse(this.where(), p)) return false;
    this.walk([p], then);
    return true;
  }
  roomWalk(route: Point[], then?: () => void) {
    if (!this.inRoom || this.held || this.busy) return false;
    this.walk(route, then);
    return true;
  }

  follow(ms: number) {
    if (this.roomBound) return;
    if (this.inside) this.comeOut();
    this.following = true;
    this.followUntil = performance.now() + ms;
    this.route = [];
  }
  stopFollow() {
    this.following = false;
  }
  /** 手指 / 鼠标在地面上的位置（“跟我走”跟着它，出不了院子） */
  setFollowPoint(x: number, z: number) {
    this.followPt = clampYard(x, z);
  }

  private walk(route: Point[], then?: () => void) {
    this.route = route.map((p) => ({ ...p }));
    this.arcs.clear();
    this.onArc = false;
    this.onArrive = then ?? null;
  }

  // ---------------------------------------------------------------- 拎起来、甩出去
  /** 拎起来；在空中被抓住算“接住了”。返回 false = 拎不起来（在小屋里） */
  grab(): false | 'held' | 'caught' {
    if (this.inside || this.roomBound) return false;
    const caught = !!this.fly;
    if (this.fly) {
      this.fly = null;
      this.onLand?.({ bounces: 0, caught: true });
    }
    this.held = true;
    this.route = [];
    this.following = false;
    this.liftTarget = 0.9;
    return caught ? 'caught' : 'held';
  }
  /** 拎着时跟着手指（地面上的点，限制在院子里） */
  dragTo(x: number, z: number, sx: number, sy: number) {
    const p = clampYard(x, z, this.where());
    this.pos.set(p.x, p.z);
    this.screen = { x: sx, y: sy };
  }
  /** 松手：手指甩得够快（fast，由场景按屏幕速度判断）就带着地面速度（单位 / 秒）甩出去，否则放下 */
  drop(vx = 0, vz = 0, fast = false): 'fling' | 'drop' {
    this.held = false;
    const sp = Math.hypot(vx, vz);
    if (!fast || sp < 0.5) {
      this.liftTarget = 0;
      return 'drop';
    }
    // 速度封顶，免得一下子飞过整个院子
    const k = Math.min(1, 11 / sp);
    this.fly = { vx: vx * k, vz: vz * k, vy: 6 + Math.min(4, sp * 0.25), bounces: 0 };
    this.liftTarget = this.lift;
    return 'fling';
  }

  private stepFly(dt: number) {
    const f = this.fly!;
    let x = this.pos.x + f.vx * dt;
    let z = this.pos.y + f.vz * dt;
    // 撞到篱笆弹回来
    const x0 = YARD.x0 + BODY;
    const x1 = YARD.x1 - BODY;
    const z0 = YARD.z0 + BODY;
    const z1 = YARD.z1 - BODY;
    if (x < x0 || x > x1) {
      f.vx = -f.vx * 0.65;
      x = Math.min(Math.max(x0, x), x1);
      f.bounces++;
    }
    if (z < z0 || z > z1) {
      f.vz = -f.vz * 0.65;
      z = Math.min(Math.max(z0, z), z1);
      f.bounces++;
    }
    // 撞到小屋也弹回来
    const c = clampYard(x, z, this.where());
    if (c.x !== x || c.z !== z) {
      if (Math.abs(c.x - x) > 1e-6) f.vx = -f.vx * 0.65;
      if (Math.abs(c.z - z) > 1e-6) f.vz = -f.vz * 0.65;
      f.bounces++;
      x = c.x;
      z = c.z;
    }
    this.pos.set(x, z);
    if (Math.abs(f.vx) + Math.abs(f.vz) > 0.1) this.heading = turn(this.heading, Math.atan2(f.vx, f.vz), dt * 6);
    f.vy -= GRAVITY * dt;
    this.lift += f.vy * dt;
    if (this.lift <= 0) {
      // 落地弹一下，弹不起来就停下
      this.lift = 0;
      if (f.vy < -4) {
        f.vy = -f.vy * 0.35;
        f.vx *= 0.6;
        f.vz *= 0.6;
      } else {
        const bounces = f.bounces;
        this.fly = null;
        this.liftTarget = 0;
        this.onLand?.({ bounces, caught: false });
      }
    }
  }

  // ---------------------------------------------------------------- 每帧
  update(dt: number, camera?: THREE.Camera) {
    if (camera) this.camera = camera;
    this.stepTint(dt);
    this.stepZzz(dt);
    if (this.route.length > 0 || this.v > 0.01) this.movedAt = performance.now();
    let walking = false;
    const now = performance.now();
    if (this.fly) {
      this.stepFly(dt);
    } else if (this.following) {
      if (now > this.followUntil) this.following = false;
      else if (this.followPt) {
        // 站在手指旁边一点
        const t = clampYard(this.followPt.x - 0.7, this.followPt.z + 0.3);
        walking = this.newWalk ? this.stride(t, dt, 0.25, Math.hypot(t.x - this.pos.x, t.z - this.pos.y)) : this.stepTo(t, dt, 0.25);
        // 绕着小屋走，不穿墙
        const c = clampYard(this.pos.x, this.pos.y, this.where());
        this.pos.set(c.x, c.z);
      }
    } else if (this.route.length && (this.held || this.holdForTalk(dt))) {
      // 有路不走：记下是哪一样挡着（测试员 c8f 那次没有 route-stall，原因没记到）
      if (import.meta.env.DEV) this.probeStall(dt, this.held ? 'held' : 'talk');
    } else if (this.route.length) {
      this.gait.ahead = 0;
      let moving = this.newWalk ? this.routeStep(dt) : this.stepTo(this.route[0], dt, 0.06);
      // 新走法：到了中间的路点接着走下一段，不在这一帧停住（停住会把速度清零）
      while (!moving && this.newWalk && this.route.length > 1) {
        this.route.shift();
        this.onArc = false;
        moving = this.routeStep(dt);
      }
      walking = moving;
      if (import.meta.env.DEV) this.probeStall(dt);
      if (!moving) {
        this.route.shift();
        if (!this.route.length) {
          const cb = this.onArrive;
          this.onArrive = null;
          cb?.();
        }
      }
    }
    // 新走法到了还有余速：顺着朝向再收几步，一帧速度变化 ≤ 平常 10%（测试走路第 2 轮：0.27～0.31 一帧到 0）
    if (!walking && this.newWalk && this.v > COAST_MIN && !this.held && !this.fly) walking = this.coast(dt);
    if (!walking) {
      this.v = 0;
      this.turning = false;
    }
    this.wasWalking = walking;
    let stepTurn = false;
    if (!walking && !this.held && !this.fly) {
      // 停下来就慢慢转向镜头；新走法迈小步转、头先转（测试走路第 2 轮：原来两脚贴地跟着转，滑 0.02～0.08 H）
      // 玩皮球时朝球 / 要踢的方向（差 7° 以上就迈步转），平时转向镜头
      // 伸着脚接球（ball-catch / ball-catch-back）时差 0.6 rad 以内不迈步转：迈步时毛绒按步子摆脚、不管伸脚，伸着的脚一帧缩回、转完又一帧伸出
      // （测试员 r3 动作 ② Q4：catchBrake 里按球转 0.25 rad，kickNow 0.47 → 0 → 0.378，脚进球 0.026 H）。小的偏差由脚的方向（kickAim）跟球
      const catching = this.gag === 'ball-catch' || this.gag === 'ball-catch-back';
      if (this.newWalk) stepTurn = this.gagFace === null ? this.turnToward(Math.PI / 4, dt) : this.turnToward(this.gagFace, dt, catching && !this.idleTurn ? 0.6 : 0.12);
      else this.heading = turn(this.heading, Math.PI / 4, dt * 3);
    }
    if (!stepTurn) {
      if (!walking) this.headLed = 0;
      this.idleTurn = false;
      this.closeLeft = -1;
      this.closeSteps = 0;
      this.endLand = 0;
    }
    this.wasStepTurn = stepTurn;
    if (!this.fly) this.lift += (this.liftTarget - this.lift) * Math.min(1, dt * 12);
    if (this.testLiftH !== null) this.lift = this.testLiftH;
    this.stepFace(dt);
    this.stepFlinch(dt);
    this.place();
    if (this.newWalk) {
      // 身体中心、地面高度给毛绒那边算落点（世界里）
      const w = this.group.getWorldPosition(this._gw);
      this.gait.cx = w.x;
      this.gait.cz = w.z;
      this.gait.floor = w.y;
    }
    this.pet.setPose({
      ...this.brain,
      // 敲屏幕这一段的动作盖过大脑那边的小动作
      ...(this.gag ? { action: this.gag } : {}),
      kickYaw: (this.kickAim ?? this.heading) - this.faced(),
      ...(this.kickReach !== null ? { kickReach: this.kickReach } : {}),
      napSide: this.napSide,
      armAim: this.armAim,
      fogSide: this.fogSide,
      walking: walking || stepTurn,
      held: this.held,
      flying: !!this.fly,
      noTurn: true,
      gait: this.newWalk && (walking || stepTurn) ? this.gait : undefined,
      // 画的时候头只按 fogGaze 转 ≤ 10°（plush fog-draw），基础姿势的 look 清零；瞳孔在 plush 里按 fogGaze 走（测试员 c9b 读代码：叠起来 34°）
      look: this.fogGaze ? { x: 0, y: 0 } : this.look,
      fogGaze: this.fogGaze,
      x: this.screen.x,
      y: this.screen.y,
      dir: 'right',
    });
    // 插画在用时毛绒模型藏着，不用每帧算它的动作（省 CPU）
    if (!this.art?.ready) this.pet.tick(dt);
    this.stepFxEvents(dt, walking);
    if (this.dots) this.placeDots();
    if (this.card) this.poseCard(dt, walking);
    if (this.cardShadow) this.cardShadow.position.y = -this.lift + 0.012;
    // 往屏幕哪边走：这一帧挪的方向和屏幕水平方向点乘（差一点点不换，免得来回跳）
    if (walking && this.camera) {
      const r = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const sx = (this.pos.x - this.lastPos.x) * r.x + (this.pos.y - this.lastPos.y) * r.z;
      if (Math.abs(sx) > 1e-4) this.goingLeft = sx < 0;
    }
    this.lastPos.copy(this.pos);
    if (this.art) {
      this.art.update(dt, this.camera, {
        mood: this.brain.mood,
        expr: this.brain.expr,
        // 演的那一段（睡懒觉、敲屏幕、玩皮球）的动作盖过大脑那边的（测试员睡懒觉第 1 轮：插画一直是站着那张）
        action: this.gag || this.brain.action,
        petted: this.brain.petted,
        walking,
        left: this.goingLeft,
        held: this.held,
        flying: !!this.fly,
        lift: this.lift,
        reduced: this.reduced,
        prop: this.testProp ?? this.prop,
        talking: this.talking,
      });
      // 插画不随身体转（卡片自己正对镜头），影子也不投真影子
      if (this.art.ready) this.pet.holder.visible = false;
    }
  }

  /** 立牌的动作：正对镜头（抵消身体朝向），走路蹦、被摸晃、被拎起来歪着、高兴时跳一下 */
  private poseCard(dt: number, walking: boolean) {
    this.cardT += dt;
    const t = this.cardT;
    const c = this.card!;
    const b = this.brain;
    // 转圈（晕了、跳舞）时整张转，平时正对镜头
    c.rotation.y = CAM - this.faced() + (b.action === 'spin' || b.action === 'dance' ? t * 8 : 0);
    const hop = walking ? Math.abs(Math.sin(t * 9)) * 0.14 : b.action === 'jump' || b.action === 'play' ? Math.abs(Math.sin(t * 6)) * 0.3 : 0;
    c.position.y = hop;
    const sway = this.held || this.fly ? Math.sin(t * 7) * 0.25 : b.petted || b.action === 'wiggle' ? Math.sin(t * 12) * 0.12 : walking ? Math.sin(t * 9) * 0.06 : Math.sin(t * 1.6) * 0.02;
    c.rotation.z = sway;
  }

  /** 沿路线还能走多远就要停（到终点，或下一个拐弯超过 60°、要原地转身的地方）：按它提前减速 */
  private stopDist() {
    let d = 0;
    let px = this.pos.x;
    let pz = this.pos.y;
    let hx = 0;
    let hz = 0;
    for (let i = 0; i < this.route.length; i++) {
      const q = this.route[i];
      const sx = q.x - px;
      const sz = q.z - pz;
      const L = Math.hypot(sx, sz);
      // 拐角要停：走不成弧的（测试走路第 15 轮：第 2 个拐角放不下弧，原来按 ≤ 90° 估成不停）
      if (i > 0 && L > 1e-4) {
        const prev = i === 1 ? { x: this.pos.x, z: this.pos.y } : this.route[i - 2];
        if (!this.arcAt(prev, this.route[i - 1], q).ok) break;
      }
      d += L;
      if (L > 1e-4) [hx, hz] = [sx / L, sz / L];
      px = q.x;
      pz = q.z;
    }
    return d;
  }
  /**
   * 新走法的一帧（设计总监 STYLE 15 / 架构师 ARCH 8）：方向差大先原地迈小步转过去；走的时候缓起缓停，
   * 步子相位按走过的距离推（一步 0.22～0.30 个身高，越快越大），毛绒那边着地的脚就钉在地上不滑
   */
  /**
   * 下一个拐角能不能走成弧（设计总监走路第 13 轮：≤ 90° 的拐角边走边拐，不停下；半径 ≥ 0.5 H，弧上 70～85% 速，
   * 离家具 ≥ 0.1 H 按弧线本身检查）。弧和两段直线相切：离拐角 T = R·tan(θ/2) 处上弧。放不下、太急、会碰家具 / 小屋就照旧停下原地转
   */
  private arcPlan() {
    const [a, b] = this.route;
    if (!b) return null;
    return this.arcAt({ x: this.pos.x, z: this.pos.y }, a, b);
  }
  /** 从 p 走到拐角 a、再去 b：这个拐角的弧（按拐角缓存，换路线清掉） */
  private arcAt(p: Point, a: Point, b: Point) {
    const hit = this.arcs.get(a);
    if (hit) return hit;
    const ux0 = a.x - p.x;
    const uz0 = a.z - p.z;
    const wx0 = b.x - a.x;
    const wz0 = b.z - a.z;
    const La = Math.hypot(ux0, uz0);
    const Lb = Math.hypot(wx0, wz0);
    const plan = { a, ok: false, T: 0, R: 0, th: 0, v: SPEED, outH: 0, sign: 1 };
    this.arcs.set(a, plan);
    if (La < 1e-3 || Lb < 1e-3) return plan;
    const [ux, uz, wx, wz] = [ux0 / La, uz0 / La, wx0 / Lb, wz0 / Lb];
    const th = Math.acos(THREE.MathUtils.clamp(ux * wx + uz * wz, -1, 1));
    const H = this.height * this.group.scale.x;
    const R = ARC_R * H;
    const T = R * Math.tan(th / 2);
    plan.th = th;
    plan.R = R;
    plan.T = T;
    plan.outH = Math.atan2(wx, wz);
    plan.sign = Math.sign(Math.sin(plan.outH - Math.atan2(ux, uz))) || 1;
    plan.v = SPEED * (0.85 - (0.15 * th) / (Math.PI / 2));
    if (th < 0.12 || th > Math.PI / 2 + 1e-3 || T > La - 0.05 || T > Lb * 0.6) return plan;
    // 弧上取 9 个点：圆心在上弧点往转弯那一侧 R 处
    const sx = a.x - ux * T;
    const sz = a.z - uz * T;
    const cx = sx + plan.sign * uz * R;
    const cz = sz - plan.sign * ux * R;
    const pts: Point[] = [];
    const a0 = Math.atan2(sx - cx, sz - cz);
    for (let k = 0; k <= 8; k++) {
      const ang = a0 + (plan.sign * th * k) / 8;
      pts.push({ x: cx + Math.sin(ang) * R, z: cz + Math.cos(ang) * R });
    }
    if (this.inRoom) plan.ok = this.arcFree ? this.arcFree(pts) : true;
    else plan.ok = pts.every((p, k) => k === 0 || !crossesHouse(pts[k - 1], p));
    return plan;
  }
  /** 弧上的一帧：顺着身子走，朝向按 v / R 转，转到下一段的方向就下弧 */
  private arcStep(plan: NonNullable<ReturnType<PetActor['arcPlan']>>, dt: number) {
    let diff = plan.outH - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (Math.abs(diff) < 0.01) {
      this.heading = plan.outH;
      return false;
    }
    const g = this.gait;
    this.v = this.v < plan.v ? Math.min(plan.v, this.v + ACC * dt) : Math.max(plan.v, this.v - DEC * dt);
    const s = this.v * dt;
    this.heading += Math.sign(diff) * Math.min(Math.abs(diff), s / plan.R);
    const hx = Math.sin(this.heading);
    const hz = Math.cos(this.heading);
    this.pos.x += hx * s;
    this.pos.y += hz * s;
    const H = this.height * this.group.scale.x;
    // 弧上步子短一点（着地那只钉着、身子接着转，落后 ≤ 20°：测试员走路第 22 轮落后到 −19.6°）
    g.len = H * (0.22 + 0.04 * (this.v / SPEED)) * 0.85;
    g.phase += s / g.len;
    g.dx = hx;
    g.dz = hz;
    g.k = this.v / SPEED;
    g.turn = diff;
    // 脚尖先转进弯里：落下到抬起身子转 1.1 步 / R，落脚时先转一半，再补上脚尖跟着转慢的那一截
    // 脚尖领先最多 15°、不过冲（设计总监 12-27，测试员走路第 22 轮：摆到一半领先 20～22°）
    g.ahead = Math.sign(diff) * Math.min(0.24, (0.9 * g.len) / plan.R);
    return true;
  }
  /** 新走法沿路线走一帧：能走弧的拐角走弧，弧前按弧上速度减速、0.3 s 前头先看过去 */
  /**
   * 测试看的（测试员院子走路探针，开发服务器才记，只量不改）：有路线、按模拟时间累计 ≥ 3 s 位置挪不到 0.01 就记一次 T:route-stall
   * （测试员皮球改法轮：院子里 (6.7,2.6) 原地 32 s，分不清是云端帧没来还是走路卡住）。clampTo / clampAt：路点、当前位置被 clampYard 推回多少
   */
  private stall = { t: 0, x: 0, z: 0, said: false };
  private probeStall(dt: number, block = '') {
    if (!import.meta.env.DEV) return;
    const s = this.stall;
    if (Math.hypot(this.pos.x - s.x, this.pos.y - s.z) >= 0.01) {
      s.t = 0;
      s.x = this.pos.x;
      s.z = this.pos.y;
      s.said = false;
      return;
    }
    s.t += dt;
    if (s.t < 3 || s.said || !this.route.length) return;
    s.said = true;
    const to = this.route[0];
    const end = this.route[this.route.length - 1];
    const ct = clampYard(to.x, to.z);
    const ca = clampYard(this.pos.x, this.pos.y, this.where());
    const r2 = (v: number) => +v.toFixed(2);
    console.warn('T:route-stall ' + JSON.stringify({
      at: [r2(this.pos.x), r2(this.pos.y)], to: [r2(to.x), r2(to.z)], end: [r2(end.x), r2(end.z)], n: this.route.length, sim: r2(s.t),
      v: +this.v.toFixed(3), onArc: this.onArc, turning: this.turning, newWalk: this.newWalk, inside: this.inside, block, talking: this.talking, talkHold: this.talkHold, held: this.held,
      clampTo: r2(Math.hypot(ct.x - to.x, ct.z - to.z)), clampAt: r2(Math.hypot(ca.x - this.pos.x, ca.z - this.pos.y)),
    }));
  }
  private routeStep(dt: number): boolean {
    const plan = this.arcPlan();
    if (plan?.ok) {
      const da = Math.hypot(plan.a.x - this.pos.x, plan.a.z - this.pos.y);
      if (this.onArc || da <= plan.T + 0.005) {
        this.onArc = true;
        if (this.arcStep(plan, dt)) return true;
        this.onArc = false;
        this.route.shift();
        return this.route.length ? this.routeStep(dt) : false;
      }
      const r = this.stride(this.route[0], dt, 0.06, this.stopDist(), { v: plan.v, at: plan.T });
      if (r && !this.turning && da - plan.T < Math.max(this.v, 0.3) * 0.3) {
        const d = plan.outH - this.heading;
        this.gait.turn = Math.atan2(Math.sin(d), Math.cos(d));
      }
      return r;
    }
    return this.stride(this.route[0], dt, 0.06, this.stopDist());
  }
  /** 屋里：弧上这些点离家具够不够远（RoomScene 给） */
  arcFree: ((pts: Point[]) => boolean) | null = null;
  private arcs = new Map<Point, { a: Point; ok: boolean; T: number; R: number; th: number; v: number; outH: number; sign: number }>();
  private onArc = false;
  /** 起步前等空中的脚落地，最多等 0.5 s */
  private landWait = 0;
  /** 原地转身转到了、等脚尖对齐用了多久 */
  private alignT = 0;
  private stride(t: Point, dt: number, near: number, stopAt: number, cap?: { v: number; at: number }) {
    const dx = t.x - this.pos.x;
    const dz = t.z - this.pos.y;
    const d = Math.hypot(dx, dz);
    const g = this.gait;
    if (d < near) return false;
    // 从站着起步：从两脚并拢的那一刻开始迈
    // 从站着起步：右脚正好开始迈（phase + 1 = SWING_FROM 1.05），第一帧不会一下抬到半空（第 5 轮：一帧抬 0.027 H）
    // 原地转向镜头那一步正迈着就接着走：不重置相位（测试走路第 7 轮：悬空的脚一帧落 0.02 H）
    if (!this.wasWalking && !this.wasStepTurn) g.phase = 0.05;
    const want = Math.atan2(dx, dz);
    let diff = want - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // 站着（或快停了）差 > 15° 也先原地转过去再迈（第 5 轮：差 45° 就沿路走，速度过 0.5 还差 24.6°，侧着滑）
    if (!this.turning && (Math.abs(diff) > TURN_IN_PLACE || (this.v < 0.15 && Math.abs(diff) > START_TURN))) {
      if (this.v > 0.12) {
        // 走着改了个背后的目标：先顺着原来的方向收住脚步再转（测试 c5-r24：1.06 一帧掉到 0）
        this.v = Math.max(0, this.v - DEC * dt);
        const s = this.v * dt;
        const hx = Math.sin(this.heading);
        const hz = Math.cos(this.heading);
        this.pos.x += hx * s;
        this.pos.y += hz * s;
        g.phase += s / g.len;
        g.dx = hx;
        g.dz = hz;
        g.k = this.v / SPEED;
        g.turn = 0;
        return true;
      }
      this.turning = true;
      this.alignT = 0;
      this.turnWait = HEAD_LEAD;
      // 每 60° 一步、向上取整（设计总监 15.2；测试员 fx2 F4：跟手指途中停下转 80° 只抬 1 次脚）；
      // 跟手指起步转 ≤ 75° 可以在第一步里一次转完（设计总监 fx1）
      const a = Math.abs(diff);
      const n = this.following && a <= (75 * Math.PI) / 180 ? 1 : Math.max(1, Math.ceil(a / (Math.PI / 3) - 0.02));
      this.strideStepA = Math.max(0.2, a / n);
    }
    if (this.turning) {
      if (Math.abs(diff) < TURN_DONE) {
        // 转到了，可还有只着地的脚尖朝着转身前（测试员 c7c 院子 YA / YC：差 57～60°、起步后 21～23 帧才换过去）：
        // 原地按转身的节奏再迈，迈的脚尖对到身子朝向，两只都差 ≤ 15° 再起步（最多 0.6 s）
        if (this.alignT < 0.6 && this.pet.footYawOffMax() > ALIGN_MAX) {
          this.alignT += dt;
          this.v = 0;
          g.dx = g.dz = 0;
          g.k = 0.45;
          g.turn = 0;
          g.phase += (TURN * dt) / this.strideStepA;
          return true;
        }
        this.turning = false;
        this.alignT = 0;
      } else {
        // 原地转身：不往前走，头先转过去，脚一抬一放跟着转（180° 约 3～4 步）
        this.v = 0;
        g.dx = g.dz = 0;
        g.k = 0.45;
        g.turn = diff;
        if (this.turnWait > 0) {
          this.turnWait -= dt;
          return true;
        }
        const da = Math.min(Math.abs(diff), TURN * dt);
        this.heading += Math.sign(diff) * da;
        g.phase += da / this.strideStepA;
        return true;
      }
    }
    // 从站着起步前，转身最后一步还在空中就先把它落下（原地接着迈完），两脚着地再起步：
    // 不然留下的脚可能在身后、空中的脚要一下赶到前面（测试走路第 15 轮：拐角 2 起步空中的脚一帧跳 0.15 H、后脚拖到 0.39 H）
    if (this.v === 0 && this.landWait < 0.5 && this.pet.airborne()) {
      this.landWait += dt;
      g.dx = g.dz = 0;
      g.k = 0.45;
      g.turn = diff;
      // 推到那只脚刚落地就停（迈步段 1.05～1.95），不越过去让另一只又抬起来、一直原地踏步
      let adv = 0;
      for (let i = 0; i < 2; i++) {
        const u = (((g.phase + i) % 2) + 2) % 2;
        if (u >= 1.05 && u < 1.95) adv = Math.max(adv, 1.96 - u);
      }
      g.phase += Math.min(adv, (TURN * dt) / (Math.PI / 3.5));
      return true;
    }
    this.landWait = 0;
    // 按“到停点还剩多远”减速，到点时正好收到最低速（测试 c5-r24：停下最后一帧 0.51 → 0）
    let vMax = Math.min(SPEED, Math.sqrt(2 * DEC * Math.max(0, stopAt - near)));
    // 快到了也留一点速度走完最后一点（0.12 不到全速的 10%，停下那一帧不算急停）
    // 弧前按弧上的速度先慢下来（上弧点离路点 cap.at）
    if (cap) vMax = Math.min(vMax, Math.sqrt(cap.v * cap.v + 2 * DEC * Math.max(0, d - cap.at)));
    // 朝向还差 > 15° 就放慢，等身子转过来（15.2：朝向和走的方向差 ≤ 15°）
    const ad = Math.abs(diff);
    const goal = Math.max(0.12, ad > START_TURN ? Math.min(vMax, SPEED * Math.max(0.25, 1 - (ad - START_TURN) / 0.5)) : vMax);
    this.v = this.v < goal ? Math.min(goal, this.v + ACC * dt) : Math.max(goal, this.v - DEC * dt);
    const step = Math.min(d, this.v * dt);
    this.pos.x += (dx / d) * step;
    this.pos.y += (dz / d) * step;
    this.heading = this.heading + Math.sign(diff) * Math.min(Math.abs(diff), TURN_WALK * dt);
    const k = this.v / SPEED;
    const H = this.height * this.group.scale.x;
    g.len = H * (0.22 + 0.04 * k); // ≤ 0.26 H：后脚不拖（设计总监走路第 2 轮）；全速步频约 3.1
    g.phase += step / g.len;
    g.dx = dx / d;
    g.dz = dz / d;
    g.k = k;
    g.turn = 0;
    this.headLed = 0;
    return true;
  }
  /** 新走法到了以后顺着朝向收步：每帧减 DEC·dt（约平常速度 4%），多走 v²/2DEC（0.3 时约 1.4 cm） */
  /** 被撞 / 接球时急刹的减速度（0 = 照常 DEC） */
  private quickDec = 0;
  private coast(dt: number) {
    const g = this.gait;
    this.v = Math.max(0, this.v - Math.max(DEC, this.quickDec) * dt);
    if (this.v <= COAST_MIN) {
      this.quickDec = 0;
      return false;
    }
    const s = this.v * dt;
    const hx = Math.sin(this.heading);
    const hz = Math.cos(this.heading);
    this.pos.x += hx * s;
    this.pos.y += hz * s;
    g.phase += s / g.len;
    g.dx = hx;
    g.dz = hz;
    g.k = this.v / SPEED;
    // 停下以后要转向镜头的，收步时头就先转过去，这段算进“头先转”（候选 7 已知问题：R 段停下到迈第一步脚和朝向不动 5～6 帧）
    const want = Math.PI / 4;
    const dTurn = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    if (this.gagFace === null && !this.route.length && Math.abs(dTurn) >= IDLE_TURN_MIN) {
      g.turn = dTurn;
      this.headLed += dt;
    } else {
      g.turn = 0;
      this.headLed = 0;
    }
    return true;
  }
  /** 收步时头已经先转了多久（原地转身的 HEAD_LEAD 扣掉这段） */
  private headLed = 0;
  /** 站着转到某个朝向：差得多才迈小步转（头先转 0.1 s），差一点点直接收掉；转着返回 true */
  private idleTurn = false;
  private wasStepTurn = false;
  private turnToward(want: number, dt: number, min = IDLE_TURN_MIN) {
    let diff = want - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (!this.idleTurn) {
      if (Math.abs(diff) < min) {
        this.turnLand = 0;
        return false;
      }
      // 踢 / 接球伸着的脚还没收回（> 0.15）不起转：迈第一步时另一只脚会抬，像劈叉踩在球上（设计总监 15.3；测试员 final-b W2：进 caught 伸着 0.30 就按球的方向迈步转）
      if (this.pet.kickOut() > 0.15) {
        this.turnLand = 0;
        return false;
      }
      // 停下那一刻一只脚还在空中（测试员 fx2 F2：右脚刚抬起，转身一开始重置相位，脚一帧落地、再重新抬，多踏一步、走停到站定 1.15 s）：
      // 先原地把它放下（推到刚落地就停），放脚的时间算进头先转的 0.1 s
      if (this.pet.airborne() && this.turnLand < 0.5) {
        this.turnLand += dt;
        const g = this.gait;
        g.dx = g.dz = 0;
        g.k = 0.45;
        g.turn = diff;
        let adv = 0;
        for (let i = 0; i < 2; i++) {
          const u = (((g.phase + i) % 2) + 2) % 2;
          if (u >= 1.05 && u < 1.95) adv = Math.max(adv, 1.96 - u);
        }
        g.phase += Math.min(adv, (TURN * dt) / (Math.PI / 3.5));
        return true;
      }
      this.idleTurn = true;
      this.turnWait = Math.max(0, HEAD_LEAD - this.turnLand - this.headLed);
      this.headLed = 0;
      const landed = this.turnLand > 0;
      this.turnLand = 0;
      // 每 60° 一步、向上取整，整段平均分（设计总监 15.2：测试员 d3f4d8e 停下转向镜头 88° 只抬 1 次脚，撑地的脚在地上拧过去）；
      // 站稳了才起转的从迈第一步开始（和 stride 起步一样），走着停下接着转的不重置相位
      const n = Math.max(1, Math.ceil(Math.abs(diff) / (Math.PI / 3) - 0.02));
      this.turnStepA = Math.abs(diff) / n;
      if (!this.wasWalking && !this.wasStepTurn && !landed) this.gait.phase = 0.05;
    }
    const g = this.gait;
    if (Math.abs(diff) < 0.02) {
      this.heading = want;
      // 转完还有只脚踩在转身前的朝向上（离原位 > 0.12，测试员 acad2 探针 ①：5 次原地转身都差 0.13～0.66，停 0.07 s 再补一步并脚）：
      // 不停顿，按转身的节奏让那只脚再迈一步落到原位，最后一步就落成并脚（设计总监 15.2）
      // 测试员 r3 动作 ①：5 次里 3 次转完另外收脚（停 0.1～0.18 s）——结束那帧刚好 0.12 没过线（毛绒那边并脚门槛也是 0.12、落地后才算成 0.14），
      // 或者补完一步另一只脚还差着。改成：门槛放到 0.1（比毛绒的 0.12 低一点，毛绒会收的这里都先收）；补完一步再看一次，最多补 2 步
      const need = () => this.pet.footOffMax() > CLOSE_MIN && this.closeSteps < 2;
      // 第 2 轮（测试员 c7f2 R 段）：转到了最后那只脚还在空中，这时量 need() 会漏——落地后毛绒自己再收另一只。
      // 先按转身的节奏把它落下（最多 0.25 s），两脚着地再看要不要补
      if (this.closeLeft <= 1e-4 && this.pet.airborne() && this.endLand < 0.25) {
        this.endLand += dt;
        g.dx = g.dz = 0;
        g.k = 0.45;
        g.turn = 0;
        let adv = 0;
        for (let i = 0; i < 2; i++) {
          const u = (((g.phase + i) % 2) + 2) % 2;
          if (u >= 1.05 && u < 1.95) adv = Math.max(adv, 1.96 - u);
        }
        g.phase += Math.min(adv, (IDLE_TURN * dt) / this.turnStepA);
        return true;
      }
      if (this.closeLeft <= 1e-4 && need()) {
        let adv = Infinity;
        for (let i = 0; i < 2; i++) {
          const u = (((g.phase + i) % 2) + 2) % 2;
          if (u < 1.05) adv = Math.min(adv, 1.96 - u);
        }
        this.closeLeft = Number.isFinite(adv) ? adv : 0;
        this.closeSteps++;
      }
      if (this.closeLeft > 0) {
        g.dx = g.dz = 0;
        g.k = 0.45;
        g.turn = 0;
        const step = Math.min(this.closeLeft, (IDLE_TURN * dt) / this.turnStepA);
        g.phase += step;
        this.closeLeft -= step;
        if (this.closeLeft > 1e-4 || need()) return true;
      }
      this.closeLeft = -1;
      this.closeSteps = 0;
      this.endLand = 0;
      this.idleTurn = false;
      return false;
    }
    g.dx = g.dz = 0;
    g.k = 0.45;
    g.turn = diff;
    if (this.turnWait > 0) {
      this.turnWait -= dt;
      return true;
    }
    const da = Math.min(Math.abs(diff), IDLE_TURN * dt);
    this.heading += Math.sign(diff) * da;
    g.phase += da / this.turnStepA;
    return true;
  }
  /** 转完在节奏里补的那一步还剩多少相位（−1 = 还没看要不要补） */
  private closeLeft = -1;
  /** 这次转完已经补了几步（最多 2） */
  private closeSteps = 0;
  /** 转到了、等最后那只脚落地用了多久 */
  private endLand = 0;
  /** 这次原地转身一步转多少（≤ 60°） */
  private turnStepA = Math.PI / 3;
  /** 转身前放下空中那只脚用了多久 */
  private turnLand = 0;
  /** 走着路原地转身一步转多少 */
  private strideStepA = Math.PI / 3;
  /** 只给测试用：每只脚的着地点画个小点（着地实心、抬起空心；设计总监 c5：不打滑的话实心点一步里不动） */
  testDots(on: boolean) {
    if (!on) {
      for (const m of this.dots ?? []) m.removeFromParent();
      this.dots = null;
      return;
    }
    if (this.dots) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0xff2d55, depthTest: false, transparent: true, side: THREE.DoubleSide });
    this.dotGeo = [new THREE.CircleGeometry(0.06, 16), new THREE.RingGeometry(0.045, 0.065, 16)];
    this.dots = [0, 1].map(() => {
      const m = new THREE.Mesh(this.dotGeo![0], mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 999;
      this.group.parent?.add(m);
      return m;
    });
  }
  private dots: THREE.Mesh[] | null = null;
  private dotGeo: THREE.BufferGeometry[] | null = null;
  private placeDots() {
    const f = this.pet.feet();
    this.dots!.forEach((m, i) => {
      m.geometry = this.dotGeo![f[i].down ? 0 : 1];
      m.position.set(f[i].at.x, this.floorY + 0.012, f[i].at.z);
    });
  }
  /** 只给测试用：两只脚在世界里的位置、着没着地、现在多快、走了几步（测试员 12-26 方案第 2 节量打滑） */
  feet() {
    return { feet: this.pet.feet(), pose: this.pet.poseDebug(), faceOff: +this.faceOff.toFixed(3), v: this.v, phase: this.gait.phase, heading: this.heading, newWalk: this.newWalk, route: this.route.length, to: this.route[0] ? [+this.route[0].x.toFixed(2), +this.route[0].z.toFixed(2)] : null, following: this.following, turning: this.turning, idleTurn: this.idleTurn };
  }

  private stepTo(t: Point, dt: number, near: number) {
    const dx = t.x - this.pos.x;
    const dz = t.z - this.pos.y;
    const d = Math.hypot(dx, dz);
    if (d < near) return false;
    const step = Math.min(d, SPEED * dt);
    this.pos.x += (dx / d) * step;
    this.pos.y += (dz / d) * step;
    this.heading = turn(this.heading, Math.atan2(dx, dz), dt * 10);
    return true;
  }

  /** 脚下的高度：院子地面，屋里是房间地板（比院子高 0.3） */
  private get floorY() {
    return this.inRoom ? 0 : GROUND;
  }

  private place() {
    this.group.position.set(this.pos.x, this.floorY + this.lift, this.pos.y);
    // 进出小屋：门和墙都比助手矮，走到门口附近慢慢弯腰变小，在小屋里一直保持小的；被拎着、飞着、跟着走时不缩
    let duck = 1;
    if (!this.held && !this.fly && !this.following) {
      const H = PET_HOUSE;
      const inHut = this.pos.x > H.x0 && this.pos.x < H.x1 && this.pos.y > H.z0 && this.pos.y < H.z1;
      const dDoor = Math.hypot(this.pos.x - PET_DOOR.x, this.pos.y - PET_DOOR.z);
      duck = inHut ? 0.68 : dDoor < 1.2 ? 0.68 + 0.32 * (dDoor / 1.2) : 1;
    }
    // 慢慢变，不一下子跳（拎起来、跟着走出小屋时）
    const sc = this.group.scale.x;
    this.group.scale.setScalar(Math.abs(duck - sc) < 0.005 ? duck : sc + (duck - sc) * 0.12);
    this.body.rotation.y = this.faced();
  }

  /**
   * 身体的朝向：往要去的方向转。老走法（试玩开关关着）离“面朝镜头”不超过 FACE_MAX，总看得到脸；
   * 新走法身子整个转过去，背对镜头走就只看到后背（用户 12-31：“背对着行走时头还是朝着屏幕的，应该只能看到背”），停下再转回来朝镜头
   */
  private faced() {
    return CAM + this.faceOff;
  }
  /** 身体离“面朝镜头”偏多少（stepFace 每帧推） */
  private faceOff = 0;
  /**
   * 身子每帧往该朝的方向转，最快 3.5 rad / s，不一帧换边
   * （测试走路第 17 轮：原来卡 ±0.75 时走的方向跨过背后，身子一帧换到另一边，脚尖跟着乱指；12-31 起新走法不卡，整个转过去）
   */
  private stepFace(dt: number) {
    const want = this.faceWant();
    // 试玩开关关着（老走法）照旧马上转过去
    if (!this.newWalk) return void (this.faceOff = want);
    // 新走法：身子跟着走的方向整个转（不再卡 ±0.75），最快 3.5 rad / s；按最近的那一边转，过了正后方也不绕一大圈
    const w = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const gap = w(want - this.faceOff);
    // heading 本身是平滑转的：差得不多就直接跟上（原地转身时身子不落后，测试员 c7a：起步时撑地脚还朝转身前、差 74～78°）；
    // 差得多（说完话松开 ±0.75 那一下）才按 3.5 rad / s 转过去
    if (Math.abs(gap) < 0.6) return void (this.faceOff = want);
    const lim = 3.5 * dt;
    this.faceOff = w(this.faceOff + Math.max(-lim, Math.min(lim, gap)));
  }
  /**
   * 身子离面朝镜头该偏多少：老走法卡在 ±FACE_MAX，新走法就是走的方向；
   * 新走法说着话（气泡开着）也卡回 ±FACE_MAX：背对孩子不说话（设计总监 STYLE 15.7，12-31）
   */
  private faceWant() {
    const d = Math.atan2(Math.sin(this.heading - CAM), Math.cos(this.heading - CAM));
    // 停下来说话时脚在迈步转向镜头：身子跟着 heading 转，不卡 ±0.75（卡了脸和脚又会拧开）
    // 躺一躺：横过来躺着，身子就跟着朝向（说话也不拧回来，脸是侧着朝镜头的）
    return this.newWalk && (!this.talking || this.talkHold || this.talkWait || this.lyingGag) ? d : Math.max(-FACE_MAX, Math.min(FACE_MAX, d));
  }
  private get lyingGag() {
    return this.gag.startsWith('lie');
  }
  /** 新走法、在说话、走着背对镜头：停住，直到说完 */
  private holdForTalk(dt: number) {
    if (!this.newWalk || !this.talking) return false;
    if (!this.talkHold) {
      const d = Math.atan2(Math.sin(this.heading - CAM), Math.cos(this.heading - CAM));
      if (Math.abs(d) > FACE_MAX + 0.05) {
        const ok = !this.stopHereOk || this.stopHereOk();
        this.talkHold = ok;
        this.talkWait = !ok;
      }
    }
    if (this.talkHold) {
      this.talkWait = false;
      this.talkHoldT += dt;
      if (this.talkHoldT > 14) {
        if (import.meta.env.DEV) console.warn('T:talk-hold-timeout ' + JSON.stringify({ at: [+this.pos.x.toFixed(2), +this.pos.y.toFixed(2)], n: this.route.length }));
        this.talkHold = false;
        this.talking = false;
      }
    }
    return this.talkHold;
  }
  /** 脸看得到（身子离面朝镜头 ≤ FACE_MAX）：出气泡前等它。插画 / 自定义立牌本来就正对镜头 */
  get faceShown() {
    return !this.newWalk || !!this.art?.ready || !!this.card || this.lyingGag || Math.abs(this.faceOff) <= FACE_MAX + 0.05;
  }

  /** 头顶在屏幕上的位置（气泡跟着它） */
  headWorld() {
    // 往后仰、弯腰时头顶低一些；插画按这张图的最高点（含耳羽）
    const h = this.art?.ready ? this.art.topHeight() : this.height * Math.cos(this.card ? 0 : LEAN);
    return new THREE.Vector3(this.pos.x, this.floorY + this.lift + h * this.group.scale.y + 0.25, this.pos.y);
  }
  where() {
    return { x: this.pos.x, z: this.pos.y };
  }

  /** 点到的这个东西算不算点到助手：藏起来的毛绒模型（插画在用时）、地上的影子不算 */
  hittable(o: THREE.Object3D | null) {
    if (o?.userData.noHit) return false;
    for (; o && o !== this.group; o = o.parent) if (!o.visible) return false;
    return true;
  }
  /** 插画在用时的影子、卡片、零食（RoomScene 排前后用） */
  get artParts() {
    return this.art?.ready ? this.art.parts() : null;
  }
  /** 插画卡片（测试用：找头 / 肚子 / 脚在屏幕上的位置） */
  get artCard() {
    return this.art?.ready ? this.art.card : null;
  }
  /** 插画看得见的最高点（耳羽尖）在图上的竖直位置 */
  artEarV() {
    return this.art?.ready ? this.art.earV() : null;
  }
  artFaceUV() {
    return this.art?.ready ? this.art.faceUV() : null;
  }
  artPartV(part: 'head' | 'belly' | 'foot') {
    return this.art?.partV(part) ?? 0.5;
  }

  /** 这个物体是不是助手身上的（包括后来戴上的装扮） */
  owns(o: THREE.Object3D | null) {
    for (; o; o = o.parent) if (o === this.group) return true;
    return false;
  }

  /** 点到哪：头 / 肚子 / 脚 */
  partAt(y: number): 'head' | 'belly' | 'foot' {
    if (this.art?.ready) return this.art.partAt((y - (this.floorY + this.lift)) / this.group.scale.y);
    // 往后仰了，竖直方向的高度短一点；弯腰进门时也变小
    const k = (y - (this.floorY + this.lift)) / (this.height * Math.cos(this.card ? 0 : LEAN) * this.group.scale.y);
    return k > 0.56 ? 'head' : k > 0.16 ? 'belly' : 'foot';
  }

  dispose() {
    this.art?.dispose();
    this.art = null;
    this.dropCard();
    this.pet.dispose();
    this.zzz.material.map?.dispose();
    this.zzz.material.dispose();
    this.group.removeFromParent();
    this.zzz.removeFromParent();
  }
}

/** 纸片立牌：图片 + 奶油色纸边 + 白色背面 + 底下的三角纸托；高度和毛绒模型一样 */
function buildCard(tex: THREE.Texture, aspect: number) {
  const g = new THREE.Group();
  const h = HEIGHT * 0.92;
  const w = h * Math.max(0.6, Math.min(1.4, aspect));
  const edge = 0.08;
  const paper = new THREE.MeshStandardMaterial({ color: 0xfff6e2, roughness: 0.95 });
  // 纸板（带一点厚度），正面是奶油色纸边
  const board = new THREE.Mesh(new THREE.BoxGeometry(w + edge * 2, h + edge * 2, 0.04), paper);
  board.position.y = h / 2 + edge + 0.12;
  board.castShadow = true;
  g.add(board);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, transparent: true, alphaTest: 0.05 }));
  pic.position.set(0, board.position.y, 0.021);
  g.add(pic);
  // 纸托：两片斜着撑在后面
  const foot = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.04, 0.5), new THREE.MeshStandardMaterial({ color: 0xe8d6b0, roughness: 1 }));
  foot.position.set(0, 0.06, -0.12);
  foot.castShadow = true;
  g.add(foot);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.06, h * 0.55, 0.03), paper);
  prop.position.set(0, h * 0.3, -0.18);
  prop.rotation.x = 0.35;
  g.add(prop);
  return g;
}

function turn(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

/**
 * 限制在院子里（离篱笆一个身体半径），并且不进到小屋的墙里（小屋四周外扩一个身体半径）。
 * 给了 from（上一刻在哪）时，推回 from 所在的那一侧，拖动时不会一下子从小屋左边跳到右边
 */
export function clampYard(x: number, z: number, from?: Point): Point {
  let cx = Math.max(YARD.x0 + BODY, Math.min(YARD.x1 - BODY, x));
  let cz = Math.max(YARD.z0 + BODY, Math.min(YARD.z1 - BODY, z));
  const H = { x0: PET_HOUSE.x0 - BODY, x1: PET_HOUSE.x1 + BODY, z0: PET_HOUSE.z0 - BODY, z1: PET_HOUSE.z1 + BODY };
  const inHouse = (p: Point) => p.x > H.x0 && p.x < H.x1 && p.z > H.z0 && p.z < H.z1;
  if (inHouse({ x: cx, z: cz })) {
    const front = { x: cx, z: H.z1 };
    const left = { x: H.x0, z: cz };
    const right = { x: H.x1, z: cz };
    let pick: Point;
    if (from && !inHouse(from)) {
      // 从外面来的：推回它原来在的那一侧
      pick = from.z >= H.z1 ? front : from.x <= H.x0 ? left : from.x >= H.x1 ? right : front;
    } else {
      const d = [H.z1 - cz, cx - H.x0, H.x1 - cx];
      pick = [front, left, right][d.indexOf(Math.min(...d))];
    }
    cx = Math.max(YARD.x0 + BODY, Math.min(YARD.x1 - BODY, pick.x));
    cz = pick.z;
  }
  return { x: cx, z: cz };
}

/**
 * 毛绒壳（plush.ts 的 furPart）：一个零件 8～14 层网格，形状一样，毛往外鼓是着色器做的。量轮廓时只取最里层（uShell 0）
 * 代表这个零件、在 CPU 上照着色器加毛的偏移；其余层跳过（架构师 12-23：原来每层都投一遍顶点，结果一样）。
 * 'skip' = 外面的壳；null = 不是毛（眼睛、嘴、装扮）
 */
function furOf(m: THREE.Mesh): { len: number; sway: THREE.Vector3 } | null | 'skip' {
  const u = (m.material as THREE.ShaderMaterial).uniforms;
  if (!u?.uShell) return null;
  if (u.uShell.value > 0) return 'skip';
  return { len: u.uLen?.value ?? 0, sway: u.uSway?.value ?? new THREE.Vector3() };
}
/**
 * 看得见的毛边在第几层：外层只剩稀疏的毛尖（片元着色器按 uShell² 丢掉大半），轮廓看上去在七成左右。
 * 测试员按 STYLE 13.8 量“尖离含毛脸外沿 6～8”后可以调这个数
 */
const FUR_EDGE = 0.7;
const _n = new THREE.Vector3();
const _rc = new THREE.Vector3();
const _ro = new THREE.Vector2();
/** 网格的每个顶点（世界坐标，含毛的偏移）写进 out 再调 fn */
function forEachFurVertex(m: THREE.Mesh, out: THREE.Vector3, fn: () => void) {
  const pos = m.geometry.getAttribute('position');
  const nor = m.geometry.getAttribute('normal');
  const fur = furOf(m);
  const f = fur && fur !== 'skip' && fur.len > 0 ? fur : null;
  for (let i = 0; i < pos.count; i++) {
    out.fromBufferAttribute(pos, i);
    if (f && nor) {
      _n.fromBufferAttribute(nor, i);
      out.addScaledVector(_n, f.len * FUR_EDGE);
      const k = FUR_EDGE * FUR_EDGE;
      out.x += f.sway.x * k;
      out.y += (-0.3 * f.len + f.sway.y) * k;
      out.z += f.sway.z * k;
    }
    out.applyMatrix4(m.matrixWorld);
    fn();
  }
}
/** 从 from 直着走到 p 会不会穿过小屋 */
function crossesHouse(from: Point, p: Point) {
  const H = { x0: PET_HOUSE.x0 - BODY, x1: PET_HOUSE.x1 + BODY, z0: PET_HOUSE.z0 - BODY, z1: PET_HOUSE.z1 + BODY };
  for (let k = 1; k <= 16; k++) {
    const x = from.x + ((p.x - from.x) * k) / 16;
    const z = from.z + ((p.z - from.z) * k) / 16;
    if (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) return true;
  }
  return false;
}
/** 院子里随便一个地方；从 from 直着走过去不能穿过小屋 */
function randomSpot(from: Point): Point {
  const blocked = (p: Point) => crossesHouse(from, p);
  for (let i = 0; i < 40; i++) {
    const x = YARD.x0 + Math.random() * (YARD.x1 - YARD.x0);
    const z = YARD.z0 + Math.random() * (YARD.z1 - YARD.z0);
    const p = clampYard(x, z);
    if (p.x === x && p.z === z && !blocked(p)) return p;
  }
  // 小屋正前方的空地，从哪儿都走得过去
  return { x: PET_DOOR.x - 2, z: PET_DOOR.z + 2.5 };
}

function zzzTex() {
  const c = document.createElement('canvas');
  c.width = 180;
  c.height = 120;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#2c3e66';
  ctx.lineWidth = 6;
  ctx.font = '900 54px sans-serif';
  [
    ['Z', 20, 100],
    ['z', 80, 70],
    ['z', 130, 42],
  ].forEach(([t, x, y]) => {
    ctx.strokeText(String(t), Number(x), Number(y));
    ctx.fillText(String(t), Number(x), Number(y));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
