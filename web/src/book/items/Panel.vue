<template>
    <div v-if="!lifted" class="shadow" :style="shadowStyle" />
    <div class="panel" :class="{ hit: hittable, focus: isFocus, down: !f }" :style="style" :data-hit="hittable ? 1 : undefined" @click="hittable && book.tap(item)">
        <div class="card front" :class="item.pattern ?? 'plain'" :style="{ backgroundColor: item.color }">
            <span v-if="item.emoji" class="emoji">{{ item.emoji }}</span>
            <b v-if="item.lines?.[0]">{{ item.lines[0] }}</b>
            <small v-for="(l, i) in item.lines?.slice(1) ?? []" :key="i">{{ l }}</small>
        </div>
        <div class="card back" :style="{ '--c': item.color || '#efe4cf' }" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useBook } from '../context';
import type { PanelItem } from '../types';

/** 立起来的卡片（墙、书的封面……）：底边中点在 (x, y) */
const props = defineProps<{ item: PanelItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const lifted = computed(() => props.item.w >= 400);
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const style = computed(() => {
    const { x, y, w, h, rot = 0, angle = 90 } = props.item;
    return {
        left: `${x - w / 2}px`,
        top: `${y - h}px`,
        width: `${w}px`,
        height: `${h}px`,
        transform: `rotateZ(${rot}deg) rotateX(${-angle * props.f}deg)`,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
    };
});
const shadowStyle = computed(() => {
    const { x, y, w } = props.item;
    return { left: `${x - w * 0.46}px`, top: `${y - 8}px`, width: `${w * 0.92}px`, height: '16px', opacity: props.f * 0.38 };
});
</script>

<style scoped>
.panel {
    position: absolute;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    transition: transform 1s var(--paper-up);
    pointer-events: none;
}
.panel.down {
    transition: transform 0.6s var(--paper-down);
}
.card {
    position: absolute;
    inset: 0;
    border-radius: 7px 10px 8px 11px;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.front {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 10px;
    color: #fff;
    text-align: center;
    /* 剪口 + 贴地那一段压暗一点（papercraft：底部 11% 压暗 10～14%） */
    box-shadow:
        var(--cut),
        inset 0 -14px 12px -8px rgba(90, 50, 20, 0.16);
}
.front.plain {
    background-image: var(--grain);
}
.front.dots {
    background-image: radial-gradient(rgba(255, 255, 255, 0.35) 3px, transparent 4px), var(--grain);
    background-size:
        34px 34px,
        auto;
}
.front.stripes {
    background-image: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.18) 0 22px, transparent 22px 44px), var(--grain);
}
.front.stars {
    background-image: radial-gradient(#fff6c8 1.5px, transparent 2.5px), radial-gradient(#fff6c8 1px, transparent 2px), var(--grain);
    background-size:
        60px 60px,
        37px 37px,
        auto;
    background-position:
        0 0,
        18px 22px,
        0 0;
}
.back {
    transform: rotateY(180deg);
    background: #efe4cf var(--grain);
    background-color: color-mix(in srgb, var(--c) 55%, #e8d3ac);
    box-shadow: var(--cut);
}
.emoji {
    font-size: 40px;
    line-height: 1;
}
b {
    font-size: 22px;
    font-weight: 900;
    line-height: 1.2;
    text-shadow: 0 1px 0 rgba(0, 0, 0, 0.15);
}
small {
    font-size: 17px;
    font-weight: 700;
    opacity: 0.92;
}
.hit .front {
    pointer-events: auto;
    cursor: pointer;
}
.hit:active .front {
    filter: brightness(0.95);
}
/* 要看的东西：外面一圈暖光一闪一闪（只变透明度；iPad 上 3D 里每帧重画阴影会闪） */
.focus .front::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: 0 0 0 5px rgba(255, 196, 60, 0.9);
    opacity: 0;
    animation: glow 1.1s ease-in-out infinite;
    pointer-events: none;
}
.shadow {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(90, 50, 20, 0.9), transparent);
    transition: opacity 0.6s;
    pointer-events: none;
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
