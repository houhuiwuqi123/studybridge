<template>
    <div class="pops" :class="{ flat }" :style="offset ? { transform: `translateX(${-offset}px)` } : undefined">
        <!-- 每件纸片包一层“演员”：讲故事时整件挪位置（走过去 / 开过去）、出场退场、说话时晃 -->
        <div
            v-for="(it, i) in items"
            :key="it.id ?? `${it.kind}-${i}`"
            class="actor"
            :class="{ gone: hidden(it), talking: !!it.id && ctx.talk.value === it.id }"
            :data-actor="it.id"
            :style="actorStyle(it)"
        >
            <div class="gait">
                <component :is="comp[it.kind]" v-bind="bind(it, i)" />
                <div v-if="!flat && it.id && ctx.talk.value === it.id" class="say-mark" :style="{ left: `${it.x}px`, top: `${it.y}px` }">💬</div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import Stand from './Stand.vue';
import Flat from './Flat.vue';
import Box from './Box.vue';
import Blocks from './Blocks.vue';
import Flap from './Flap.vue';
import Wheel from './Wheel.vue';
import Pull from './Pull.vue';
import Sign from './Sign.vue';
import Panel from './Panel.vue';
import type { PopItem } from '../types';
import { useBook } from '../context';

/**
 * 一跨页上的所有纸片机关。flat：画在翻动的那张纸上（全部平躺、不能点）；offset：右页的纸片画在右页上时往左挪 600
 */
const props = defineProps<{ items: PopItem[]; f: number; flat?: boolean; offset?: number; all?: PopItem[] }>();
// 盒子、小方块要知道整页的纸片（看自己是不是被哪个转盘 / 拉条带着）
const ctx = useBook();
const hidden = (it: PopItem) => {
    const v = it.id ? ctx.shown[it.id] : undefined;
    return v === undefined ? !!it.hidden : !v;
};
const actorStyle = (it: PopItem) => {
    const m = it.id ? ctx.moves[it.id] : undefined;
    if (!m) return undefined;
    return { transform: `translate3d(${m.dx}px, ${m.dy}px, 0)`, transitionDuration: props.flat ? '0ms, 0ms' : `${m.ms}ms, 0.3s` };
};
const bind = (it: PopItem, i: number) => ({
    item: it,
    index: i,
    flat: props.flat,
    // 藏着的纸片倒下（再淡出）；出场时淡入再立起来
    f: props.flat || hidden(it) ? 0 : props.f,
    ...(it.kind === 'box' || it.kind === 'blocks' ? { items: props.all ?? props.items } : {}),
});
const comp: Record<PopItem['kind'], Component> = { stand: Stand, flat: Flat, box: Box, blocks: Blocks, flap: Flap, wheel: Wheel, pull: Pull, sign: Sign, panel: Panel };
</script>

<style scoped>
.pops {
    position: absolute;
    left: 0;
    top: 0;
    width: 1200px;
    height: 800px;
    transform-style: preserve-3d;
    pointer-events: none;
}
.pops.flat {
    transform-style: flat;
}
.actor,
.gait {
    position: absolute;
    left: 0;
    top: 0;
    width: 1200px;
    height: 800px;
    transform-style: preserve-3d;
    pointer-events: none;
}
.pops.flat .actor,
.pops.flat .gait {
    transform-style: flat;
}
.actor {
    transition-property: transform, opacity;
    transition-timing-function: cubic-bezier(0.45, 0.05, 0.4, 1), ease;
    transition-duration: 0s, 0.3s;
    opacity: 1;
}
/* 退场：先倒下再淡出 */
.actor.gone {
    opacity: 0;
    transition-delay: 0s, 0.35s;
    transition-duration: 0s, 0.3s;
}
.actor.gone :deep(*) {
    pointer-events: none !important;
}
.actor.talking > .gait {
    animation: talk 0.5s ease-in-out infinite;
}
@keyframes talk {
    50% {
        transform: translateZ(8px);
    }
}
/* 说话的角色头上冒个气泡（立着朝向镜头） */
.say-mark {
    position: absolute;
    width: 60px;
    height: 60px;
    margin-left: 6px;
    font-size: 44px;
    line-height: 60px;
    text-align: center;
    transform-origin: 0 100%;
    transform: translate(0, -60px) rotateX(-90deg) translateY(-150px);
    animation: pop-in 0.3s cubic-bezier(0.3, 1.6, 0.5, 1);
}
@keyframes pop-in {
    from {
        opacity: 0;
    }
}
</style>
