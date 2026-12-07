<template>
    <div class="flap" :class="{ focus: isFocus, open: isOpen }" :style="wrapStyle">
        <!-- 盖子下面印的内容 -->
        <div class="under" :class="fit">
            <PrintBlock :print="item.under" compact />
        </div>
        <div class="cover" :style="coverStyle" :data-hit="flat ? undefined : 1" @click="!flat && item.id && book.toggle(item.id)">
            <div class="cover-face front" :style="{ backgroundColor: item.color || '#4a90d9' }">
                <b>{{ item.cover }}</b>
                <span class="lift-hint">掀开看看 ↑</span>
            </div>
            <div class="cover-face back" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PrintBlock from '../pages/PrintBlock.vue';
import { useBook } from '../context';
import type { FlapItem } from '../types';

/** 翻盖：铰链在上边，掀开时往远处翻过去，露出下面印的内容 */
const props = defineProps<{ item: FlapItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const isOpen = computed(() => !props.flat && !!props.item.id && !!book.opened[props.item.id]);
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));

const wrapStyle = computed(() => {
    const { x, y, w, h } = props.item;
    return { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px` };
});
/** 盖子下面的字长了就缩小（放不下会被截掉；书是左右滑翻页，翻盖里不能滚） */
const fit = computed(() => {
    const u = props.item.under;
    const n = u && u.t === 'text' ? [...u.text].length : 0;
    return n > 110 ? 'tiny' : n > 60 ? 'small' : '';
});
const coverStyle = computed(() => ({
    transform: `rotateX(${isOpen.value ? 165 : 0}deg) translateZ(1px)`,
    transition: props.flat ? 'none' : undefined,
}));
</script>

<style scoped>
.flap {
    position: absolute;
    transform-style: preserve-3d;
}
.under {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px 12px;
    overflow: hidden;
    text-align: center;
    border-radius: 10px;
    background: #fffdf6;
    box-shadow: inset 0 0 0 2px #e6d7bb;
}
.cover {
    position: absolute;
    inset: 0;
    transform-origin: 50% 0;
    transform-style: preserve-3d;
    transition: transform 0.7s cubic-bezier(0.35, 1.3, 0.5, 1);
    cursor: pointer;
    pointer-events: auto;
}
.cover-face {
    position: absolute;
    inset: 0;
    border-radius: 10px;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.front {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    color: #fff;
    background-image: var(--grain);
    box-shadow:
        0 2px 0 rgba(0, 0, 0, 0.15),
        0 4px 10px rgba(60, 40, 20, 0.25);
}
.front b {
    font-size: 22px;
    letter-spacing: 1px;
}
.lift-hint {
    font-size: 13px;
    opacity: 0.85;
}
.back {
    transform: rotateY(180deg) rotateZ(180deg);
    background: #efe4cf var(--grain);
}
/* 要看的东西：外面一圈暖光一闪一闪（只变透明度；iPad 上 3D 里每帧重画阴影会闪） */
.focus .front::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: 0 0 0 4px rgba(255, 196, 60, 0.9), 0 4px 16px rgba(255, 180, 40, 0.6);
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
/* 盖子下面的字：居中，字小一点、行距紧一点，免得挤到一边或溢出 */
.flap .under :deep(.p-text) {
    width: 100%;
    font-size: 15px;
    line-height: 1.5;
    text-align: center;
}
.flap .under.small :deep(.p-text) {
    font-size: 13px;
    line-height: 1.4;
}
.flap .under.tiny :deep(.p-text) {
    font-size: 11.5px;
    line-height: 1.35;
}
</style>
