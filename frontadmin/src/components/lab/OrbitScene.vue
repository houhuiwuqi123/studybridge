<template>
    <div ref="wrap" class="scene">
        <canvas ref="cv" :class="{ pointer: !!hoverKey }" aria-hidden="true" @mousemove="onMove" @mouseleave="onLeave" @click="onClick" />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

/**
 * 星辰轨道动态背景（一个 canvas 画完；动效照 ad_astra.html）
 *   星空：缓缓上升、一明一暗地闪，少数是天蓝色
 *   home：轨道拓扑——十字准线、慢慢转的刻度环（带两个光点）、两条 ±30° 倾斜的椭圆星轨反向旋转（蓝→琥珀渐变）、
 *         六边形内核 + 琥珀虚线环 + 白色核心、四角遥测文字和闪烁的 ACTIVE，整体轻轻上下浮动；
 *         四颗闪耀的星辰（四门课）沿着星轨运转。鼠标放上去时间变慢，点了“跃迁”进去
 *   ambient：星空 + 课程颜色的星云 + 角落里一个慢慢转的大刻度环；进来时有一段跃迁减速（星图页的背景）
 * 省 CPU：最多 30 帧；光晕预先画成小图再贴；看不见（滚出去 / 切走标签页）就停；
 *   系统要求减少动态效果时（Windows 关了“显示动画”）：照样转，但放慢到三分之一、每秒 20 帧，不做跃迁、上下浮动和流星
 */
export interface OrbitStar {
    key: string;
    name: string;
    code: string;
    color: string;
    tagline: string;
    orbit: number;
    phase: number;
}
const props = withDefaults(defineProps<{ mode?: 'home' | 'ambient'; stars?: OrbitStar[]; color?: string; /** 外部（星辰索引）指着的那颗 */ focus?: string | null }>(), {
    mode: 'home',
    stars: () => [],
    color: '#38BDF8',
    focus: null,
});
const emit = defineEmits<{ pick: [string]; hover: [string | null] }>();

const wrap = ref<HTMLDivElement | null>(null);
const cv = ref<HTMLCanvasElement | null>(null);
const hoverKey = ref<string | null>(null);
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const SKY = '#38BDF8';
const AMBER = '#F59E0B';
const TAU = Math.PI * 2;
let ctx: CanvasRenderingContext2D | null = null;
let W = 0;
let H = 0;
let dpr = 1;
let nebula: HTMLCanvasElement | null = null;
const sprites = new Map<string, HTMLCanvasElement>();
/** 一张柔光小图（颜色 → 64px 径向渐变），贴图比每帧建渐变省 */
const glow = (color: string) => {
    let s = sprites.get(color);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, color);
    r.addColorStop(0.25, color + 'aa');
    r.addColorStop(1, color + '00');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
    return s;
};
const hex2 = (a: number) =>
    Math.round(Math.max(0, Math.min(1, a)) * 255)
        .toString(16)
        .padStart(2, '0');

// ---------------------------------------------------------------- 星空（照 ad_astra：往上飘、闪烁）
interface Dot {
    x: number;
    y: number;
    r: number;
    a: number;
    vy: number;
    tw: number;
    accent: boolean;
    px?: number;
    py?: number;
}
let dots: Dot[] = [];
const newDot = (y = Math.random() * H): Dot => ({
    x: Math.random() * W,
    y,
    r: Math.random() * 1.4 + 0.3,
    a: Math.random() * 0.7 + 0.2,
    vy: (Math.random() * 0.15 + 0.03) * 60,
    tw: (Math.random() * 0.02 + 0.005) * 60,
    accent: Math.random() > 0.86,
});
const makeDots = () => {
    const n = Math.min(180, Math.floor((W * H) / 8000));
    dots = Array.from({ length: n }, () => newDot());
};

