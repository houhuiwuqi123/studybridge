<template>
    <div class="pull" :class="{ focus: isFocus }" :style="wrapStyle">
        <div ref="slotRef" class="slot">
            <span v-for="(s, i) in item.stops" :key="i" class="stop" :class="{ on: i === idx }" :style="{ left: `${pos(i) * 100}%` }">{{ s }}</span>
        </div>
        <div
            class="tab"
            :style="{ left: `${(dragPos ?? pos(idx)) * 100}%`, backgroundColor: item.color || '#e85d4a', transition: dragPos === null ? undefined : 'none' }"
            :data-hit="flat ? undefined : 1"
            @pointerdown="onDown"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="onUp"
        >
            拉 ⇆
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useBook } from '../context';
import type { PullItem } from '../types';

/** 拉条：沿着槽左右拉，松手停在最近的一格；drives 指向的纸片换成第几个形状 */
const props = defineProps<{ item: PullItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const n = computed(() => Math.max(1, props.item.stops.length));
const idx = computed(() => (props.item.id ? Math.round(book.vals[props.item.id] ?? 0) : 0));
const pos = (i: number) => (n.value === 1 ? 0.5 : i / (n.value - 1));

const wrapStyle = computed(() => {
    const { x, y, len } = props.item;
    return { left: `${x - len / 2}px`, top: `${y - 28}px`, width: `${len}px`, height: '56px' };
});

const slotRef = ref<HTMLElement | null>(null);
const dragPos = ref<number | null>(null);
const fraction = (e: PointerEvent) => {
    const r = slotRef.value!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
};
function onDown(e: PointerEvent) {
    if (props.flat || !props.item.id) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragPos.value = fraction(e);
}
function onMove(e: PointerEvent) {
    if (dragPos.value === null || !props.item.id) return;
    dragPos.value = fraction(e);
    const i = Math.round(dragPos.value * (n.value - 1));
    if (i !== idx.value) book.setVal(props.item.id, i);
}
function onUp() {
    dragPos.value = null;
}
</script>

<style scoped>
.pull {
    position: absolute;
}
.slot {
    position: absolute;
    left: 0;
    right: 0;
    top: 22px;
    height: 12px;
    border-radius: 6px;
    background: #6b5440;
    box-shadow: inset 0 2px 3px rgba(0, 0, 0, 0.5);
}
.stop {
    position: absolute;
    top: 22px;
    transform: translateX(-50%);
    font-size: 15px;
    font-weight: 700;
    color: var(--ink-2);
    white-space: nowrap;
}
.stop.on {
    color: var(--red);
}
.tab {
    position: absolute;
    top: 0;
    width: 70px;
    height: 40px;
    margin-left: -35px;
    display: grid;
    place-items: center;
    border-radius: 10px;
    color: #fff;
    font-weight: 800;
    font-size: 16px;
    background-image: var(--grain);
    box-shadow:
        0 3px 0 rgba(0, 0, 0, 0.2),
        0 5px 10px rgba(60, 40, 20, 0.3);
    transition: left 0.3s cubic-bezier(0.3, 1.4, 0.5, 1);
    cursor: grab;
    touch-action: none;
    pointer-events: auto;
}
.focus .tab {
    animation: nudge 1s ease-in-out infinite;
}
@keyframes nudge {
    50% {
        box-shadow:
            0 0 0 5px rgba(255, 196, 60, 0.85),
            0 5px 14px rgba(255, 180, 40, 0.5);
    }
}
</style>
