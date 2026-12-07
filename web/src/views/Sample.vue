<template>
    <PopLessonPlayer :lesson="observeLesson" emoji="📚" sub="图画书样课" cover-color="#2c3e66" homework @done="leave" @close="leave" />
</template>

<script setup lang="ts">
/**
 * 图画书样课直达（#/sample）：不用课本数据，直接翻开《观察物体》，给家长 / 开发在 iPad 上看翻书和插图效果。
 * 正式入口还是课本里标题带“观察物体”的那一课（要服务器课程库里有那本数学书）。
 */
import { useRouter } from 'vue-router';
import PopLessonPlayer from '@/book/PopLessonPlayer.vue';
import { observeLesson } from '@/book/lessons/observe';

const router = useRouter();
const leave = () => void router.replace('/');
</script>