const paintNebula = () => {
    nebula = document.createElement('canvas');
    nebula.width = Math.max(1, Math.floor(W / 2));
    nebula.height = Math.max(1, Math.floor(H / 2));
    const g = nebula.getContext('2d')!;
    const w = nebula.width;
    const h = nebula.height;
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#05070F');
    bg.addColorStop(0.55, '#0a0f2c');
    bg.addColorStop(1, '#120e34');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const blobs =
        props.mode === 'home'
            ? [
                  { x: 0.67, y: 0.5, r: 0.42, c: SKY, a: '26' },
                  { x: 0.15, y: 0.9, r: 0.45, c: '#6366F1', a: '22' },
                  { x: 0.95, y: 0.05, r: 0.35, c: AMBER, a: '14' },
              ]
            : [
                  { x: 0.78, y: 0.25, r: 0.6, c: props.color, a: '34' },
                  { x: 0.12, y: 0.9, r: 0.5, c: '#6366F1', a: '26' },
              ];
    for (const b of blobs) {
        const r = g.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * Math.max(w, h));
        r.addColorStop(0, b.c + b.a);
        r.addColorStop(1, b.c + '00');
        g.fillStyle = r;
        g.fillRect(0, 0, w, h);
    }
};

// ---------------------------------------------------------------- 轨道拓扑
const geo = () => {
    const wide = W > 900;
    const R = Math.min(wide ? W * 0.25 : W * 0.4, wide ? H * 0.35 : H * 0.3);
    // 整体轻轻上下浮动（ad_astra 的 float）
    const bob = reduced ? 0 : Math.sin(clock * 0.9) * 6;
    return { cx: wide ? W * 0.67 : W * 0.5, cy: (wide ? H * 0.5 : H * 0.62) + bob, R };
};
/** 四条星轨：两条倾斜椭圆（反向旋转）、外圈刻度环、中圈 */
const ORBITS = [
    { kind: 'ellipse', rx: 0.86, ry: 0.33, tilt: -Math.PI / 6, spin: -TAU / 36, along: 0.22 },
    { kind: 'ellipse', rx: 0.86, ry: 0.33, tilt: Math.PI / 6, spin: TAU / 48, along: 0.16 },
    { kind: 'ring', rx: 1, ry: 1, tilt: 0, spin: TAU / 48, along: 0 },
    { kind: 'ring', rx: 0.6, ry: 0.6, tilt: 0, spin: -TAU / 60, along: 0 },
] as const;
/** 某颗星在时间 t 的位置（星轨本身在转，星也沿着星轨走） */
const posAt = (s: OrbitStar, t: number) => {
    const { cx, cy, R } = geo();
    const o = ORBITS[s.orbit % 4];
    const a = s.phase + t * o.along;
    const rot = o.tilt + t * o.spin;
    const x = R * o.rx * Math.cos(a);
    const y = R * o.ry * Math.sin(a);
    return { x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot), depth: o.kind === 'ellipse' ? Math.sin(a) : 0.4 };
};

// ---------------------------------------------------------------- 动画状态
let sim = 0;
let clock = 0;
let timeScale = 1;
let last = 0;
let raf = 0;
let visible = true;
let mouse = { x: 0.5, y: 0.5 };
let hits: { key: string; x: number; y: number; r: number }[] = [];
let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
let nextShoot = 5;
let warp: { start: number; dur: number; cx: number; cy: number; done?: () => void } | null = null;
/** 星图页刚进来时的跃迁减速 */
let arrive = props.mode === 'ambient' && !reduced ? 1 : 0;

/** 减少动态效果时的速度 */
const GENTLE = 0.35;
const draw = (dt: number) => {
    if (!ctx) return;
    if (reduced) dt *= GENTLE;
    clock += dt;
    const focusKey = hoverKey.value ?? props.focus;
    timeScale += ((focusKey ? 0.12 : 1) - timeScale) * Math.min(1, dt * 4);
    sim += dt * timeScale;
    const c = ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (nebula) c.drawImage(nebula, 0, 0, W, H);
    else {
        c.fillStyle = '#05070F';
        c.fillRect(0, 0, W, H);
    }
    drawStars(c, dt);
    drawShooting(c, dt);
    if (props.mode === 'home') drawSystem(c, focusKey);
    else drawAmbientRing(c);

    // 跃迁收尾：一道白光
    if (warp) {
        const wp = Math.min(1, (performance.now() - warp.start) / warp.dur);
        if (wp > 0.7) {
            c.fillStyle = `rgba(235,242,255,${(wp - 0.7) / 0.3})`;
            c.fillRect(0, 0, W, H);
        }
        if (wp >= 1) {
            const done = warp.done;
            warp = null;
            done?.();
        }
    }
};

