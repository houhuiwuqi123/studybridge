<template>
    <div class="page-face" :class="[side, { 'has-art': !!spec.art }]" :style="{ background: spec.bg || 'var(--paper)' }">
        <div v-if="artStyle" class="art" :style="artStyle" />
        <div class="content">
            <component :is="spec.component" v-if="spec.component" v-bind="spec.props ?? {}" :flat="flat" />
            <template v-else>
                <PrintBlock v-for="(p, i) in spec.prints ?? []" :key="i" :print="p" />
            </template>
        </div>
        <!-- 翻页时：这一半的纸片平躺着画在纸上 -->
        <PopLayer v-if="flatItems?.length" :items="flatItems" :f="0" flat :offset="side === 'right' ? 600 : 0" />
        <i class="gutter" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PrintBlock from './PrintBlock.vue';
import PopLayer from '../items/PopLayer.vue';
import { assetCache } from '../assets';
import type { PageSpec, PopItem } from '../types';

/** 一页纸：纸色 + 纹理 + 靠书脊的阴影，内容是印刷块或者组件；有插图时插图铺满整页，印刷内容浮在上面 */
const props = defineProps<{ spec: PageSpec; side: 'left' | 'right'; flat?: boolean; flatItems?: PopItem[] }>();
const artStyle = computed(() => {
    const k = props.spec.art;
    const url = k ? assetCache[k]?.url : '';
    if (!url) return null;
    // 跨页大图：两倍宽，左页对齐左边、右页对齐右边
    const half = props.spec.artHalf;
    return {
        backgroundImage: `url("${url}")`,
        backgroundSize: half ? '200% 100%' : 'cover',
        backgroundPosition: half === 'right' ? '100% 0' : half === 'left' ? '0 0' : 'center',
    };
});
</script>

<style scoped>
.page-face {
    position: absolute;
    inset: 0;
    overflow: hidden;
}
/* 纸张纹理盖在纸色（可以是花纹）上面 */
.page-face::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--grain);
    pointer-events: none;
}
/* 有插图时纸纹盖在插图上面（像印在纸上），字和纸片再在上面 */
.has-art::before {
    z-index: 1;
}
.art {
    position: absolute;
    inset: 0;
    background-repeat: no-repeat;
}
.has-art .content,
.has-art :deep(.pops) {
    z-index: 2;
}
/* 插图上的标题：贴一张奶油色小纸条，字不和画混在一起 */
.has-art :deep(.p-title) {
    align-self: flex-start;
    padding: 10px 22px 12px;
    border-radius: 14px;
    background: rgba(255, 250, 240, 0.9);
    box-shadow: 0 3px 0 rgba(122, 74, 42, 0.18);
    transform: rotate(-1.2deg);
}
.has-art :deep(.p-title h2) {
    font-size: 34px;
}
.has-art :deep(.p-views) {
    align-self: flex-start;
    padding: 10px 14px;
    border-radius: 10px;
    background: #fffdf8;
    box-shadow:
        0 2px 0 rgba(0, 0, 0, 0.12),
        0 6px 14px rgba(70, 45, 20, 0.22);
}
.has-art :deep(.p-views:nth-child(odd)) {
    transform: rotate(-2deg);
}
.has-art :deep(.p-views:nth-child(even)) {
    transform: rotate(1.6deg) translateX(40px);
}
.left {
    border-radius: 14px 2px 2px 14px;
}
.right {
    border-radius: 2px 14px 14px 2px;
}
.content {
    position: absolute;
    inset: 0;
    padding: 56px 60px 48px;
    display: flex;
    flex-direction: column;
    gap: 22px;
}
.gutter {
    position: absolute;
    z-index: 3;
    top: 0;
    bottom: 0;
    width: 70px;
    pointer-events: none;
}
.left .gutter {
    right: 0;
    background: linear-gradient(to left, rgba(120, 90, 50, 0.22), rgba(120, 90, 50, 0.06) 40%, transparent);
}
.right .gutter {
    left: 0;
    background: linear-gradient(to right, rgba(120, 90, 50, 0.22), rgba(120, 90, 50, 0.06) 40%, transparent);
}
</style>
