<template>
    <!-- 除法竖式 -->
    <figure v-if="el.t === 'vertical' && dv" class="dv" role="img" :aria-label="`竖式 ${el.a} ÷ ${el.b}`">
        <div class="dv-grid" :style="{ '--bc': (el.b ?? '').length, '--n': (el.a ?? '').length }">
            <!-- 商 -->
            <span v-for="q in dv.quotient" :key="`q${q.col}`" class="dv-cell q ink" :style="{ gridRow: 1, gridColumn: col(q.col), animationDelay: `${0.3 + q.col * 0.3}s` }">{{ q.d }}</span>
            <!-- 除数 ) 被除数 -->
            <span class="dv-div" :style="{ gridRow: 2, gridColumn: `1 / span ${(el.b ?? '').length}` }">{{ el.b }}</span>
            <span class="dv-bracket" :style="{ gridRow: 2, gridColumn: (el.b ?? '').length + 1 }" aria-hidden="true" />
            <span v-for="(d, i) in el.a" :key="`a${i}`" class="dv-cell top" :style="{ gridRow: 2, gridColumn: col(i) }">{{ d }}</span>
            <!-- 每一步 -->
            <template v-for="(r, k) in dv.rows" :key="`r${k}`">
                <span
                    v-for="(d, j) in r.text"
                    :key="`r${k}-${j}`"
                    class="dv-cell ink"
                    :class="{ line: r.line }"
                    :style="{ gridRow: 3 + k, gridColumn: col(r.end - r.text.length + 1 + j), animationDelay: `${0.6 + k * 0.35}s` }"
                    >{{ d }}</span
                >
            </template>
        </div>
        <figcaption>{{ el.a }} ÷ {{ el.b }} = {{ dv.q }}<template v-if="dv.r">……{{ dv.r }}</template></figcaption>
    </figure>

    <!-- 竖式 -->
    <div v-else-if="el.t === 'vertical' && vt" class="vt" :style="{ '--cols': vt.width + 1 }" role="img" :aria-label="`竖式 ${el.a} ${el.op} ${el.b}`">
        <div class="vt-row carry">
            <span v-for="c in vt.width + 1" :key="c" class="vt-cell">{{ vt.carry[vt.width + 1 - c] ?? '' }}</span>
        </div>
        <div v-for="(r, i) in vt.rows" :key="i" class="vt-row ink" :class="{ line: r.line, result: r.result }" :style="{ animationDelay: `${i * 0.35}s` }">
            <span v-for="c in vt.width + 1" :key="c" class="vt-cell" :class="{ op: c === 1 && r.op }">{{ cellOf(r, c) }}</span>
        </div>
    </div>

    <!-- 线段图 -->
    <svg v-else-if="el.t === 'bars' && bars" class="fig" :viewBox="`0 0 ${W} ${bars.h}`" :width="W" :height="bars.h" role="img" aria-label="线段图">
        <g v-for="(b, i) in bars.rows" :key="i" :style="{ '--pen': PENS[i % PENS.length] }">
            <text :x="LABEL_W - 10" :y="b.y + 5" text-anchor="end" class="lbl">{{ b.label }}</text>
            <line class="draw pen" pathLength="1" :x1="LABEL_W" :y1="b.y" :x2="LABEL_W + b.parts * bars.unit" :y2="b.y" :style="{ animationDelay: `${i * 0.4}s` }" />
            <line v-for="k in b.parts + 1" :key="k" class="pen tick" :x1="LABEL_W + (k - 1) * bars.unit" :x2="LABEL_W + (k - 1) * bars.unit" :y1="b.y - (k === 1 || k === b.parts + 1 ? 9 : 6)" :y2="b.y + (k === 1 || k === b.parts + 1 ? 9 : 6)" />
            <g v-for="(br, j) in b.braces" :key="j">
                <path class="draw brace" pathLength="1" :d="br.d" :style="{ animationDelay: `${0.6 + j * 0.3}s` }" />
                <text :x="br.x" :y="br.ty" text-anchor="middle" class="note">{{ br.text }}</text>
            </g>
        </g>
        <text v-if="el.unit" :x="LABEL_W" :y="bars.h - 6" class="unit">{{ el.unit }}</text>
    </svg>

    <!-- 数轴 -->
    <svg v-else-if="el.t === 'numberline' && nl" class="fig" :viewBox="`0 0 ${W} ${nl.h}`" :width="W" :height="nl.h" role="img" aria-label="数轴">
        <line class="draw axis" pathLength="1" :x1="PAD - 8" :y1="nl.y" :x2="W - PAD + 14" :y2="nl.y" />
        <polyline class="axis" fill="none" :points="`${W - PAD + 6},${nl.y - 5} ${W - PAD + 14},${nl.y} ${W - PAD + 6},${nl.y + 5}`" />
        <g v-for="t in nl.ticks" :key="t.x">
            <line class="axis" :x1="t.x" :x2="t.x" :y1="nl.y - 6" :y2="nl.y + 6" />
            <text v-if="t.label !== ''" :x="t.x" :y="nl.y + 22" text-anchor="middle" class="num">{{ t.label }}</text>
        </g>
        <g v-for="(j, i) in nl.jumps" :key="`j${i}`">
            <path class="draw jump" pathLength="1" :d="j.d" :style="{ animationDelay: `${0.4 + i * 0.5}s` }" />
            <polyline class="jump head" fill="none" :points="j.head" />
            <text :x="j.mx" :y="j.my" text-anchor="middle" class="note">{{ j.text }}</text>
        </g>
        <g v-for="(m, i) in nl.marks" :key="`m${i}`">
            <circle :cx="m.x" :cy="nl.y" r="4.5" class="dot" />
            <text :x="m.x" :y="nl.y - 12" text-anchor="middle" class="note">{{ m.text }}</text>
        </g>
    </svg>

    <!-- 几何图形 -->
    <figure v-else-if="el.t === 'shape' && shape" class="shape">
        <svg class="fig" viewBox="0 0 300 190" width="300" height="190" role="img" :aria-label="el.text || '图形'">
            <component :is="p.tag" v-for="(p, i) in shape.paths" :key="i" v-bind="p.attrs" class="draw pen" :class="p.cls" pathLength="1" :style="{ animationDelay: `${i * 0.25}s`, '--pen': PENS[0] }" />
            <text v-for="(t, i) in shape.labels" :key="`t${i}`" :x="t.x" :y="t.y" :text-anchor="t.anchor ?? 'middle'" class="note">{{ t.text }}</text>
        </svg>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>

    <!-- 分数图 -->
    <figure v-else-if="el.t === 'fraction' && el.fracs?.length" class="frac">
        <div class="frac-row">
            <div v-for="(f, i) in el.fracs" :key="i" class="frac-one">
                <svg v-if="el.shape !== 'bar'" viewBox="-60 -60 120 120" width="112" height="112" role="img" :aria-label="`${f.parts}分之${f.fill}`">
                    <path v-for="k in f.parts" :key="k" :d="sector(k - 1, f.parts)" class="piece" :class="{ on: k <= f.fill }" :style="{ animationDelay: `${i * 0.3 + k * 0.08}s` }" />
                </svg>
                <svg v-else :viewBox="`0 0 ${BAR_W} 40`" :width="BAR_W" height="40" role="img" :aria-label="`${f.parts}分之${f.fill}`">
                    <rect v-for="k in f.parts" :key="k" :x="2 + ((k - 1) * (BAR_W - 4)) / f.parts" y="4" :width="(BAR_W - 4) / f.parts" height="32" class="piece" :class="{ on: k <= f.fill }" :style="{ animationDelay: `${i * 0.3 + k * 0.08}s` }" />
                </svg>
                <MathText class="frac-label" :text="`${f.fill}/${f.parts}`" />
            </div>
        </div>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>

    <!-- 方格图 -->
    <figure v-else-if="el.t === 'grid' && el.grid" class="gridfig">
        <svg :viewBox="`0 0 ${el.grid.cols * cell + 4} ${el.grid.rows * cell + 4}`" :width="el.grid.cols * cell + 4" :height="el.grid.rows * cell + 4" role="img" aria-label="方格图">
            <rect
                v-for="c in el.grid.cols * el.grid.rows"
                :key="c"
                :x="2 + ((c - 1) % el.grid.cols) * cell"
                :y="2 + Math.floor((c - 1) / el.grid.cols) * cell"
                :width="cell"
                :height="cell"
                class="sq"
                :class="{ on: gridOn(c - 1) }"
                :style="{ animationDelay: `${0.2 + (c - 1) * 0.02}s` }"
            />
        </svg>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>

    <!-- 统计图 -->
    <figure v-else-if="el.t === 'chart' && chart" class="chartfig">
        <div v-if="el.chart?.title" class="chart-title">{{ el.chart.title }}</div>
        <svg class="fig" :viewBox="`0 0 ${W} ${CH}`" :width="W" :height="CH" role="img" :aria-label="el.chart?.title || '统计图'">
            <text v-if="el.chart?.unit" :x="CL - 6" y="12" text-anchor="end" class="unit">单位：{{ el.chart.unit }}</text>
            <g v-for="t in chart.ticks" :key="t.v">
                <line :x1="CL" :x2="W - 10" :y1="t.y" :y2="t.y" class="gridline" />
                <text :x="CL - 6" :y="t.y + 4" text-anchor="end" class="num">{{ t.v }}</text>
            </g>
            <line :x1="CL" :y1="CT" :x2="CL" :y2="CB" class="axis" />
            <line :x1="CL" :y1="CB" :x2="W - 10" :y2="CB" class="axis" />
            <template v-if="el.chart?.kind === 'line'">
                <polyline class="draw lineplot" pathLength="1" fill="none" :points="chart.pts.map((p) => `${p.x},${p.y}`).join(' ')" />
                <g v-for="(p, i) in chart.pts" :key="i">
                    <circle :cx="p.x" :cy="p.y" r="4" class="dot" />
                    <text :x="p.x" :y="p.y - 9" text-anchor="middle" class="note">{{ p.v }}</text>
                </g>
            </template>
            <template v-else>
                <g v-for="(p, i) in chart.pts" :key="i">
                    <rect :x="p.x - chart.bw / 2" :y="p.y" :width="chart.bw" :height="CB - p.y" class="barplot" :style="{ animationDelay: `${i * 0.12}s` }" />
                    <text :x="p.x" :y="p.y - 6" text-anchor="middle" class="note">{{ p.v }}</text>
                </g>
            </template>
            <text v-for="(p, i) in chart.pts" :key="`l${i}`" :x="p.x" :y="CB + 18" text-anchor="middle" class="lbl small">{{ p.label }}</text>
        </svg>
    </figure>

    <!-- 钟面 -->
    <figure v-else-if="el.t === 'clock' && clock" class="clock">
        <svg viewBox="-80 -80 160 160" width="170" height="170" role="img" :aria-label="`钟面 ${el.time}`">
            <circle r="74" class="face" />
            <line v-for="k in 60" :key="k" :x1="0" :y1="-70" :x2="0" :y2="k % 5 === 0 ? -61 : -66" class="tick-m" :class="{ big: k % 5 === 0 }" :transform="`rotate(${k * 6})`" />
            <text v-for="k in 12" :key="`n${k}`" :x="Math.sin((k * Math.PI) / 6) * 50" :y="-Math.cos((k * Math.PI) / 6) * 50 + 6" text-anchor="middle" class="clock-num">{{ k }}</text>
            <line x1="0" y1="8" x2="0" y2="-36" class="hand hour" :transform="`rotate(${clock.h})`" />
            <line x1="0" y1="10" x2="0" y2="-56" class="hand minute" :transform="`rotate(${clock.m})`" />
            <circle r="4" class="dot" />
        </svg>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>

    <!-- 人民币 -->
    <figure v-else-if="el.t === 'money' && el.money?.length" class="money">
        <div class="money-row">
            <template v-for="(m, i) in el.money" :key="i">
                <span v-for="k in m.count" :key="k" class="cash ink" :class="cashKind(m.value)" :style="{ animationDelay: `${i * 0.3 + k * 0.1}s` }">{{ m.value }}</span>
            </template>
        </div>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { TalkEl } from '@/api/course';