const drawStars = (c: CanvasRenderingContext2D, dt: number) => {
    const wp = warp ? Math.min(1, (performance.now() - warp.start) / warp.dur) : 0;
    if (arrive > 0) arrive = Math.max(0, arrive - dt * 1.2);
    // 跃迁 / 刚进来：星星从中心往外拉成光线
    const burst = wp * wp * 7 + arrive * arrive * 5;
    const ox = warp ? warp.cx : W / 2;
    const oy = warp ? warp.cy : H / 2;
    const par = { x: (mouse.x - 0.5) * 10, y: (mouse.y - 0.5) * 6 };
    for (const d of dots) {
        if (burst > 0.05) {
            d.x += (d.x - ox) * burst * dt;
            d.y += (d.y - oy) * burst * dt;
        } else {
            d.y -= d.vy * dt;
            d.a += d.tw * dt;
            if (d.a > 0.95 || d.a < 0.2) {
                d.tw = -d.tw;
                d.a = Math.max(0.2, Math.min(0.95, d.a));
            }
        }
        if (d.y < -4 || d.x < -40 || d.x > W + 40 || d.y > H + 40) {
            Object.assign(d, burst > 0.05 ? { ...newDot(), x: ox + (Math.random() - 0.5) * 60, y: oy + (Math.random() - 0.5) * 60 } : newDot(H + 2));
            d.px = d.py = undefined;
            continue;
        }
        const x = d.x - par.x * d.r;
        const y = d.y - par.y * d.r;
        const col = d.accent ? `rgba(56,189,248,${d.a})` : `rgba(248,250,252,${d.a})`;
        if (burst > 0.05 && d.px !== undefined) {
            c.strokeStyle = col;
            c.lineWidth = d.r;
            c.beginPath();
            c.moveTo(d.px, d.py!);
            c.lineTo(x, y);
            c.stroke();
        } else {
            c.fillStyle = col;
            c.beginPath();
            c.arc(x, y, d.r, 0, TAU);
            c.fill();
        }
        d.px = x;
        d.py = y;
    }
};

const drawShooting = (c: CanvasRenderingContext2D, dt: number) => {
    nextShoot -= dt;
    if (!shooting && nextShoot <= 0 && !warp) {
        shooting = { x: Math.random() * W * 0.7, y: Math.random() * H * 0.3, vx: 520 + Math.random() * 200, vy: 200 + Math.random() * 80, life: 1 };
        nextShoot = 7 + Math.random() * 8;
    }
    if (!shooting) return;
    const s = shooting;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt * 1.1;
    const lg = c.createLinearGradient(s.x, s.y, s.x - s.vx * 0.18, s.y - s.vy * 0.18);
    lg.addColorStop(0, `rgba(255,255,255,${Math.max(0, s.life)})`);
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    c.strokeStyle = lg;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(s.x, s.y);
    c.lineTo(s.x - s.vx * 0.18, s.y - s.vy * 0.18);
    c.stroke();
    if (s.life <= 0) shooting = null;
};

const mono = (px: number, weight = 400) => `${weight} ${px}px ui-monospace, "SFMono-Regular", Consolas, monospace`;

