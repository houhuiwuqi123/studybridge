<template>
    <div class="wheel" :class="{ focus: isFocus }" :style="wrapStyle">
        <div
            ref="discRef"
            class="disc"
            :style="discStyle"
            :data-hit="flat ? undefined : 1"
            @pointerdown="onDown"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="onUp"
        >
            <span v-for="(m, i) in marks" :key="i" class="mark" :style="markStyle(i)">{{ m }}</span>
            <i ref="hubRef" class="hub" />
        </div>
        <!-- 固定不动的指针：转盘转到哪一格，看指针 -->
        <div class="pointer" />
        <div class="hint">⟲ 转一转 ⟳</div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useBook } from '../context';
import type { WheelItem } from '../types';

/** 转盘：平铺在书页上，手指 / 鼠标按住拖着转；drives 指向的纸片跟着一起转 */
const props = defineProps<{ item: WheelItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const angle = computed(() => (props.item.id ? (book.vals[props.item.id] ?? 0) : 0));
const marks = computed(() => props.item.marks ?? []);

const wrapStyle = computed(() => {
    const { x, y, r } = props.item;
    return { left: `${x - r}px`, top: `${y - r}px`, width: `${r * 2}px`, height: `${r * 2}px` };
});
const discStyle = computed(() => ({
    transform: `rotate(${angle.value}deg)`,
    background: `conic-gradient(${props.item.color || '#8e6cc9'} 0 25%, #b9a2e3 0 50%, ${props.item.color || '#8e6cc9'} 0 75%, #b9a2e3 0)`,
}));
const markStyle = (i: number) => {
    const a = (360 / marks.value.length) * i;
    return { transform: `rotate(${a}deg) translateY(${-props.item.r * 0.72}px) ` };
};

const discRef = ref<HTMLElement | null>(null);
const hubRef = ref<HTMLElement | null>(null);
let last: number | null = null;
const pointerAngle = (e: PointerEvent) => {
    const r = hubRef.value!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
};
function onDown(e: PointerEvent) {
    if (props.flat || !props.item.id) return;
    e.stopPropagation();
    discRef.value?.setPointerCapture(e.pointerId);
    last = pointerAngle(e);
}
function onMove(e: PointerEvent) {
    if (last === null || !props.item.id) return;
    const a = pointerAngle(e);
    let d = a - last;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    last = a;
    book.setVal(props.item.id, angle.value + d);
}
function onUp() {
    last = null;
}
</script>

<style scoped>
.wheel {
    position: absolute;
    transform-style: preserve-3d;
}
.disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow:
        0 0 0 6px #fffaf0,
        0 3px 0 6px #e3d3b6,
        0 6px 14px 6px rgba(60, 40, 20, 0.2);
    cursor: grab;
    touch-action: none;
    pointer-events: auto;
}
.disc:active {
    cursor: grabbing;
}
.mark {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 40px;
    margin: -12px 0 0 -20px;
    text-align: center;
    color: #fff;
    font-weight: 800;
    font-size: 18px;
}
.hub {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 16px;
    height: 16px;
    margin: -8px;
    border-radius: 50%;
    background: #fffaf0;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
}
.pointer {
    position: absolute;
    left: 50%;
    bottom: -22px;
    margin-left: -12px;
    border: 12px solid transparent;
    border-bottom: 18px solid var(--red);
    border-top: 0;
}
.hint {
    position: absolute;
    left: 50%;
    bottom: -52px;
    transform: translateX(-50%);
    white-space: nowrap;
    font-size: 16px;
    font-weight: 800;
    color: var(--ink-2);
}
/* 要看的东西：外面一圈暖光一闪一闪（只变透明度；iPad 上 3D 里每帧重画阴影会闪） */
.focus .disc::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: 0 0 0 12px rgba(255, 196, 60, 0.85), 0 6px 20px 8px rgba(255, 180, 40, 0.5);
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
