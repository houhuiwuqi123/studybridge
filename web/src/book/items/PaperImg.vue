<template>
    <img v-if="a" class="paper-img" :class="{ cut: a.cut }" :src="a.url" :alt="a.name" draggable="false" :style="mirror ? 'transform: scaleX(-1)' : ''" />
    <div v-else class="paper-missing">{{ name }}</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { assetCache } from '../assets';

/** 素材库里的一张纸片图；还没取到 / 素材库里没有时显示一张写着名字的白纸。印成纸片的（cut）剪口已经在图里 */
const props = defineProps<{ asset: string; mirror?: boolean }>();
const a = computed(() => assetCache[props.asset] ?? null);
const name = computed(() => (props.asset in assetCache ? props.asset.split('.').pop() : ''));
</script>

<style scoped>
.paper-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: fill;
    pointer-events: none;
    /* 还没印成纸片的：一道深棕细边 + 贴着纸面的一点影子（纸艺画风不用一圈白边） */
    filter: drop-shadow(0 0 0.6px rgba(74, 44, 34, 0.7)) drop-shadow(0 1px 1px rgba(110, 66, 28, 0.35));
}
.paper-img.cut {
    filter: none;
}
.paper-missing {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: #fffdf6;
    color: #b9a78f;
    font-size: 13px;
    border: 1px dashed #d8c7a8;
}
</style>
