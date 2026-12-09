<template>
    <div class="flat" :class="{ hit: hittable }" :style="style" :data-hit="hittable ? 1 : undefined" @click="hittable && book.tap(item)">
        <PaperImg :asset="item.asset" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PaperImg from './PaperImg.vue';
import { assetCache } from '../assets';
import { useBook } from '../context';
import type { FlatItem } from '../types';

/** 平铺在书页上的纸片：中心在 (x, y) */
const props = defineProps<{ item: FlatItem; index: number; flat?: boolean; f: number }>();
const book = useBook();
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say));
const style = computed(() => {
    const { x, y, w, rot = 0 } = props.item;
    const h = props.item.h ?? w / (assetCache[props.item.asset]?.ratio || 1);
    return { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${rot}deg)` };
});
</script>

<style scoped>
.flat {
    position: absolute;
    pointer-events: none;
}
/* 平铺在书页上的纸片：贴着纸面往右下一点点影子 */
.flat :deep(.paper-img) {
    filter: drop-shadow(1px 1px 0 rgba(110, 66, 28, 0.3));
}
.hit {
    pointer-events: auto;
    cursor: pointer;
}
</style>
