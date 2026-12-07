<template>
    <div v-if="!flat" class="shadow" :style="shadowStyle" />
    <div class="blocks" :class="{ hit: hittable, focus: isFocus }" :style="wrapStyle" :data-hit="hittable ? 1 : undefined" @click="hittable && book.tap(item)">
        <div class="lift" :style="liftStyle">
            <div v-for="(fc, i) in faces" :key="i" class="face" :style="fc.style" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { drivenValue, useBook } from '../context';
import { shade, sideStyle, topStyle } from '../faces';
import type { BlocksItem, PopItem } from '../types';

/**
 * 小正方体搭成的形状：只画露在外面的面（挨着别的方块的面不画），顶面亮、侧面暗，像纸折的方块。
 * 拉条 / 转盘带着它时换成 variants 里的第几个形状
 */
const props = defineProps<{ item: BlocksItem; index: number; flat?: boolean; f: number; items?: PopItem[] }>();
const book = useBook();
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say || props.item.id));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));

const cubes = computed(() => {
    const v = drivenValue(props.items, props.item.id, book.vals);
    const list = props.item.variants;
    if (v !== undefined && list?.length) return list[Math.max(0, Math.min(list.length - 1, Math.round(v)))];
    return props.item.cubes;
});
const bounds = computed(() => {
    const c = cubes.value.length ? cubes.value : [[0, 0, 0]];
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});

const faces = computed(() => {
    const s = props.item.size;
    const base = props.item.color || '#4a90d9';
    const { x0, y0 } = bounds.value;
    const has = new Set(cubes.value.map((c) => c.join(',')));
    const at = (x: number, y: number, z: number) => has.has(`${x},${y},${z}`);
    const edge = shade(base, -0.35);
    const paint = (k: number) => ({ background: shade(base, k), boxShadow: `inset 0 0 0 1.5px ${edge}` });
    const out: { style: Record<string, string | number> }[] = [];
    for (const [cx, cy, cz] of cubes.value) {
        const px = (cx - x0) * s;
        const py = (cy - y0) * s;
        const z = cz * s;
        if (!at(cx, cy, cz + 1)) out.push({ style: { ...topStyle(px, py, s, s, z + s), ...paint(0.3) } });
        if (!at(cx, cy + 1, cz)) out.push({ style: { ...sideStyle(px + s / 2, py + s, s, s, 0, z), ...paint(0) } });
        if (!at(cx, cy - 1, cz)) out.push({ style: { ...sideStyle(px + s / 2, py, s, s, 180, z), ...paint(-0.1) } });
        if (!at(cx - 1, cy, cz)) out.push({ style: { ...sideStyle(px, py + s / 2, s, s, 90, z), ...paint(-0.18) } });
        if (!at(cx + 1, cy, cz)) out.push({ style: { ...sideStyle(px + s, py + s / 2, s, s, -90, z), ...paint(-0.18) } });
    }
    return out;
});

const size = computed(() => {
    const { x0, x1, y0, y1 } = bounds.value;
    return { w: (x1 - x0 + 1) * props.item.size, d: (y1 - y0 + 1) * props.item.size };
});
const rot = computed(() => props.item.rot ?? 0);
const wrapStyle = computed(() => ({
    left: `${props.item.x - size.value.w / 2}px`,
    top: `${props.item.y - size.value.d / 2}px`,
    width: `${size.value.w}px`,
    height: `${size.value.d}px`,
    transform: `rotateZ(${rot.value}deg)`,
}));
const liftStyle = computed(() => ({
    transform: `scale3d(1, 1, ${Math.max(props.f, 0.01)})`,
    transition: props.flat ? 'none' : undefined,
    transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
}));
const shadowStyle = computed(() => {
    const r = Math.max(size.value.w, size.value.d) * 1.25;
    return { left: `${props.item.x - r / 2}px`, top: `${props.item.y - r / 2}px`, width: `${r}px`, height: `${r}px`, opacity: props.f * 0.25 };
});
</script>

<style scoped>
.blocks {
    position: absolute;
    transform-style: preserve-3d;
    pointer-events: none;
}
.lift {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
    transition: transform 0.6s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.face {
    position: absolute;
    border-radius: 2px;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.hit .face {
    pointer-events: auto;
    cursor: pointer;
}
.focus .face::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: #fff3c4;
    opacity: 0;
    animation: glow 1.2s ease-in-out infinite;
    pointer-events: none;
}
.shadow {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(70, 45, 20, 0.8), transparent);
    transition: opacity 0.6s;
    pointer-events: none;
}
@keyframes glow {
    50% {
        opacity: 0.32;
    }
}
</style>
