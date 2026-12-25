/**
 * papercraft（xikhar/papercraft，MIT，见同目录 LICENSE）的 paperkit-3d.js 里 3D 舞台用到的部分（2026-12-09）。
 * 三个 .js 原样照搬，只把 `from 'three'` 改成 `from 'three-stage'`（舞台单独用一份 three r187：
 * 软影子会改 three 全局的着色器代码，和小屋、学习助手用的 three 0.170 分开，互不影响）。
 */
import type * as THREE from 'three-stage';

export interface PaperTextures {
  sheet: HTMLCanvasElement;
  map: THREE.Texture;
  normalMap: THREE.Texture;
}
export function paperTextures(renderer: THREE.WebGLRenderer, opts?: { color?: string; seed?: number; size?: number; unitsPerTile?: number; normalStrength?: number; fibres?: number; mottle?: number }): PaperTextures;
export function paperMaterial(opts?: { color?: string; map?: THREE.Texture | null; normalMap?: THREE.Texture | null; normalScale?: number; side?: THREE.Side; emissive?: string | null; emissiveIntensity?: number; alphaTest?: number; transparent?: boolean }): THREE.Material;
export const PAPER_LIGHT: { leak: { value: THREE.Color }; wrap: { value: number } };
export function setPrintScale(k?: number): void;
export function printScale(): number;

export interface Hinge {
  group: THREE.Group;
  pivot: THREE.Group;
  /** 立好时的角度（studybridge） */
  readonly rest: number;
  open: number;
  pending: boolean;
  sway: number;
  onStart: ((h: Hinge) => void) | null;
  set(open: number, delay?: number): void;
  reset(p?: number): void;
  update(dt: number): number;
  readonly p: number;
}
export function hinge(child: THREE.Object3D, opts?: { at?: THREE.Vector3; yaw?: number; open?: number; size?: number; flat?: number; rest?: number; delay?: number }): Hinge;

export function imageCard(
  img: HTMLImageElement | HTMLCanvasElement,
  opts?: {
    height?: number;
    paper?: PaperTextures | null;
    thickness?: number;
    back?: 'kraft' | 'mirror' | HTMLImageElement | HTMLCanvasElement;
    backColor?: string | null;
    edgeColor?: string | null;
    alphaTest?: number;
    flipX?: boolean;
    contact?: number;
    tooth?: number;
    maxPx?: number;
    cross?: boolean;
    angle?: number;
    rim?: number;
    glow?: HTMLImageElement | HTMLCanvasElement | null;
    glowIntensity?: number;
  },
): THREE.Group;

export function paperLights(
  scene: THREE.Scene,
  opts?: { key?: string; keyIntensity?: number; keyDir?: number[]; fill?: string; fillIntensity?: number; fillDir?: number[]; sky?: string; ground?: string; skyIntensity?: number; target?: THREE.Vector3; shadowExtent?: number; mapSize?: number; distance?: number },
): { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; sky: THREE.HemisphereLight };
export function enableSoftShadows(light: THREE.DirectionalLight, opts?: { softness?: number; maxPenumbra?: number; minPenumbra?: number; sheet?: number; blockerSamples?: number; filterSamples?: number }): boolean;
export function fitShadow(lights: { key: THREE.DirectionalLight; fill?: THREE.DirectionalLight }, center: THREE.Vector3): void;

export class PaperPost {
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts?: Record<string, unknown>);
  o: Record<string, unknown> & { taps: number; maxBlur: number };
  focus: THREE.Vector3;
  bandScale?: number;
  magnify?: number;
  apply(): void;
  setSize(w: number, h: number): void;
  render(time?: number): void;
  dispose(): void;
}

export function windSway(t: number, x: number, z: number, opts?: { amp?: number; hz?: number; phase?: number; dir?: number; heroHeight?: number }): number;
