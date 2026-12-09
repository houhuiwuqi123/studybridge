<template>
    <div class="flap" :class="{ focus: isFocus, open: isOpen }" :style="wrapStyle">
        <!-- 盖子下面印的内容 -->
        <div class="under" :class="fit">
            <PrintBlock :print="item.under" compact />
        </div>
        <div class="cover" :class="{ shut: !isOpen }" :style="coverStyle" :data-hit="flat ? undefined : 1" @click="!flat && item.id && book.toggle(item.id)">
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
    // 掀开停在 158°：纸弹簧会冲过头 12%，最多到 177°，不会穿进书页
    transform: `rotateX(${isOpen.value ? 158 : 0}deg) translateZ(1px)`,
    transition: props.flat ? 'none' : undefined,
    // 盖子背面：55% 盖子的颜色 + 45% 牛皮纸色（papercraft：纯牛皮纸的背面像空白卡）
    '--c': props.item.color || '#4a90d9',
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
    background: #fffdf6 var(--grain);
    /* 掀开后露出来的是印在书页上的：压下去一点（里面左上暗、右下亮） */
    box-shadow:
        inset 2px 2px 3px rgba(110, 66, 28, 0.28),
        inset -1px -1px 0 rgba(251, 246, 234, 0.8),
        inset 0 0 0 2px #e6d7bb;
}
.cover {
    position: absolute;
    inset: 0;
    transform-origin: 50% 0;
    transform-style: preserve-3d;
    transition: transform 1s var(--paper-up);
    cursor: pointer;
    pointer-events: auto;
}
/* 盖回去：像纸落回书页 */
.cover.shut {
    transition: transform 0.7s var(--paper-down);
}
.cover-face {
    position: absolute;
    inset: 0;
    border-radius: 9px 12px 10px 13px;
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
    text-shadow: 0 1px 0 rgba(74, 44, 34, 0.35);
    box-shadow: var(--cut), 1px 2px 2px rgba(110, 66, 28, 0.38), 4px 6px 8px rgba(122, 74, 32, 0.18);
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
    background-color: color-mix(in srgb, var(--c) 55%, #e8d3ac);
    box-shadow: var(--cut);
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
