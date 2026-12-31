<template>
    <PopLessonPlayer v-if="lesson" :key="lesson.key" :lesson="lesson" emoji="📚" :sub="sub" cover-color="#2c3e66" :voice="voice" :homework="lesson.homework.length > 0" @done="leave" @close="leave" />
    <div v-else class="wait">
        <p>{{ error || '正在取故事…' }}</p>
        <button v-if="error" type="button" @click="leave">回书屋</button>
    </div>
</template>

<script setup lang="ts">
/**
 * 图画书直达页（不用课本数据）：
 *   #/sample            样课《观察物体》，看翻书和插图效果
 *   #/sample?learned=1  同一节样课带上“今天我学会了”3 句（截图测纸条用；不带时纸条只说“故事讲完啦！”）
 *   &nohw=1             去掉作业（测没作业的课：纸条按钮“完成”、不说“做一做作业”、徽章照样存）
 *   #/sample?stage=1    3D 纸艺舞台样课《我是中国人》（校园操场，2026-12-09）
 *   #/sample?en=1&stage=1   英语三下样课（开发服务器才有，抄真课 5 页摆法，截图测试用）
 *   #/sample?count=1    数一数样课（开发服务器才有；&stage=1 3D 舞台，&n=20 数 20 个）
 *   #/sample?story=12&t=令牌   预览后台生成的故事课（还没确认的要带后台签的限时令牌，后台「课程库」里点“预览”打开这里）
 * 正式入口还是课本里的那一课。朗读用孩子学习助手设置的声音（家长在「学习助手」里选，或录家人的声音）。
 */
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PopLessonPlayer from '@/book/PopLessonPlayer.vue';
import { observeLesson } from '@/book/lessons/observe';
import { storyLesson } from '@/book/lessons/story';
import type { PopLesson } from '@/book/types';
import { getTutorConfig } from '@/api/ai';
import { storyGet } from '@/api/course';
import { useKidStore } from '@/store/kid';

const route = useRoute();
const router = useRouter();
const kid = useKidStore();
const voice = ref('');
watch(
    () => kid.childId,
    async (id) => {
        if (!id) return;
        try {
            voice.value = (await getTutorConfig(id)).tts_voice || '';
        } catch {
            /* 取不到：用默认的声音 */
        }
    },
    { immediate: true },
);

const storyId = computed(() => Number(route.query.story) || 0);
const lesson = shallowRef<PopLesson | null>(null);
const error = ref('');
const stage = computed(() => !!route.query.stage);
const sub = computed(() => (storyId.value ? '故事课预览' : stage.value ? '3D 舞台样课' : '图画书样课'));
watch(
    [storyId, stage],
    async ([id, st]) => {
        lesson.value = null;
        error.value = '';
        // 数一数样课（打磨第 10 条）：只在开发服务器上（不进生产包，架构师 12-23）
        if (!id && import.meta.env.DEV && route.query.count) {
            lesson.value = (await import('@/book/lessons/count-sample')).countSampleLesson(st, route.query.n === '20');
            return;
        }
        // 英语三下样课（2026-12-31，单词卡 / 价钱牌找一找、两排数一数）：只在开发服务器上
        if (!id && import.meta.env.DEV && route.query.en) {
            lesson.value = (await import('@/book/lessons/en-sample')).enSampleLesson();
            return;
        }
        // 纸片出画回归样课（2026-12-25，《我是中国人》翻盖看不见）：只在开发服务器上
        if (!id && import.meta.env.DEV && route.query.offview) {
            lesson.value = (await import('@/book/lessons/offview-sample')).offviewSampleLesson();
            return;
        }
        if (!id && st) {
            // 3D 舞台的样课和场景一起按需加载
            lesson.value = (await import('@/book/lessons/stage-sample')).stageSampleLesson;
            return;
        }
        if (!id) {
            const learned = ['从前面、侧面、上面看，同一个东西样子不一样。', '站的地方不一样，看到的面也不一样。', '一个盒子，最多一下子看到三个面。'];
            lesson.value = { ...observeLesson, ...(route.query.learned ? { learned } : {}), ...(route.query.nohw ? { homework: [] } : {}) };
            return;
        }
        try {
            // 后台点“预览”打开的新标签页可能还没有孩子端的登录：等体验账号领到再取（不然第一次打开显示“请先登录”）
            await kid.load();
            const r = await storyGet(id, String(route.query.t || ''));
            lesson.value = storyLesson(r.script, `story:${id}`, r.book_key.split('|')[1] || 'math', r.voice);
            if (!lesson.value) error.value = '这个故事的脚本有问题，一页都演不了，请回后台重新生成';
        } catch (e) {
            error.value = (e as Error)?.message || '取不到这个故事';
        }
    },
    { immediate: true },
);
const leave = () => void router.replace('/');
</script>

<style scoped>
.wait {
    position: fixed;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 16px;
    text-align: center;
    background: radial-gradient(ellipse at 50% 35%, #3b4a78, #141a33 75%);
    color: #fbf5e9;
    font-size: 22px;
    font-weight: 800;
}
.wait button {
    justify-self: center;
    min-height: 48px;
    padding: 0 24px;
    border: 0;
    border-radius: 999px;
    background: #ffd66b;
    color: #3a2c1c;
    font-size: 18px;
    font-weight: 800;
}
</style>
