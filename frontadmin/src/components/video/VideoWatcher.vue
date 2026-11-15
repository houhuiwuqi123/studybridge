<template>
    <div class="watcher">
        <!-- 看完后的练习 -->
        <PracticeRunner
            v-if="quizzing"
            :title="`🎬 ${video.title}`"
            :questions="questions"
            :ask-mood="false"
            :submitting="submitting"
            submit-text="完成 🎉"
            @close="quizzing = false"
            @submit="submitQuiz"
        />

        <template v-else>
            <header class="top">
                <div class="title">
                    <b>{{ video.cover }} {{ video.title }}</b>
                    <span class="muted">
                        <template v-if="video.series">{{ video.series }}<template v-if="video.episode"> · 第 {{ video.episode }} 集</template> · </template>{{ clock(video.duration) }}
                    </span>
                </div>
                <span v-if="limitSeconds" class="quota" :class="{ low: leftSeconds < 300 }" :title="`今天还能看 ${minutesText(leftSeconds)}`">⏳ 还能看 {{ clock(leftSeconds) }}</span>
                <n-button quaternary circle title="关闭" @click="close">
                    <template #icon>
                        <n-icon><close-outline /></n-icon>
                    </template>
                </n-button>
            </header>

            <div class="stage">
                <VideoPlayer
                    ref="playerRef"
                    :video="video"
                    :start="video.position ?? 0"
                    :active="!resting && !overLimit"
                    :paused-text="overLimit ? '今天的视频时间用完啦' : '先休息一下眼睛'"
                    @watch="onWatch"
                    @position="(s) => (position = s)"
                    @duration="onDuration"
                />

                <!-- 休息提醒：连续看一段时间后暂停，看看远处 -->
                <div v-if="resting" class="overlay">
                    <span class="ov-emoji">👀</span>
                    <b>已经连续看了 {{ setting.rest_minutes }} 分钟啦</b>
                    <span>站起来，看看窗外远处的东西，眨眨眼睛</span>
                    <n-progress type="circle" :percentage="restPercent" :stroke-width="8" :show-indicator="true" style="width: 84px">
                        <span class="rest-num">{{ restLeft }}</span>
                    </n-progress>
                    <n-button v-if="restLeft <= 0" type="primary" round @click="endRest">休息好了，继续看</n-button>
                </div>
                <div v-else-if="overLimit" class="overlay">
                    <span class="ov-emoji">🌙</span>
                    <b>今天的 {{ setting.daily_minutes }} 分钟视频时间用完啦</b>
                    <span>眼睛也要休息哦，明天再来看吧</span>
                    <n-space>
                        <n-button v-if="canQuiz && questions.length && !doneNow" type="primary" round @click="startQuiz">去答题</n-button>
                        <n-button round @click="close">好的</n-button>
                    </n-space>
                </div>
            </div>

            <!-- 看完进度与答题入口 -->
            <div class="progress-row">
                <div class="bar">
                    <n-progress type="line" :percentage="watchPercent" :show-indicator="false" :height="10" :border-radius="5" :color="canQuiz ? '#40c057' : '#fab005'" />
                    <span class="muted small">
                        <template v-if="doneNow">✅ 这个视频已经完成啦<template v-if="(video.best_score ?? null) !== null">，最好成绩 {{ video.best_score }} 分</template></template>
                        <template v-else-if="canQuiz">{{ questions.length ? '看完啦！可以去答题了' : '看完啦！' }}</template>
                        <template v-else>再看 {{ clock(needSeconds - watchedTotal) }} 就{{ questions.length ? '能答题' : '完成' }}了</template>
                        <template v-if="video.source === 'bilibili' && video.bvid"> · B 站视频按打开的时间计算，记得别切到别的页面哦</template>
                    </span>
                </div>
                <n-button v-if="questions.length" type="primary" round :disabled="!canQuiz" @click="startQuiz">
                    📝 {{ doneNow ? '再答一次' : '去答题' }}（{{ questions.length }} 题）
                </n-button>
            </div>

            <!-- 重点单词与句子 -->
            <div v-if="video.words.length" class="block">
                <div class="block-head">🔤 重点单词 <span class="muted small">点一下听发音</span></div>
                <div class="words">
                    <button v-for="w in video.words" :key="w.word" type="button" class="word" @click="say(w.word)">
                        <span class="w-emoji">{{ w.emoji || '🔤' }}</span>
                        <b>{{ w.word }}</b>
                        <span class="muted small">{{ w.meaning }}</span>
                    </button>
                </div>
            </div>
            <div v-if="video.sentences.length" class="block">
                <div class="block-head">💬 {{ isEnglish ? '重点句子' : '重点内容' }}</div>
                <div class="sentences">
                    <div v-for="(s, i) in video.sentences" :key="i" class="sentence">
                        <button type="button" class="s-say" :aria-label="`朗读：${s.text}`" @click="say(s.text)">🔊</button>
                        <div class="s-body">
                            <span>{{ s.text }}</span>
                            <span v-if="s.meaning" class="muted small">{{ s.meaning }}</span>
                        </div>
                        <n-button v-if="s.at !== null && playerRef?.canSeek" size="tiny" round secondary @click="playerRef?.seek(s.at)">▶ {{ clock(s.at) }}</n-button>
                    </div>
                </div>
            </div>
            <div v-if="video.summary" class="muted small summary">{{ video.summary }}</div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { CloseOutline } from '@vicons/ionicons5';