import MathText from '@/components/course/MathText.vue';
import { longDivision, vertical, type VRow } from '@/utils/talk';

/** 板书上要画的图：竖式、线段图、数轴、几何图形。都由程序按数据画，数字和比例不会错 */
const props = defineProps<{ el: TalkEl }>();
const W = 400;
const LABEL_W = 70;
const PAD = 26;
const PENS = ['var(--tk-pen-0, #2f6fd6)', 'var(--tk-pen-1, #e0533d)', 'var(--tk-pen-2, #2a9d6f)', 'var(--tk-pen-3, #8a5cd0)'];

// ---------------------------------------------------------------- 竖式
const vt = computed(() => (props.el.t === 'vertical' && props.el.a && props.el.b && props.el.op && props.el.op !== '÷' ? vertical(props.el.op, props.el.a, props.el.b) : null));
const dv = computed(() => (props.el.t === 'vertical' && props.el.op === '÷' && props.el.a && Number(props.el.b) > 0 ? longDivision(props.el.a, props.el.b!) : null));
/** 除法竖式里被除数第 i 位所在的列：前面是除数和括号 */
const col = (i: number) => (props.el.b ?? '').length + 2 + i;

// ---------------------------------------------------------------- 分数图、方格图
const BAR_W = 150;
/** 圆平均分成 n 份的第 k 块（从 12 点方向顺时针） */
const sector = (k: number, n: number) => {
    const R = 54;
    if (n === 1) return `M0,${-R} A${R},${R} 0 1 1 -0.01,${-R} Z`;
    const a0 = (k / n) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((k + 1) / n) * Math.PI * 2 - Math.PI / 2;
    const p = (a: number) => `${(Math.cos(a) * R).toFixed(2)},${(Math.sin(a) * R).toFixed(2)}`;
    return `M0,0 L${p(a0)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)} Z`;
};
const cell = computed(() => Math.min(30, Math.floor(380 / Math.max(1, props.el.grid?.cols ?? 1))));
const gridOn = (i: number) => {
    const g = props.el.grid!;
    if (g.fill_cols && g.fill_rows) return i % g.cols < g.fill_cols && Math.floor(i / g.cols) < g.fill_rows;
    return i < g.count;
};

