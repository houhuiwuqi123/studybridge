<template>
    <!-- 程序画的星球（设计总监 STYLE 15.5.1 第 1 条）：哑光球 + 左上暖光 + 右下暗面 + 边光 + 纸纹 + 同色淡晕；以后换 ChatGPT 插画 -->
    <span class="planet" :style="{ width: `${box}px`, height: `${box}px`, '--halo': P.base }" :class="{ dim }">
        <svg viewBox="-60 -60 120 120" :width="box" :height="box" aria-hidden="true">
            <defs>
                <radialGradient :id="`hi-${uid}`" cx="30%" cy="28%" r="60%">
                    <stop offset="0" stop-color="#fffaf0" stop-opacity="0.35" />
                    <stop offset="1" stop-color="#fffaf0" stop-opacity="0" />
                </radialGradient>
                <radialGradient :id="`dk-${uid}`" cx="78%" cy="80%" r="70%">
                    <stop offset="0" stop-color="#7a4a2a" stop-opacity="0.25" />
                    <stop offset="0.7" stop-color="#7a4a2a" stop-opacity="0" />
                </radialGradient>
                <clipPath :id="`cl-${uid}`"><circle r="46" /></clipPath>
            </defs>
            <!-- 淡晕：同色 0.15，外扩约 12 pt（150 pt 球） -->
            <circle r="57" :fill="P.base" opacity="0.15" />
            <template v-if="kind === 'ai'">
                <!-- 斜环（后半段在球后面） -->
                <ellipse rx="58" ry="14" fill="none" stroke="#fff4d6" stroke-width="2.5" opacity="0.8" transform="rotate(-18)" />
            </template>
            <circle r="46" :fill="P.base" />
            <g :clip-path="`url(#cl-${uid})`">
                <template v-if="kind === 'ai'">
                    <rect x="-30" y="-24" width="20" height="16" rx="5" :fill="P.light" />
                    <rect x="2" y="-34" width="24" height="18" rx="5" :fill="P.light" />
                    <rect x="-20" y="8" width="26" height="18" rx="5" :fill="P.light" />
                    <rect x="16" y="2" width="16" height="14" rx="4" :fill="P.light" />
                </template>
                <template v-else-if="kind === 'science'">
                    <path :d="gear(-12, -10, 17, 22, 8)" :fill="P.light" />
                    <path :d="gear(20, 18, 11, 15, 7)" :fill="P.light" />
                    <circle cx="-22" cy="22" r="5" :fill="P.dark" opacity="0.35" />
                    <circle cx="24" cy="-22" r="4" :fill="P.dark" opacity="0.35" />
                    <circle cx="-34" cy="-2" r="3" :fill="P.dark" opacity="0.35" />
                </template>
                <template v-else-if="kind === 'robot'">
                    <path d="M-60 -12 Q-20 -24 20 -12 T60 -12 L60 0 Q20 -12 -20 0 T-60 0 Z" :fill="P.light" />
                    <path d="M-60 16 Q-20 4 20 16 T60 16 L60 27 Q20 15 -20 27 T-60 27 Z" :fill="P.light" />
                </template>
                <template v-else>
                    <path d="M-14 -14 m-14 0 a14 14 0 1 0 28 0 a9 9 0 1 0 -18 0 a5 5 0 1 0 10 0" fill="none" stroke="#fff4d6" stroke-width="4.5" stroke-linecap="round" opacity="0.85" />
                    <path d="M18 16 m-11 0 a11 11 0 1 0 22 0 a7 7 0 1 0 -14 0 a4 4 0 1 0 8 0" fill="none" stroke="#fff4d6" stroke-width="4" stroke-linecap="round" opacity="0.85" />
                </template>
                <circle r="46" :fill="`url(#dk-${uid})`" />
                <circle r="46" :fill="`url(#hi-${uid})`" />
            </g>
            <!-- 左上一道奶油边光 -->
            <path d="M-42 -14 A44 44 0 0 1 -14 -42" fill="none" stroke="#fff4d6" stroke-width="2" stroke-linecap="round" opacity="0.3" />
            <template v-if="kind === 'ai'">
                <!-- 环的前半段 + 3 颗黄珠 -->
                <path d="M-55 4 A58 14 0 0 0 55 -4" fill="none" stroke="#fff4d6" stroke-width="2.5" opacity="0.9" transform="rotate(-18)" />
                <g transform="rotate(-18)">
                    <circle cx="-40" cy="10" r="4" fill="#f5c542" />
                    <circle cx="0" cy="14" r="4" fill="#f5c542" />
                    <circle cx="40" cy="10" r="4" fill="#f5c542" />
                </g>
            </template>
            <template v-else-if="kind === 'robot'">
                <!-- 天线 + 小灯泡（“呆毛”） -->
                <path d="M4 -45 Q8 -52 6 -57" fill="none" stroke="#7a4a2a" stroke-width="2.5" stroke-linecap="round" />
                <circle cx="6" cy="-58" r="4.5" fill="#f5c542" />
            </template>
            <template v-else-if="kind === 'ethics'">
                <!-- 0.22 倍大的小卫星（两个在说话） -->
                <circle cx="44" cy="-38" r="10" fill="#e8c26a" />
                <circle cx="41" cy="-41" r="10" :fill="`url(#hi-${uid})`" />
            </template>
        </svg>
        <span class="grain" />
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CourseKey } from '@/utils/academy';

const props = defineProps<{ kind: CourseKey; size: number; dim?: boolean }>();
const uid = `p${props.kind}${Math.random().toString(36).slice(2, 8)}`;

/** 每颗星球的底色、浅一档、深一档（STYLE 15.5.1 表） */
const COLORS: Record<CourseKey, { base: string; light: string; dark: string }> = {
    ai: { base: '#8fb3d9', light: '#b5cde6', dark: '#5f7fa3' },
    science: { base: '#d9785a', light: '#e9a487', dark: '#8a4a34' },
    robot: { base: '#8fb47a', light: '#b3cf9f', dark: '#5f7f4f' },
    ethics: { base: '#e8c26a', light: '#f3dca0', dark: '#a8863c' },
};
const P = computed(() => COLORS[props.kind]);
/** size 是球体直径；画布连淡晕、环、卫星大一圈（viewBox 120、球半径 46） */
const box = computed(() => Math.round((props.size * 120) / 92));

/** 圆齿轮形大陆：齿数 k，内半径 r1、外半径 r2（圆润，不画尖齿） */
function gear(cx: number, cy: number, r1: number, r2: number, k: number) {
    const pts: string[] = [];
    for (let i = 0; i < k * 4; i++) {
        const a = (i / (k * 4)) * Math.PI * 2;
        const r = i % 4 < 2 ? r2 : r1;
        pts.push(`${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`);
    }
    return `M${pts.join(' L')} Z`;
}
</script>

<style scoped>
.planet {
    position: relative;
    display: inline-block;
}
.planet svg {
    display: block;
    overflow: visible;
}
/* 纸纹 0.06：叠在球上（圆形遮罩） */
.grain {
    position: absolute;
    inset: 11.7%;
    border-radius: 50%;
    background: var(--grain);
    opacity: 0.6;
    pointer-events: none;
    mix-blend-mode: multiply;
}
.dim {
    filter: saturate(0.5);
    opacity: 0.55;
}
</style>
