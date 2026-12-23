<template>
    <!-- 故事徽章（STYLE 14.6）：dusty blue 花边圆章（12 个小圆齿）+ 奶油芯放 emoji + 下面 sage 书签尾巴（V 口）。纸条、荣誉墙卡片共用 -->
    <svg class="story-badge" :width="size" :height="size * (92 / 76)" viewBox="-38 -38 76 92" aria-hidden="true">
        <path d="M-8 16 L-8 48 L0 42 L8 48 L8 16 Z" fill="#8fb47a" />
        <circle r="30" fill="#8fb3d9" />
        <circle v-for="i in 12" :key="i" :cx="28.5 * Math.cos((i * Math.PI) / 6)" :cy="28.5 * Math.sin((i * Math.PI) / 6)" r="7.5" fill="#8fb3d9" />
        <circle r="23" fill="#fffaf0" />
        <text y="10" text-anchor="middle" font-size="30">{{ emoji }}</text>
    </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ emoji: string; size?: number }>(), { size: 96 });
</script>

<style scoped>
.story-badge {
    display: block;
    overflow: visible;
}
</style>