// ---------------------------------------------------------------- 统计图
const CH = 240;
const CL = 46;
const CT = 24;
const CB = CH - 30;
/** 坐标轴的刻度取整：1、2、5 × 10ⁿ */
const niceStep = (max: number) => {
    const raw = max / 5 || 1;
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
};
const chart = computed(() => {
    const c = props.el.chart;
    if (props.el.t !== 'chart' || !c?.values.length) return null;
    const step = niceStep(Math.max(...c.values));
    const top = Math.ceil(Math.max(...c.values) / step) * step || step;
    const y = (v: number) => CB - ((CB - CT) * v) / top;
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => ({ v: Math.round(i * step * 100) / 100, y: y(i * step) }));
    const span = (W - 10 - CL) / c.values.length;
    const pts = c.values.map((v, i) => ({ x: CL + span * (i + 0.5), y: y(v), v, label: c.labels[i] }));
    return { ticks, pts, bw: Math.min(34, span * 0.55) };
});

// ---------------------------------------------------------------- 钟面
const clock = computed(() => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(props.el.time ?? '');
    if (props.el.t !== 'clock' || !m) return null;
    const h = Number(m[1]) % 12;
    const mi = Number(m[2]);
    return { h: (h + mi / 60) * 30, m: mi * 6 };
});

