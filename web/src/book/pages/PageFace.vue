<template>
    <div class="page-face" :class="side" :style="{ background: spec.bg || 'var(--paper)' }">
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
import PrintBlock from './PrintBlock.vue';
import PopLayer from '../items/PopLayer.vue';
import type { PageSpec, PopItem } from '../types';

/** 一页纸：纸色 + 纹理 + 靠书脊的阴影，内容是印刷块或者组件 */
defineProps<{ spec: PageSpec; side: 'left' | 'right'; flat?: boolean; flatItems?: PopItem[] }>();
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
