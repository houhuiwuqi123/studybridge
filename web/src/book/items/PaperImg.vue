<template>
    <img v-if="a" class="paper-img" :src="a.url" :alt="a.name" draggable="false" :style="mirror ? 'transform: scaleX(-1)' : ''" />
    <div v-else class="paper-missing">{{ name }}</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { assetCache } from '../assets';

/** 素材库里的一张纸片图；还没取到 / 素材库里没有时显示一张写着名字的白纸 */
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
    /* 剪纸的白边 */
    filter: drop-shadow(0 0 1px #fffdf6) drop-shadow(0 0 1px #fffdf6) drop-shadow(0 1px 1px rgba(90, 60, 30, 0.35));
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