// ---------------------------------------------------------------- 人民币：分、角和 1 元是硬币，其余是纸币
const cashKind = (v: string) => {
    if (/分$|角$/.test(v) || v === '1元') return v.endsWith('分') ? 'coin fen' : v === '1元' ? 'coin yuan' : 'coin jiao';
    return `note n${parseInt(v, 10)}`;
};
/** 第 c 列（从左数，1 是运算符那一列）写什么 */
const cellOf = (r: VRow, c: number) => {
    const w = vt.value!.width;
    if (c === 1) return r.op;
    const fromRight = w + 1 - c - r.shift;
    if (fromRight < 0 || fromRight >= r.text.length) return '';
    return r.text[r.text.length - 1 - fromRight];
};

// ---------------------------------------------------------------- 线段图
const bars = computed(() => {
    const el = props.el;
    if (el.t !== 'bars' || !el.bars?.length) return null;
    const max = Math.max(...el.bars.map((b) => b.parts));
    const unit = Math.min(46, (W - LABEL_W - 18) / max);
    let y = 22;
    const rows = el.bars.map((b, i) => {
        const braces = (el.braces ?? [])
            .filter((x) => x.bar === i)
            .map((x) => {
                const x1 = LABEL_W + x.from * unit;
                const x2 = LABEL_W + x.to * unit;
                const m = (x1 + x2) / 2;
                const y0 = y + 12;
                const d = `M${x1},${y0} Q${x1},${y0 + 9} ${x1 + 7},${y0 + 9} L${m - 7},${y0 + 9} Q${m},${y0 + 9} ${m},${y0 + 17} Q${m},${y0 + 9} ${m + 7},${y0 + 9} L${x2 - 7},${y0 + 9} Q${x2},${y0 + 9} ${x2},${y0}`;
                return { d, x: m, ty: y0 + 33, text: x.text };
            });
        const row = { ...b, y, braces };
        y += braces.length ? 74 : 40;
        return row;
    });
    return { rows, unit, h: y + (el.unit ? 14 : -6) };
});

