<template>
    <!-- 互动反馈（2026-12-13）：点对的地方炸开一圈闪光，点错的地方弹出一个晃动的红叉 -->
    <div ref="layer" class="fx-layer">
        <div v-for="b in bursts" :key="b.id" class="burst" :class="b.kind" :style="{ left: b.x + 'px', top: b.y + 'px' }">
            <template v-if="b.kind === 'bad'">
                <span class="cross"><i /><i /></span>
            </template>
            <template v-else>
                <span class="flash" />
                <span class="ring" />
                <span v-for="(p, i) in b.parts" :key="i" class="spark" :style="p">✦</span>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';

type Kind = 'good' | 'small' | 'bad';
interface Burst {
    id: number;
    kind: Kind;
    x: number;
    y: number;
    parts: Record<string, string>[];
}
const bursts = ref<Burst[]>([]);
const layer = ref<HTMLElement | null>(null);
let seq = 0;
const timers = new Set<number>();
const COLORS = ['#ffd54a', '#fff3b0', '#ffb347', '#ffffff', '#7fd8ff'];

/** 在屏幕坐标 (x, y) 炸开一个反馈 */
function burst(kind: Kind, x: number, y: number) {
    const n = kind === 'good' ? 14 : kind === 'small' ? 8 : 0;
    const dist = kind === 'good' ? 120 : 80;
    const parts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
        const d = dist * (0.6 + Math.random() * 0.5);
        return {
            '--dx': `${(Math.cos(a) * d).toFixed(0)}px`,
            '--dy': `${(Math.sin(a) * d).toFixed(0)}px`,
            '--s': (0.7 + Math.random() * 0.8).toFixed(2),
            color: COLORS[i % COLORS.length],
            animationDelay: `${(Math.random() * 0.08).toFixed(2)}s`,
        };
    });
    // 同一处连着点错：先收掉上一个红叉，别叠一堆
    if (kind === 'bad') {
        bursts.value = bursts.value.filter((b) => b.kind !== 'bad');
        // 红叉放在点的地方右上 (+24, −24)，不盖住孩子点的那个东西；离边 ≥ 8（整块 44）（设计总监 数一数第 1 轮）
        const r = layer.value?.getBoundingClientRect();
        const W = r?.width ?? window.innerWidth;
        const H = r?.height ?? window.innerHeight;
        x = Math.max(30, Math.min(W - 30, x + 24));
        y = Math.max(30, Math.min(H - 30, y - 24));
    }
    const b = { id: ++seq, kind, x, y, parts };
    bursts.value.push(b);
    const tm = window.setTimeout(() => {
        timers.delete(tm);
        bursts.value = bursts.value.filter((x) => x.id !== b.id);
    }, 1200);
    timers.add(tm);
}
defineExpose({ burst });
onBeforeUnmount(() => timers.forEach((t) => clearTimeout(t)));
</script>

<style scoped>
.fx-layer {
    position: absolute;
    inset: 0;
    z-index: 60;
    pointer-events: none;
    overflow: hidden;
}
.burst {
    position: absolute;
    width: 0;
    height: 0;
}
/* ---------------- 点对：白光一闪 + 金色光圈 + 星星四散 */
.flash,
.ring {
    position: absolute;
    left: -70px;
    top: -70px;
    width: 140px;
    height: 140px;
    border-radius: 50%;
}
.flash {
    background: radial-gradient(circle, rgba(255, 255, 255, 0.95) 0%, rgba(255, 240, 170, 0.7) 30%, rgba(255, 220, 120, 0) 70%);
    animation: fx-flash 0.55s ease-out forwards;
}
.ring {
    border: 6px solid #ffd54a;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.6);
    animation: fx-ring 0.7s ease-out forwards;
}
.small .flash,
.small .ring {
    left: -50px;
    top: -50px;
    width: 100px;
    height: 100px;
}
.spark {
    position: absolute;
    left: -14px;
    top: -18px;
    width: 28px;
    text-align: center;
    font-size: 30px;
    line-height: 36px;
    text-shadow: 0 0 6px rgba(255, 200, 60, 0.9);
    opacity: 0;
    animation: fx-spark 0.9s cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
}
@keyframes fx-flash {
    0% {
        opacity: 1;
        transform: scale(0.3);
    }
    100% {
        opacity: 0;
        transform: scale(1.5);
    }
}
@keyframes fx-ring {
    0% {
        opacity: 1;
        transform: scale(0.2);
    }
    100% {
        opacity: 0;
        transform: scale(1.7);
    }
}
@keyframes fx-spark {
    0% {
        opacity: 1;
        transform: translate(0, 0) scale(0.3) rotate(0deg);
    }
    60% {
        opacity: 1;
    }
    100% {
        opacity: 0;
        transform: translate(var(--dx), var(--dy)) scale(var(--s)) rotate(160deg);
    }
}
/* ---------------- 点错：奶油圆牌上一个红叉（整块 44：圆 36 + 4 px 圈），放在点的地方右上，轻轻晃一下再淡掉（设计总监 数一数第 1 轮） */
.cross {
    position: absolute;
    left: -18px;
    top: -18px;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: #fffaf0;
    box-shadow:
        0 0 0 4px #e0604a,
        0 4px 0 4px rgba(110, 66, 28, 0.18);
    animation: fx-cross 1.15s ease-out forwards;
}
.cross i {
    position: absolute;
    left: 7px;
    top: 15px;
    width: 22px;
    height: 6px;
    border-radius: 3px;
    background: #d64a3a;
    transform: rotate(45deg);
}
.cross i + i {
    transform: rotate(-45deg);
}
@keyframes fx-cross {
    0% {
        opacity: 0;
        transform: scale(0.2);
    }
    14% {
        opacity: 1;
        transform: scale(1.2);
    }
    22% {
        transform: scale(1) translateX(-5px) rotate(-5deg);
    }
    32% {
        transform: translateX(5px) rotate(5deg);
    }
    42% {
        transform: translateX(-3px) rotate(-3deg);
    }
    52% {
        transform: translateX(0) rotate(0);
    }
    80% {
        opacity: 1;
    }
    100% {
        opacity: 0;
        transform: scale(0.9);
    }
}
@media (prefers-reduced-motion: reduce) {
    .spark,
    .ring {
        display: none;
    }
    /* 红叉只淡入淡出 */
    .cross {
        animation-name: fx-cross-fade;
    }
}
@keyframes fx-cross-fade {
    0% {
        opacity: 0;
    }
    15%,
    80% {
        opacity: 1;
    }
    100% {
        opacity: 0;
    }
}
</style>