import VideoPlayer from './VideoPlayer.vue';
import PracticeRunner from '@/components/practice/PracticeRunner.vue';
import type { AnswerRecord, Question } from '@/api/practice';
import { videoFinish, videoQuestions, videoWatch, type VideoItem, type VideoSetting } from '@/api/video';
import { canSpeak, speak, stopSpeak } from '@/utils/speech';
import { celebrate } from '@/utils/celebrate';
import { COMPLETE_RATIO, clock, minutesText } from '@/utils/video';

const props = defineProps<{
    video: VideoItem;
    childId: number;
    setting: VideoSetting;
    /** 打开时今天已看的秒数 */
    todaySeconds: number;
}>();
const emit = defineEmits<{
    close: [];
    /** 观看数据有变化（今天的秒数、完成情况），父组件刷新列表 */
    changed: [data: { todaySeconds: number; badges: { name: string; icon: string }[] }];
}>();

const message = useMessage();
const playerRef = ref<InstanceType<typeof VideoPlayer> | null>(null);
const isEnglish = computed(() => props.video.subject === 'english');
const say = (text: string) => canSpeak && speak(text, { lang: /[一-龥]/.test(text) ? 'zh-CN' : 'en-US' });

// ---------------------------------------------------------------- 观看统计
const duration = ref(props.video.duration);
const watchedTotal = ref(props.video.watched ?? 0);
const today = ref(props.todaySeconds);
const position = ref(props.video.position ?? 0);
const doneNow = ref(!!props.video.done);
let pending = 0;
const needSeconds = computed(() => Math.round(duration.value * COMPLETE_RATIO));
const canQuiz = computed(() => watchedTotal.value >= needSeconds.value);
const watchPercent = computed(() => (needSeconds.value ? Math.min(100, Math.round((watchedTotal.value / needSeconds.value) * 100)) : 100));

const limitSeconds = computed(() => props.setting.daily_minutes * 60);
const leftSeconds = computed(() => Math.max(0, limitSeconds.value - today.value));
const overLimit = computed(() => !!limitSeconds.value && leftSeconds.value <= 0);

const onWatch = (n: number) => {
    if (overLimit.value || resting.value) return;
    watchedTotal.value += n;
    today.value += n;
    pending += n;
    continuous.value += n;
    if (props.setting.rest_minutes && continuous.value >= props.setting.rest_minutes * 60 && !overLimit.value) startRest();
    if (pending >= 15) flush();
    // 没有题目的视频：看够了立刻上报，拿到积分
    else if (!questions.value.length && canQuiz.value && !doneNow.value) flush();
};
const onDuration = (s: number) => {
    if (s && Math.abs(s - duration.value) > 2) duration.value = s;
};

let flushing: Promise<void> | null = null;
const flush = async () => {
    if (flushing) return flushing;
    const seconds = pending;
    if (!seconds && doneNow.value) return;
    pending = 0;
    flushing = (async () => {
        try {
            const r = await videoWatch({ video_id: props.video.id, child_id: props.childId, seconds, position: position.value, completed: canQuiz.value });
            today.value = Math.max(today.value, r.today_seconds);
            if (r.points) {
                doneNow.value = true;
                celebrate('confetti');
                message.success(`看完啦！+${r.points} ⭐`);
            }
            emit('changed', { todaySeconds: r.today_seconds, badges: r.new_badges });
        } catch {
            pending += seconds;
        } finally {
            flushing = null;
        }
    })();
    return flushing;
};