// ---------------------------------------------------------------- 数轴
const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
const nl = computed(() => {
    const el = props.el;
    const ax = el.axis;
    if (el.t !== 'numberline' || !ax) return null;
    const n = Math.round((ax.to - ax.from) / ax.step);
    const dx = (W - 2 * PAD) / n;
    const x = (v: number) => PAD + ((v - ax.from) / ax.step) * dx;
    const lift = el.jumps?.length ? 58 : 18;
    const y = lift + 26;
    const ticks = Array.from({ length: n + 1 }, (_, i) => ({ x: PAD + i * dx, label: n <= 12 || i % 2 === 0 ? fmt(ax.from + i * ax.step) : '' }));
    const jumps = (el.jumps ?? []).map((j) => {
        const x1 = x(j.from);
        const x2 = x(j.to);
        const mx = (x1 + x2) / 2;
        const top = y - Math.min(46, 16 + Math.abs(x2 - x1) * 0.35);
        // 箭头：沿弧线末端的切线方向
        const tx = x2 - mx;
        const ty = y - top;
        const len = Math.hypot(tx, ty) || 1;
        const ux = tx / len;
        const uy = ty / len;
        const rot = (a: number) => [ux * Math.cos(a) - uy * Math.sin(a), ux * Math.sin(a) + uy * Math.cos(a)];
        const [ax1, ay1] = rot(Math.PI - 0.45);
        const [ax2, ay2] = rot(Math.PI + 0.45);
        const head = `${x2 + ax1 * 9},${y - 2 + ay1 * 9} ${x2},${y - 2} ${x2 + ax2 * 9},${y - 2 + ay2 * 9}`;
        return { d: `M${x1},${y - 2} Q${mx},${top} ${x2},${y - 2}`, head, mx, my: (y + top) / 2 - 6, text: j.text };
    });
    const marks = (el.marks ?? []).map((m) => ({ x: x(m.at), text: m.text }));
    return { y, h: y + 32, ticks, jumps, marks };
});