const drawSystem = (c: CanvasRenderingContext2D, focusKey: string | null) => {
    const { cx, cy, R } = geo();
    const focusOrbit = props.stars.find((s) => s.key === focusKey)?.orbit;

    // 中心光晕
    c.globalAlpha = 0.55;
    c.drawImage(glow(SKY), cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);
    c.globalAlpha = 1;

    // 十字准线（静止）
    c.save();
    c.setLineDash([3, 3]);
    c.strokeStyle = 'rgba(100,116,139,0.35)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(cx, cy - R * 1.12);
    c.lineTo(cx, cy + R * 1.12);
    c.moveTo(cx - R * 1.12, cy);
    c.lineTo(cx + R * 1.12, cy);
    c.stroke();
    c.restore();

    // 外圈刻度环：慢慢转，上面一个天蓝点、一个琥珀点
    const ringRot = sim * ORBITS[2].spin;
    c.save();
    c.translate(cx, cy);
    c.rotate(ringRot);
    c.setLineDash([6, 8]);
    c.strokeStyle = focusOrbit === 2 ? props.stars.find((s) => s.orbit === 2)!.color + 'cc' : 'rgba(100,116,139,0.6)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, 0, R, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    const sweep = (clock * 1.1) % TAU;
    for (let k = 0; k < 72; k++) {
        const a = (k / 72) * TAU;
        const lit = sweepLit(a, sweep);
        const len = (k % 6 === 0 ? 8 : 4) + lit * 4;
        c.strokeStyle = lit > 0.02 ? `rgba(125,211,252,${0.35 + lit * 0.65})` : 'rgba(148,163,184,0.35)';
        c.beginPath();
        c.moveTo(Math.cos(a) * (R + 3), Math.sin(a) * (R + 3));
        c.lineTo(Math.cos(a) * (R + 3 + len), Math.sin(a) * (R + 3 + len));
        c.stroke();
    }
    if (!reduced) {
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, R, sweep - 0.5, sweep);
        c.closePath();
        c.fillStyle = 'rgba(56,189,248,0.05)';
        c.fill();
        c.strokeStyle = 'rgba(125,211,252,0.35)';
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(Math.cos(sweep) * R, Math.sin(sweep) * R);
        c.stroke();
    }
    c.fillStyle = SKY;
    c.beginPath();
    c.arc(0, -R, 4, 0, TAU);
    c.fill();
    c.fillStyle = AMBER;
    c.beginPath();
    c.arc(R, 0, 3, 0, TAU);
    c.fill();
    c.restore();

    // 中圈（虚点）
    c.save();
    c.translate(cx, cy);
    c.rotate(sim * ORBITS[3].spin);
    c.setLineDash([1, 7]);
    c.lineCap = 'round';
    c.strokeStyle = focusOrbit === 3 ? props.stars.find((s) => s.orbit === 3)!.color + 'cc' : 'rgba(148,163,184,0.4)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, R * ORBITS[3].rx, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    drawPulse(c, R * ORBITS[3].rx, R * ORBITS[3].rx, 1.3 + clock * 0.7, AMBER);
    c.restore();

    // 两条倾斜椭圆星轨，反向旋转（第一条蓝→琥珀渐变）
    for (const oi of [0, 1]) {
        const o = ORBITS[oi];
        c.save();
        c.translate(cx, cy);
        c.rotate(o.tilt + sim * o.spin);
        const on = focusOrbit === oi;
        if (oi === 0) {
            const g = c.createLinearGradient(-R * o.rx, -R * o.ry, R * o.rx, R * o.ry);
            g.addColorStop(0, `rgba(56,189,248,${on ? 1 : 0.8})`);
            g.addColorStop(0.5, `rgba(245,158,11,${on ? 0.9 : 0.6})`);
            g.addColorStop(1, 'rgba(56,189,248,0.12)');
            c.strokeStyle = g;
            c.lineWidth = on ? 2.2 : 1.5;
        } else {
            c.strokeStyle = on ? props.stars.find((s) => s.orbit === 1)!.color + 'dd' : 'rgba(56,189,248,0.4)';
            c.lineWidth = on ? 2 : 1.2;
        }
        c.globalAlpha = on ? 1 : 0.7 + 0.3 * Math.sin(clock * 1.3 + oi * 2.1);
        c.beginPath();
        c.ellipse(0, 0, R * o.rx, R * o.ry, 0, 0, TAU);
        c.stroke();
        c.globalAlpha = 1;
        // 每条星轨上两个光点，一快一慢、方向相反
        drawPulse(c, R * o.rx, R * o.ry, oi * 2 + clock * 0.9, oi === 0 ? SKY : '#A5F3FC');
        drawPulse(c, R * o.rx, R * o.ry, oi * 2 + 3.1 - clock * 0.55, oi === 0 ? AMBER : SKY);
        c.restore();
    }

    // 星辰：后面的先画，再画内核，再画前面的
    const placed = props.stars.map((s, i) => ({ s, i, ...posAt(s, sim) }));
    hits = [];
    for (const p of placed.filter((p) => p.depth < 0)) drawStar(c, p, focusKey);

    // 六边形内核 + 琥珀虚线环 + 白色核心
    const hr = R * 0.35;
    c.save();
    c.translate(cx, cy);
    c.rotate(clock * 0.04);
    c.beginPath();
    for (let k = 0; k < 6; k++) {
        const a = -Math.PI / 2 + (k / 6) * TAU;
        if (k) c.lineTo(Math.cos(a) * hr, Math.sin(a) * hr);
        else c.moveTo(Math.cos(a) * hr, Math.sin(a) * hr);
    }
    c.closePath();
    c.fillStyle = 'rgba(56,189,248,0.06)';
    c.fill();
    c.strokeStyle = SKY;
    c.lineWidth = 1.5;
    c.stroke();
    const beat = clock * 1.6;
    for (let k = 0; k < 6; k++) {
        const a = -Math.PI / 2 + (k / 6) * TAU;
        const vx = Math.cos(a) * hr;
        const vy = Math.sin(a) * hr;
        const on = Math.max(0, 1 - (((beat - k) % 6) + 6) % 6);
        if (on > 0.02) {
            const gr = 14 * on;
            c.drawImage(glow(SKY), vx - gr, vy - gr, gr * 2, gr * 2);
        }
        c.fillStyle = on > 0.02 ? '#E0F2FE' : 'rgba(56,189,248,0.7)';
        c.beginPath();
        c.arc(vx, vy, 1.8 + on * 1.6, 0, TAU);
        c.fill();
    }
    c.rotate(-clock * 0.04 - clock * 0.5);
    c.setLineDash([4, 3]);
    c.strokeStyle = AMBER;
    c.beginPath();
    c.arc(0, 0, R * 0.15, 0, TAU);
    c.stroke();
    c.restore();
    const pulse = 1 + 0.12 * Math.sin(clock * 2);
    c.drawImage(glow('#FFFFFF'), cx - R * 0.12 * pulse, cy - R * 0.12 * pulse, R * 0.24 * pulse, R * 0.24 * pulse);
    c.fillStyle = '#F8FAFC';
    c.beginPath();
    c.arc(cx, cy, R * 0.05, 0, TAU);
    c.fill();

    const fp = placed.find((p) => p.s.key === focusKey);
    if (fp) {
        c.save();
        c.setLineDash([4, 6]);
        c.lineDashOffset = -clock * 30;
        c.strokeStyle = fp.s.color + 'bb';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(fp.x, fp.y);
        c.stroke();
        c.restore();
    }

    for (const p of placed.filter((p) => p.depth >= 0)) drawStar(c, p, focusKey);

    // 四角遥测文字 + 准星角标
    if (W > 700) {
        const L = cx - R * 1.22;
        const T = cy - R * 1.12;
        const Rr = Math.min(W - 16, cx + R * 1.22);
        const B = cy + R * 1.12;
        c.strokeStyle = 'rgba(100,116,139,0.6)';
        c.lineWidth = 1;
        const corner = (x: number, y: number, sx: number, sy: number) => {
            c.beginPath();
            c.moveTo(x, y + sy * 14);
            c.lineTo(x, y);
            c.lineTo(x + sx * 14, y);
            c.stroke();
        };
        corner(L, T, 1, 1);
        corner(Rr, T, -1, 1);
        corner(L, B, 1, -1);
        corner(Rr, B, -1, -1);
        c.font = mono(10);
        c.fillStyle = 'rgba(100,116,139,0.95)';
        c.textAlign = 'left';
        c.fillText('SYS.TELEMETRY // 01', L + 8, T + 16);
        c.fillText('ORBIT: LEO -> MARS', L + 8, T + 29);
        c.fillText('ΔV: 9.4 KM/S | ISP: 380S', L + 8, B - 8);
        c.textAlign = 'right';
        c.fillStyle = SKY;
        c.fillText('ASTRA-CORE v4.2', Rr - 8, B - 8);
        // ACTIVE：琥珀色，点会“ping”
        c.fillStyle = AMBER;
        c.fillText('ACTIVE', Rr - 8, T + 16);
        const tw = c.measureText('ACTIVE').width;
        const dx = Rr - 8 - tw - 8;
        const dy = T + 12.5;
        const ping = (clock % 1.4) / 1.4;
        c.beginPath();
        c.arc(dx, dy, 2.5, 0, TAU);
        c.fill();
        c.strokeStyle = AMBER + hex2(1 - ping);
        c.beginPath();
        c.arc(dx, dy, 2.5 + ping * 6, 0, TAU);
        c.stroke();
        c.textAlign = 'left';
    }
};