// ---------------------------------------------------------------- 休息提醒
const continuous = ref(0);
const resting = ref(false);
const restLeft = ref(0);
let restTimer = 0;
const restPercent = computed(() => (props.setting.rest_seconds ? Math.round(((props.setting.rest_seconds - restLeft.value) / props.setting.rest_seconds) * 100) : 100));
const startRest = () => {
    resting.value = true;
    restLeft.value = props.setting.rest_seconds;
    flush();
    clearInterval(restTimer);
    restTimer = window.setInterval(() => {
        if (restLeft.value > 0) restLeft.value--;
        else clearInterval(restTimer);
    }, 1000);
};
const endRest = () => {
    resting.value = false;
    continuous.value = 0;
};

// ---------------------------------------------------------------- 答题
const questions = ref<Question[]>([]);
const quizzing = ref(false);
const submitting = ref(false);
const startAt = ref(0);
const startQuiz = async () => {
    playerRef.value?.pause();
    await flush();
    startAt.value = Date.now();
    quizzing.value = true;
};
const submitQuiz = async (data: { answers: AnswerRecord[]; minutes: number }) => {
    submitting.value = true;
    try {
        const r = await videoFinish({ video_id: props.video.id, child_id: props.childId, minutes: data.minutes, answers: data.answers });
        quizzing.value = false;
        doneNow.value = true;
        if (r.points) {
            celebrate('confetti');
            message.success(`完成啦！${r.score} 分，+${r.points} ⭐${r.wrong_added ? `，${r.wrong_added} 道题放进了错题本` : ''}`);
        } else message.success(`答完啦！这次 ${r.score} 分${r.wrong_added ? `，${r.wrong_added} 道题放进了错题本` : ''}`);
        emit('changed', { todaySeconds: today.value, badges: r.new_badges });
    } finally {
        submitting.value = false;
    }
};

const close = async () => {
    stopSpeak();
    playerRef.value?.pause();
    await flush();
    emit('close');
};

// 页面关闭或切走时也上报一次
const onHide = () => document.visibilityState === 'hidden' && flush();
onMounted(async () => {
    document.addEventListener('visibilitychange', onHide);
    questions.value = await videoQuestions(props.video.id);
});
onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onHide);
    clearInterval(restTimer);
    stopSpeak();
    flush();
});
</script>

<style scoped>
.watcher {
    display: grid;
    gap: 14px;
}
.top {
    display: flex;
    align-items: center;
    gap: 10px;
}
.title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.title b {
    font-size: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.quota {
    font-size: 13px;
    background: #e7f5ff;
    color: #1971c2;
    border-radius: 12px;
    padding: 3px 10px;
    white-space: nowrap;
}
.quota.low {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.stage {
    position: relative;
}
.overlay {
    position: absolute;
    inset: 0;
    border-radius: 14px;
    background: var(--sb-paper);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 16px;
    text-align: center;
}
.ov-emoji {
    font-size: 54px;
    line-height: 1.1;
}
.rest-num {
    font-size: 22px;
    font-weight: 700;
}
.progress-row {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
}
.bar {
    flex: 1;
    min-width: 220px;
    display: grid;
    gap: 4px;
}
.small {
    font-size: 13px;
}
.block {
    display: grid;
    gap: 8px;
}
.block-head {
    font-weight: 600;
}
.words {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 10px;
}
.word {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    border: 2px solid var(--sb-border);
    border-radius: 14px;
    background: var(--sb-surface);
    padding: 10px 6px;
    cursor: pointer;
    font: inherit;
    transition: border-color 0.15s, transform 0.15s;
}
.word:hover {
    border-color: var(--sb-primary-border);
    transform: translateY(-2px);
}
.word:focus-visible {
    outline: 3px solid #4dabf7;
}
.w-emoji {
    font-size: 30px;
}
.word b {
    font-size: 17px;
}
.sentences {
    display: grid;
    gap: 8px;
}
.sentence {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 8px 12px;
}
.s-say {
    border: none;
    background: var(--sb-surface);
    border-radius: 50%;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    cursor: pointer;
    font-size: 16px;
}
.s-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    line-height: 1.5;
}
.summary {
    line-height: 1.6;
}
@media (prefers-reduced-motion: reduce) {
    .word {
        transition: none;
    }
    .word:hover {
        transform: none;
    }
}
</style>