// ---------------------------------------------------------------- 几何图形
type P = { tag: string; attrs: Record<string, string | number>; cls?: string };
type L = { x: number; y: number; text: string; anchor?: string };
const shape = computed(() => {
    const el = props.el;
    if (el.t !== 'shape') return null;
    const lb = el.labels ?? {};
    const paths: P[] = [];
    const labels: L[] = [];
    const poly = (pts: number[][], cls?: string) => paths.push({ tag: 'polygon', attrs: { points: pts.map((p) => p.join(',')).join(' ') }, cls });
    const line = (x1: number, y1: number, x2: number, y2: number, cls = 'dash') => paths.push({ tag: 'line', attrs: { x1, y1, x2, y2 }, cls });
    switch (el.shape) {
        case 'rect':
        case 'square': {
            const [w, h] = el.shape === 'square' ? [130, 130] : [190, 115];
            const x0 = (300 - w) / 2;
            const y0 = 20;
            poly([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]);
            if (lb.w) labels.push({ x: 150, y: y0 + h + 22, text: lb.w });
            if (lb.h) labels.push({ x: x0 + w + 8, y: y0 + h / 2 + 5, text: lb.h, anchor: 'start' });
            break;
        }
        case 'triangle':
            poly([[45, 160], [255, 160], [120, 30]]);
            line(120, 30, 120, 160);
            if (lb.w) labels.push({ x: 150, y: 182, text: lb.w });
            if (lb.h) labels.push({ x: 126, y: 105, text: lb.h, anchor: 'start' });
            break;
        case 'parallelogram':
            poly([[30, 155], [215, 155], [270, 40], [85, 40]]);
            line(85, 40, 85, 155);
            if (lb.w) labels.push({ x: 122, y: 178, text: lb.w });
            if (lb.h) labels.push({ x: 91, y: 103, text: lb.h, anchor: 'start' });
            break;
        case 'trapezoid':
            poly([[30, 155], [270, 155], [205, 45], [95, 45]]);
            line(95, 45, 95, 155);
            if (lb.top) labels.push({ x: 150, y: 36, text: lb.top });
            if (lb.w) labels.push({ x: 150, y: 178, text: lb.w });
            if (lb.h) labels.push({ x: 101, y: 106, text: lb.h, anchor: 'start' });
            break;
        case 'circle':
            paths.push({ tag: 'circle', attrs: { cx: 150, cy: 92, r: 72 } });
            paths.push({ tag: 'circle', attrs: { cx: 150, cy: 92, r: 2.5 }, cls: 'fill' });
            line(150, 92, 222, 92, 'solid');
            if (lb.r) labels.push({ x: 186, y: 84, text: lb.r });
            if (lb.d) labels.push({ x: 150, y: 184, text: lb.d });
            break;
        case 'cuboid':
        case 'cube': {
            const [w, h, dx, dy] = el.shape === 'cube' ? [110, 110, 45, 32] : [170, 90, 55, 36];
            const x0 = (300 - w - dx) / 2;
            const y0 = 30 + dy;
            poly([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]);
            poly([[x0, y0], [x0 + dx, y0 - dy], [x0 + w + dx, y0 - dy], [x0 + w, y0]]);
            poly([[x0 + w, y0], [x0 + w + dx, y0 - dy], [x0 + w + dx, y0 - dy + h], [x0 + w, y0 + h]]);
            line(x0, y0 + h, x0 + dx, y0 + h - dy);
            line(x0 + dx, y0 + h - dy, x0 + w + dx, y0 + h - dy);
            line(x0 + dx, y0 - dy, x0 + dx, y0 + h - dy);
            if (lb.w) labels.push({ x: x0 + w / 2, y: y0 + h + 20, text: lb.w });
            if (lb.h) labels.push({ x: x0 + w + dx / 2 + 8, y: y0 + h - dy / 2 + 10, text: lb.h, anchor: 'start' });
            if (lb.d) labels.push({ x: x0 - 8, y: y0 + h / 2 + 5, text: lb.d, anchor: 'end' });
            break;
        }
        default:
            return null;
    }
    return { paths, labels };
});
</script>

