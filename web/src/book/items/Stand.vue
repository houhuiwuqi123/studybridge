<template>
    <div v-if="!lifted" class="shadow" :style="shadowStyle" />
    <div
        class="stand"
        :class="{ hit: hittable, focus: isFocus }"
        :style="standStyle"
        :data-hit="hittable ? 1 : undefined"
        @click="hittable && book.tap(item)"
    >
        <div class="face front">
            <PaperImg :asset="item.asset" />
            <span v-if="item.label" class="tag">{{ item.label }}</span>
        </div>
        <!-- 纸片背面：同样的形状、纸的颜色（转到后面看时） -->
        <div class="face back">
            <div class="back-shape" :style="backStyle" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PaperImg from './PaperImg.vue';
import { assetCache } from '../assets';
import { useBook } from '../context';
import type { StandItem } from '../types';

/** 立起来的纸片：底边中点在 (x, y)；翻开时从平躺（往远处倒）立起来 */
const props = defineProps<{ item: StandItem; index: number; flat?: boolean; f: number }>();
const book = useBook();

const h = computed(() => props.item.h ?? props.item.w / (assetCache[props.item.asset]?.ratio || 1));
const lifted = computed(() => (props.item.lift ?? 0) > 0);
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say || props.item.id));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));

const standStyle = computed(() => {
    const { x, y, w, rot = 0, lift = 0, angle = 90 } = props.item;
    const f = props.f;
    return {
        left: `${x - w / 2}px`,
        top: `${y - h.value}px`,
        width: `${w}px`,
        height: `${h.value}px`,
        transform: `translateZ(${lift * f}px) rotateZ(${rot}deg) rotateX(${-angle * f}deg)`,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${f ? props.index * 70 : 0}ms`,
    };
});
const shadowStyle = computed(() => {
    const { x, y, w } = props.item;
    return {
        left: `${x - w * 0.46}px`,
        top: `${y - 9}px`,
        width: `${w * 0.92}px`,
        height: '18px',
        opacity: props.f * 0.3,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
    };
});
const backStyle = computed(() => {
    const url = assetCache[props.item.asset]?.url;
    return url ? { WebkitMaskImage: `url("${url}")`, maskImage: `url("${url}")` } : {};
});
</script>

<style scoped>
.stand {
    position: absolute;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    transition: transform 0.8s cubic-bezier(0.25, 1.12, 0.4, 1);
    pointer-events: none;
}
.face {
    position: absolute;
    inset: 0;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.back {
    transform: rotateY(180deg);
}
/* 从后面看是镜像的 */
.back-shape {
    width: 100%;
    height: 100%;
    transform: scaleX(-1);
    background: #efe4cf var(--grain);
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
}
.hit .front {
    pointer-events: auto;
    cursor: pointer;
}
.hit:active .front {
    animation: wobble 0.4s;
}
.tag {
    position: absolute;
    left: 50%;
    bottom: -4px;
    transform: translateX(-50%) rotate(-2deg);
    padding: 3px 12px;
    border-radius: 999px;
    background: #fffaf0;
    color: var(--ink);
    font-size: 17px;
    font-weight: 800;
    white-space: nowrap;
    box-shadow:
        0 2px 0 var(--paper-edge),
        0 3px 8px rgba(60, 40, 20, 0.2);
}
/* 要看的纸片：身后一圈暖光一闪一闪（只变透明度；iPad 上 3D 里做滤镜动画会让画面闪） */
.focus .front {
    isolation: isolate;
}
.focus .front::before {
    content: '';
    position: absolute;
    left: -14%;
    right: -14%;
    top: -10%;
    bottom: -6%;
    z-index: -1;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(255, 205, 70, 0.85), rgba(255, 205, 70, 0));
    animation: glow 1.2s ease-in-out infinite;
    pointer-events: none;
}
.shadow {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(70, 45, 20, 0.9), transparent);
    transition: opacity 0.6s;
    pointer-events: none;
}
@keyframes wobble {
    0%,
    100% {
        transform: rotate(0);
    }
    30% {
        transform: rotate(-4deg);
    }
    60% {
        transform: rotate(3deg);
    }
}
@keyframes glow {
    0%,
    100% {
        opacity: 0;
    }
    50% {
        opacity: 1;
    }
}
</style>