const drawStar = (c: CanvasRenderingContext2D, p: { s: OrbitStar; i: number; x: number; y: number; depth: number }, focusKey: string | null) => {
    const { s, i, x, y, depth } = p;
    const on = s.key === focusKey;
    const sc = (0.8 + 0.3 * (depth + 1) / 2) * (on ? 1.35 : 1);
    const dim = 0.6 + 0.4 * (depth + 1) / 2;
    // 尾迹：沿星轨往回几段，越远越淡
    for (let k = 1; k <= 9; k++) {
        const q = posAt(s, sim - k * 0.16);
        c.fillStyle = s.color + hex2(0.6 * (1 - k / 9) * dim);
        c.beginPath();
        c.arc(q.x, q.y, 2.6 * sc * (1 - k / 12), 0, TAU);
        c.fill();
    }
    const twinkle = 1 + 0.15 * Math.sin(clock * 2.6 + i * 1.7);
    const halo = 44 * sc * twinkle;
    c.globalAlpha = dim;
    c.drawImage(glow(s.color), x - halo, y - halo, halo * 2, halo * 2);
    c.drawImage(glow('#FFFFFF'), x - halo * 0.3, y - halo * 0.3, halo * 0.6, halo * 0.6);
    // 十字光芒（闪的时候伸缩）
    const L = 20 * sc * twinkle;
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x - L, y);
    c.lineTo(x + L, y);
    c.moveTo(x, y - L);
    c.lineTo(x, y + L);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.3)';
    c.beginPath();
    c.moveTo(x - L * 0.45, y - L * 0.45);
    c.lineTo(x + L * 0.45, y + L * 0.45);
    c.moveTo(x + L * 0.45, y - L * 0.45);
    c.lineTo(x - L * 0.45, y + L * 0.45);
    c.stroke();
    // 波纹（ping）
    const ping = ((clock + i * 0.6) % 2.2) / 2.2;
    c.strokeStyle = s.color + hex2(0.8 * (1 - ping));
    c.beginPath();
    c.arc(x, y, 8 * sc + ping * 24 * sc, 0, TAU);
    c.stroke();
    c.globalAlpha = 1;
    // 名字 + 编号
    const lx = x + 18 * sc;
    const ly = y - 12 * sc;
    c.font = `600 ${on ? 15 : 13}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    c.fillStyle = `rgba(248,250,252,${dim})`;
    c.fillText(s.name, lx, ly);
    c.font = mono(10);
    c.fillStyle = s.color;
    c.fillText(s.code, lx, ly + 14);
    if (on) {
        c.font = '12px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
        c.fillStyle = 'rgba(226,232,240,0.95)';
        c.fillText(s.tagline, lx, ly + 31);
        c.fillStyle = s.color;
        c.fillText('点击进入 →', lx, ly + 48);
    }
    hits.push({ key: s.key, x, y, r: 30 * sc });
};

/** 星图页：右上角一个很大、很淡、慢慢转的刻度环，和首页呼应 */
const drawAmbientRing = (c: CanvasRenderingContext2D) => {
    const cx = W * 0.9;
    const cy = H * 0.12;
    const r = Math.max(W, H) * 0.42;
    c.save();
    c.translate(cx, cy);
    c.rotate(clock * (TAU / 90));
    c.setLineDash([6, 10]);
    c.strokeStyle = props.color + '40';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    const sweep = (clock * 0.6) % TAU;
    for (let k = 0; k < 120; k++) {
        const a = (k / 120) * TAU;
        const lit = sweepLit(a, sweep);
        const len = (k % 10 === 0 ? 10 : 4) + lit * 5;
        c.strokeStyle = lit > 0.02 ? props.color + hex2(0.25 + lit * 0.6) : 'rgba(148,163,184,0.18)';
        c.beginPath();
        c.moveTo(Math.cos(a) * (r + 4), Math.sin(a) * (r + 4));
        c.lineTo(Math.cos(a) * (r + 4 + len), Math.sin(a) * (r + 4 + len));
        c.stroke();
    }
    c.fillStyle = props.color;
    c.beginPath();
    c.arc(0, r, 4, 0, TAU);
    c.fill();
    c.restore();
};

/** 刻度在扫描线后面多远：刚扫过最亮（1），往后慢慢暗到 0 */
const sweepLit = (a: number, sweep: number) => {
    const d = (((sweep - a) % TAU) + TAU) % TAU;
    return d < 1.4 ? 1 - d / 1.4 : 0;
};
/** 沿着（已经旋转好的）椭圆跑的一个小光点，后面拖一小段渐隐的尾巴 */
const drawPulse = (c: CanvasRenderingContext2D, rx: number, ry: number, a: number, color: string) => {
    for (let k = 7; k >= 0; k--) {
        const t = a - k * 0.035;
        const x = rx * Math.cos(t);
        const y = ry * Math.sin(t);
        c.fillStyle = color + hex2(k ? 0.55 * (1 - k / 8) : 1);
        c.beginPath();
        c.arc(x, y, k ? 1.8 * (1 - k / 10) : 2.2, 0, TAU);
        c.fill();
    }
    const hx = rx * Math.cos(a);
    const hy = ry * Math.sin(a);
    c.drawImage(glow(color), hx - 9, hy - 9, 18, 18);
};

// ---------------------------------------------------------------- 循环（看不见就停）
const running = () => visible && !document.hidden;
const loop = (t: number) => {
    raf = 0;
    if (!running() && !warp) return;
    if (t - last >= (reduced ? 50 : 33)) {
        const dt = last ? Math.min(0.1, (t - last) / 1000) : 0.033;
        last = t;
        draw(dt);
    }
    raf = requestAnimationFrame(loop);
};
const kick = () => {
    if (!raf && (running() || warp)) {
        last = 0;
        raf = requestAnimationFrame(loop);
    }
};
/** 不动画时（减少动态效果）也要能更新悬停状态 */
const still = () => {
    if (reduced) draw(0);
};

const resize = () => {
    const el = wrap.value;
    const canvas = cv.value;
    if (!el || !canvas) return;
    W = el.clientWidth;
    H = el.clientHeight;
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx = canvas.getContext('2d');
    paintNebula();
    makeDots();
    draw(0);
};

const pickAt = (e: MouseEvent) => {
    const r = cv.value!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return hits.find((h) => (h.x - x) ** 2 + (h.y - y) ** 2 < h.r ** 2)?.key ?? null;
};
const onMove = (e: MouseEvent) => {
    const r = cv.value!.getBoundingClientRect();
    mouse = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    const k = pickAt(e);
    if (k !== hoverKey.value) {
        hoverKey.value = k;
        emit('hover', k);
        still();
    }
};
const onLeave = () => {
    mouse = { x: 0.5, y: 0.5 };
    if (hoverKey.value) {
        hoverKey.value = null;
        emit('hover', null);
        still();
    }
};
const onClick = (e: MouseEvent) => {
    const k = pickAt(e);
    if (k) emit('pick', k);
};

/** 朝某颗星跃迁过去，结束时回调（减少动态效果时直接回调） */
const warpTo = (key: string, done: () => void) => {
    if (reduced || warp) return done();
    const h = hits.find((x) => x.key === key);
    warp = { start: performance.now(), dur: 950, cx: h?.x ?? W / 2, cy: h?.y ?? H / 2, done };
    kick();
};
defineExpose({ warpTo });

watch(
    () => props.focus,
    () => still(),
);
watch(
    () => props.color,
    () => {
        paintNebula();
        arrive = props.mode === 'ambient' && !reduced ? 1 : 0;
        still();
    },
);

let ro: ResizeObserver | null = null;
let io: IntersectionObserver | null = null;
const onVis = () => kick();
onMounted(() => {
    resize();
    ro = new ResizeObserver(() => resize());
    ro.observe(wrap.value!);
    io = new IntersectionObserver(([en]) => {
        visible = en.isIntersecting;
        kick();
    });
    io.observe(wrap.value!);
    document.addEventListener('visibilitychange', onVis);
    kick();
});
onBeforeUnmount(() => {
    cancelAnimationFrame(raf);
    raf = 0;
    ro?.disconnect();
    io?.disconnect();
    document.removeEventListener('visibilitychange', onVis);
});
</script>

<style scoped>
.scene {
    position: absolute;
    inset: 0;
    overflow: hidden;
}
canvas {
    display: block;
}
canvas.pointer {
    cursor: pointer;
}
</style>