<style scoped>
.fig {
    display: block;
    max-width: 100%;
    height: auto;
    overflow: visible;
}
.pen {
    stroke: var(--pen, var(--tk-blue, #2f6fd6));
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
    fill: none;
}
.pen.dash,
.dash {
    stroke: var(--tk-red, #e0533d);
    stroke-width: 2;
    stroke-dasharray: 5 5;
}
.pen.solid {
    stroke: var(--tk-red, #e0533d);
    stroke-width: 2;
}
.pen.fill {
    fill: var(--pen, var(--tk-blue, #2f6fd6));
}
.tick {
    stroke-width: 2.4;
}
.brace,
.jump {
    stroke: var(--tk-red, #e0533d);
    stroke-width: 2.2;
    fill: none;
    stroke-linecap: round;
}
.axis {
    stroke: var(--tk-ink, #333);
    stroke-width: 2;
    stroke-linecap: round;
}
.dot {
    fill: var(--tk-red, #e0533d);
}
.lbl,
.note,
.unit,
.num {
    font-family: var(--talk-font);
    font-size: 16px;
    fill: var(--tk-ink, #2b2b2b);
}
.note {
    fill: var(--tk-red, #e0533d);
    font-size: 15px;
}
.num {
    font-family: 'Cambria Math', 'Times New Roman', serif;
    font-size: 14px;
}
.unit {
    font-size: 14px;
    fill: var(--tk-muted, #666);
}
/* 线条一笔画出来；虚线不做描线动画，只淡入 */
.draw {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    animation: draw 0.9s ease-out forwards;
}
.draw.dash {
    stroke-dasharray: 5 5;
    stroke-dashoffset: 0;
    opacity: 0;
    animation: fade 0.5s 0.6s forwards;
}
@keyframes draw {
    to {
        stroke-dashoffset: 0;
    }
}
@keyframes fade {
    to {
        opacity: 1;
    }
}
.shape {
    margin: 0;
}
.shape figcaption {
    font-family: var(--talk-font);
    font-size: 15px;
    color: var(--tk-ink-2, #555);
    text-align: center;
}

/* 竖式 */
.vt {
    display: inline-grid;
    font-family: 'Cambria Math', 'Times New Roman', serif;
    font-size: 26px;
    line-height: 1.25;
    padding: 0 8px;
}
.vt-row {
    display: grid;
    grid-template-columns: repeat(var(--cols), 0.8em);
    justify-items: center;
}
.vt-row.line {
    border-bottom: 2.5px solid var(--tk-ink, #2b2b2b);
    padding-bottom: 2px;
    margin-bottom: 4px;
}
.vt-row.result {
    color: var(--tk-blue, #2f6fd6);
}
.vt-row.carry {
    font-size: 15px;
    line-height: 1;
    height: 16px;
    color: var(--tk-red, #e0533d);
    transform: translateY(6px);
}
.vt-cell.op {
    color: var(--tk-red, #e0533d);
}
.ink {
    opacity: 0;
    animation: ink 0.5s ease-out forwards;
}
@keyframes ink {
    from {
        opacity: 0;
        clip-path: inset(0 100% 0 0);
    }
    to {
        opacity: 1;
        clip-path: inset(0 0 0 0);
    }
}
/* 除法竖式 */
.dv {
    margin: 0;
}
.dv-grid {
    display: inline-grid;
    grid-template-columns: repeat(calc(var(--bc) + 1 + var(--n)), 0.8em);
    grid-auto-rows: 1.3em;
    font-family: 'Cambria Math', 'Times New Roman', serif;
    font-size: 26px;
    line-height: 1.3;
    justify-items: center;
}
.dv-cell.q {
    color: var(--tk-blue, #2f6fd6);
}
.dv-cell.top {
    border-top: 2.5px solid var(--tk-ink, #2b2b2b);
    width: 100%;
    text-align: center;
}
.dv-cell.line {
    border-bottom: 2.5px solid var(--tk-ink, #2b2b2b);
    width: 100%;
    text-align: center;
}
.dv-div {
    justify-self: end;
    padding-right: 2px;
}
/* 除号的弧：括号的右半边，接上被除数上面的横线 */
.dv-bracket {
    justify-self: end;
    width: 0.45em;
    height: 100%;
    border-top: 2.5px solid var(--tk-ink, #2b2b2b);
    border-right: 2.5px solid var(--tk-ink, #2b2b2b);
    border-radius: 0 0.5em 0 0 / 0 100% 0 0;
    transform: translateX(-1px);
}
.dv figcaption,
.frac figcaption,
.gridfig figcaption,
.clock figcaption,
.money figcaption {
    margin-top: 6px;
    font-family: var(--talk-font);
    font-size: 15px;
    color: var(--tk-ink-2, #555);
}

/* 分数图 */
.frac,
.gridfig,
.clock,
.money,
.chartfig {
    margin: 0;
}
.frac-row {
    display: flex;
    gap: 18px;
    align-items: flex-end;
}
.frac-one {
    display: grid;
    justify-items: center;
    gap: 4px;
}
.piece {
    fill: var(--tk-paper, #fff);
    stroke: var(--tk-ink, #2b2b2b);
    stroke-width: 2;
    opacity: 0;
    animation: fade 0.3s forwards;
}
.piece.on {
    fill: var(--tk-accent-a55, rgba(240, 160, 40, 0.55));
}
.frac-label {
    font-size: 20px;
}

/* 方格图 */
.sq {
    fill: var(--tk-paper, #fff);
    stroke: var(--tk-muted, #9aa7bd);
    stroke-width: 1.2;
}
.sq.on {
    fill: var(--tk-blue-a28, rgba(47, 111, 214, 0.28));
    opacity: 0;
    animation: fade 0.25s forwards;
}

/* 统计图 */
.chart-title {
    font-family: var(--talk-font);
    font-size: 17px;
    text-align: center;
    color: var(--tk-ink, #2b2b2b);
}
.gridline {
    stroke: var(--tk-line, #e5e0d2);
    stroke-width: 1;
}
.barplot {
    fill: var(--tk-blue-a70, rgba(47, 111, 214, 0.7));
    transform-box: fill-box;
    transform-origin: bottom;
    transform: scaleY(0);
    animation: grow 0.6s ease-out forwards;
}
.lineplot {
    stroke: var(--tk-blue, #2f6fd6);
    stroke-width: 2.5;
}
.lbl.small {
    font-size: 13px;
}
@keyframes grow {
    to {
        transform: scaleY(1);
    }
}

/* 钟面 */
.face {
    fill: var(--tk-paper, #fff);
    stroke: var(--tk-ink, #2b2b2b);
    stroke-width: 3;
}
.tick-m {
    stroke: var(--tk-muted, #888);
    stroke-width: 1;
}
.tick-m.big {
    stroke: var(--tk-ink, #2b2b2b);
    stroke-width: 2.5;
}
.clock-num {
    font-family: 'Cambria Math', 'Times New Roman', serif;
    font-size: 15px;
    fill: var(--tk-ink, #2b2b2b);
}
.hand {
    stroke-linecap: round;
}
.hand.hour {
    stroke: var(--tk-ink, #2b2b2b);
    stroke-width: 5;
}
.hand.minute {
    stroke: var(--tk-red, #e0533d);
    stroke-width: 3;
}

/* 人民币 */
.money-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.cash {
    display: inline-grid;
    place-items: center;
    font-family: var(--talk-font);
    font-weight: 700;
    color: var(--tk-ink, #3b3220);
}
.cash.coin {
    width: 46px;
    height: 46px;
    border-radius: 50%;
    font-size: 13px;
    border: 2px solid rgba(0, 0, 0, 0.15);
}
.coin.fen {
    background: var(--tk-paper-2, #e8e8e8);
}
.coin.jiao {
    background: var(--tk-accent-line, #f2d27a);
}
.coin.yuan {
    background: var(--tk-line, #d9dde3);
    width: 52px;
    height: 52px;
}
.cash.note {
    width: 86px;
    height: 44px;
    border-radius: 6px;
    font-size: 15px;
    border: 2px solid rgba(0, 0, 0, 0.12);
    background: var(--tk-green-line, #cfe8d4);
}
.note.n5 {
    background: var(--tk-purple-line, #dccbe8);
}
.note.n10 {
    background: var(--tk-blue-line, #c9d8ef);
}
.note.n20 {
    background: var(--tk-line, #e6d3b8);
}
.note.n50 {
    background: var(--tk-green-line, #c3e3cc);
}
.note.n100 {
    background: var(--tk-red-line, #f1c4c0);
}
@media (prefers-reduced-motion: reduce) {
    .piece,
    .sq.on,
    .barplot {
        animation: none;
        opacity: 1;
        transform: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .draw,
    .ink {
        animation: none;
        stroke-dashoffset: 0;
        opacity: 1;
    }
}
</style>
