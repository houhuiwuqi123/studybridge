import * as THREE from 'three-stage';
import { imageCard, type PaperTextures } from '../vendor/papercraft/paperkit-3d.js';

/**
 * 纸偶：用 ChatGPT 出的部件图拼成的 3D 小纸模（2026-12-09，art-work/chatgpt-image → public/stage/kids/）。
 * 每个部件都是有厚度的纸卡：身子、头的正面卡背面印着背面图；两条腿各在自己的胯关节上，胳膊在肩关节上（走路时摆）；
 * 头在领子后面一点。侧面图没用上：从上往下看时侧面卡会在头顶冒出一根刺，所以纸偶只侧身一点（见 engine.walkTo）。
 */
export const KID_PARTS = ['head', 'head_back', 'torso', 'torso_back', 'arm', 'leg_l', 'leg_r'] as const;
export type KidPart = (typeof KID_PARTS)[number];

export interface KidDef {
  /** public/stage/ 下的文件夹 */
  dir: string;
  name: string;
  height: number;
}
/** 故事里的三个孩子；大模型写的脚本用的素材名（person.kid-blue……）也认 */
export const KIDS: Record<string, KidDef> = {
  'kid.xiaoming': { dir: 'kids/xiaoming', name: '小明', height: 3.8 },
  'kid.xiaohong': { dir: 'kids/xiaohong', name: '小红', height: 3.8 },
  'kid.xiaoxing': { dir: 'kids/xiaoxing', name: '小星', height: 3.3 },
};
const ALIAS: Record<string, string> = { 'person.kid-blue': 'kid.xiaoming', 'person.kid-red': 'kid.xiaohong', 'academy.bot': 'kid.xiaoxing' };
export const kidKey = (asset: string) => (KIDS[asset] ? asset : ALIAS[asset] && KIDS[ALIAS[asset]] ? ALIAS[asset] : '');

export function kidModel(img: Record<KidPart, HTMLImageElement>, paper: PaperTextures, height = 3.8) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const ph = (n: KidPart) => img[n].naturalHeight;
  const pw = (n: KidPart) => img[n].naturalWidth;
  const s = height / (ph('leg_l') * 0.88 + ph('torso') * 0.95 + ph('head') * 0.86); // 每个图片像素多少个单位
  const T = 0.05;
  const part = (n: KidPart, h: number, o: Parameters<typeof imageCard>[1] = {}) => imageCard(img[n], { height: h, paper, thickness: T, contact: 0, ...o });
  const put = (m: THREE.Object3D, { x = 0, y = 0, z = 0, parent = body as THREE.Object3D } = {}) => {
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const legH = ph('leg_l') * s;
  const torsoH = ph('torso') * s;
  const headH = ph('head') * s;
  const torsoW = pw('torso') * s;
  const hipY = legH * 0.96;
  const torsoY = legH * 0.86;
  const torsoTop = torsoY + torsoH;
  const headY = torsoTop - headH * 0.14;
  // 腿：一双腿的图切成两条，各挂在自己的胯上，在身子后面
  const pairW = (pw('leg_l') + pw('leg_r')) * s;
  const legs = (['leg_l', 'leg_r'] as const).map((n, i) => {
    const w = pw(n) * s;
    const hip = put(new THREE.Group(), { x: i ? pairW / 2 - w / 2 : -pairW / 2 + w / 2, y: hipY, z: -0.14 });
    put(part(n, legH, { back: 'mirror' }), { y: -hipY, parent: hip });
    return hip;
  });
  put(part('torso', torsoH, { back: img.torso_back }), { y: torsoY });
  put(part('head', headH, { back: img.head_back }), { y: headY, z: -0.07 });
  // 胳膊：挂在肩上，压在身子两边印着的袖子上
  const armH = ph('arm') * s;
  const armW = pw('arm') * s;
  const arms = [-1, 1].map((side) => {
    const sh = put(new THREE.Group(), { x: side * (torsoW / 2 - armW * 0.55), y: torsoTop - torsoH * 0.12, z: 0.06 });
    put(part('arm', armH, { flipX: side > 0, back: 'mirror' }), { y: -armH * 0.92, parent: sh });
    return sh;
  });
  // 迈步：腿按走过的路程摆（踩在地上的那只脚不打滑），胳膊反着摆，身子轻轻一颠
  const stepLen = 1.1;
  const R = stepLen / (2 * hipY);
  const leg = (p: number, gait: number) => {
    const u = (p / Math.PI) % 2;
    const A = gait * R;
    if (u >= 1) return A * (3 - 2 * u);
    const e = u * u * (3 - 2 * u);
    return A * (2 * e - 1);
  };
  const stride = (walked: number, gait: number) => {
    const p = (walked / stepLen) * Math.PI;
    const l0 = leg(p, gait);
    const l1 = leg(p + Math.PI, gait);
    legs[0].rotation.x = -l0;
    legs[1].rotation.x = -l1;
    arms[0].rotation.x = l0 * 0.7;
    arms[1].rotation.x = l1 * 0.7;
    body.position.y = Math.abs(Math.sin(p)) * 0.05 * gait;
  };
  return { node: g, stride };
}
