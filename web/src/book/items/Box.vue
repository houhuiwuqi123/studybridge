<template>
    <div v-if="!flat" class="shadow" :style="shadowStyle" />
    <div class="box" :class="{ hit: hittable, focus: isFocus }" :style="boxStyle" :data-hit="hittable ? 1 : undefined" @click="hittable && book.tap(item)">
        <div class="lift" :style="liftStyle">
        <div v-for="s in sides" :key="s.key" class="side" :style="s.style">
            <PaperImg v-if="s.asset" :asset="s.asset" :mirror="s.mirror" />
            <div v-else class="plain" :style="{ background: s.color }" />
        </div>
        <div class="side top" :style="topSt">
            <PaperImg v-if="item.faces.top" :asset="item.faces.top" />
            <div v-else class="plain" :style="{ background: shadeColor(0.25) }" />
        </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PaperImg from './PaperImg.vue';
import { drivenValue, useBook } from '../context';
import { shade, sideStyle, topStyle } from '../faces';
import type { BoxItem, PopItem } from '../types';

/** 立体盒子（校车、房子……）：每个面一张素材；放在转盘上时跟着转盘转 */
const props = defineProps<{ item: BoxItem; index: number; flat?: boolean; f: number; items?: PopItem[] }>();
const book = useBook();
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say || props.item.id));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const shadeColor = (k: number) => shade(props.item.color || '#f5c542', k);

const rot = computed(() => (props.item.rot ?? 0) + (drivenValue(props.items, props.item.id, book.vals) ?? 0));
const boxStyle = computed(() => {
    const { x, y, w, d } = props.item;
    return {
        left: `${x - w / 2}px`,
        top: `${y - d / 2}px`,
        width: `${w}px`,
        height: `${d}px`,
        transform: `rotateZ(${rot.value}deg)`,
    };
});
// 立起来：竖直方向从 0 拉到 1（和转动分开，转盘拖动时不要有延迟）
const liftStyle = computed(() => ({
    transform: `scale3d(1, 1, ${Math.max(props.f, 0.01)})`,
    transition: props.flat ? 'none' : undefined,
    transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
}));
const sides = computed(() => {
    const { w, d, h, faces } = props.item;
    // 右面没单独给图、和左面用同一张：镜像过来（车头才朝同一个方向）
    const mirrorRight = !!faces.left && faces.right === faces.left;
    return [
        { key: 'front', style: sideStyle(w / 2, d, w, h, 0), asset: faces.front, color: shadeColor(0), mirror: false },
        { key: 'back', style: sideStyle(w / 2, 0, w, h, 180), asset: faces.back, color: shadeColor(-0.1), mirror: false },
        { key: 'left', style: sideStyle(0, d / 2, d, h, 90), asset: faces.left, color: shadeColor(-0.15), mirror: false },
        { key: 'right', style: sideStyle(w, d / 2, d, h, -90), asset: faces.right, color: shadeColor(-0.15), mirror: mirrorRight },
    ];
});
const topSt = computed(() => topStyle(0, 0, props.item.w, props.item.d, props.item.h));
const shadowStyle = computed(() => {
    const { x, y, w, d } = props.item;
    const r = Math.max(w, d) * 1.1;
    return { left: `${x - r / 2}px`, top: `${y - r / 2}px`, width: `${r}px`, height: `${r}px`, opacity: props.f * 0.28 };
});
</script>

<style scoped>
.box {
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
.side {
    position: absolute;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.side :deep(.paper-img) {
    filter: none;
}
.plain {
    width: 100%;
    height: 100%;
    border-radius: 4px;
}
.hit .side {
    pointer-events: auto;
    cursor: pointer;
}
.focus .side {
    outline: 3px solid rgba(255, 190, 40, 0.9);
    outline-offset: 2px;
}
.shadow {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(70, 45, 20, 0.85), transparent);
    transition: opacity 0.6s;
    pointer-events: none;
}
</style>
