<template>
    <div class="sign" :class="{ hit: hittable, focus: isFocus, down: !f }" :style="style" :data-hit="hittable ? 1 : undefined" @click="hittable && book.tap(item)">
        <div class="board" :style="{ backgroundColor: item.color || '#fffaf0', color: item.color ? '#fff' : 'var(--ink)' }">{{ item.text }}</div>
        <i class="stick" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useBook } from '../context';
import type { SignItem } from '../types';

/** 立起来的小牌子：底边中点在 (x, y) */
const props = defineProps<{ item: SignItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const w = computed(() => props.item.w ?? Math.max(90, props.item.text.length * 26 + 30));
const style = computed(() => ({
    left: `${props.item.x - w.value / 2}px`,
    top: `${props.item.y - 92}px`,
    width: `${w.value}px`,
    transform: `rotateZ(${props.item.rot ?? 0}deg) rotateX(${-90 * props.f}deg)`,
    transition: props.flat ? 'none' : undefined,
    transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
}));
</script>

<style scoped>
.sign {
    position: absolute;
    height: 92px;
    transform-origin: 50% 100%;
    transition: transform 1s var(--paper-up);
    pointer-events: none;
}
.sign.down {
    transition: transform 0.6s var(--paper-down);
}
.board {
    height: 52px;
    display: grid;
    place-items: center;
    border-radius: 9px 12px 10px 13px;
    font-size: 22px;
    font-weight: 800;
    background-image: var(--grain);
    box-shadow: var(--cut), var(--cut-shadow);
}
.stick {
    display: block;
    width: 8px;
    height: 40px;
    margin: 0 auto;
    background: var(--wood);
    box-shadow: inset 1px 0 0 var(--cut-lit), 0 0 0 1px var(--cut-line);
}
.hit .board {
    pointer-events: auto;
    cursor: pointer;
}
/* 要看的东西：外面一圈暖光一闪一闪（只变透明度；iPad 上 3D 里每帧重画阴影会闪） */
.focus .board {
    position: relative;
}
.focus .board::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: 0 0 0 4px rgba(255, 196, 60, 0.9);
    opacity: 0;
    animation: glow 1.1s ease-in-out infinite;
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
