<template>
    <div class="lp">
        <n-spin :show="loading">
            <!-- 做题 -->
            <div v-if="running" class="runner">
                <PracticeRunner :title="title" :questions="questions" :submitting="submitting" @close="running = false" @submit="submit" />
            </div>

            <!-- 开始前 -->
            <template v-else>
                <div v-if="result" class="result">
                    <span class="r-stars" aria-hidden="true">{{ '★'.repeat(result.stars) }}{{ '☆'.repeat(3 - result.stars) }}</span>
                    <b>这次 {{ result.score }} 分，答对 {{ result.correct }} / {{ result.total }}</b>
                    <span v-if="result.wrong_added" class="muted">{{ result.wrong_added }} 道题放进了错题本，过几天再练一练</span>
                </div>
                <div v-if="questions.length" class="intro">
                    <div class="kinds">
                        <span v-for="k in kinds" :key="k.type" class="kind">{{ QUESTION_TYPES[k.type]?.emoji }} {{ QUESTION_TYPES[k.type]?.label }} × {{ k.n }}</span>
                    </div>
                    <p class="muted">
                        一共 {{ questions.length }} 道，大约 {{ Math.max(3, Math.round(questions.length * 0.8)) }} 分钟。听写、跟读、单词卡要用到声音，最好戴上耳机或者在安静的地方做。
                        <template v-if="last && !result">上次 {{ last.score }} 分（{{ '★'.repeat(last.stars) || '—' }}）。</template>
                    </p>
                    <p class="muted small">{{ talkCount ? `前 ${talkCount} 道是老师在「讲一讲」里出的配套题，后面是按知识点出的。` : '先去「讲一讲」上完这节课，作业里会加上老师出的配套题。' }}</p>
                    <n-button type="primary" size="large" round @click="start">{{ result || last ? '再练一次' : '开始做作业' }}</n-button>
                </div>
                <div v-else-if="!loading" class="empty">
                    <span>✏️ 这一页还没有作业。</span>
                    <span class="muted">先去「讲一讲」上完这节课，老师会出配套的作业题{{ hasFile ? '' : '；上传电子课本后，还能按课文内容出朗读和造句题' }}。</span>
                </div>
            </template>
        </n-spin>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
import PracticeRunner from '@/components/practice/PracticeRunner.vue';
import { lessonPractice, submitLessonPractice, type LessonPracticeLast } from '@/api/course';
import type { AnswerRecord, Question } from '@/api/practice';
import { QUESTION_TYPES } from '@/utils/study';
import { celebrate } from '@/utils/celebrate';

/**
 * 练习页：这一课的题——读写（听写、补全诗句）、造句、计算、英文句子跟读、单词听和说。
 * 课本学习是传统学科，照常打分、给星级，答错的进错题本
 */
const props = defineProps<{ childId: number; unitId: number; lessonId: number; title: string; text: string; hasFile: boolean; bookId?: number; from?: number; to?: number }>();
const message = useMessage();
/** 其中几道是老师在讲一讲里出的配套题 */
const talkCount = ref(0);

const loading = ref(false);
const questions = ref<Question[]>([]);
const last = ref<LessonPracticeLast | null>(null);
const result = ref<(LessonPracticeLast & { wrong_added: number }) | null>(null);
const running = ref(false);
const submitting = ref(false);
const kinds = computed(() => {
    const m = new Map<string, number>();
    for (const q of questions.value) m.set(q.type, (m.get(q.type) ?? 0) + 1);
    return [...m.entries()].map(([type, n]) => ({ type, n }));
});

const load = async () => {
    loading.value = true;
    try {
        const r = await lessonPractice({ child_id: props.childId, unit_id: props.unitId, lesson_id: props.lessonId, text: props.text || undefined, book_id: props.bookId, from: props.from, to: props.to });
        questions.value = r.questions;
        last.value = r.last;
        talkCount.value = r.talk ?? 0;
    } finally {
        loading.value = false;
    }
};
watch(
    () => [props.childId, props.unitId, props.lessonId, props.text.length, props.from, props.to],
    () => {
        running.value = false;
        result.value = null;
        load();
    },
    { immediate: true },
);

let startedAt = 0;
const start = () => {
    result.value = null;
    startedAt = Date.now();
    running.value = true;
};
const submit = async (data: { answers: AnswerRecord[] }) => {
    submitting.value = true;
    try {
        const r = await submitLessonPractice({ child_id: props.childId, unit_id: props.unitId, lesson_id: props.lessonId, minutes: Math.max(1, Math.round((Date.now() - startedAt) / 60000)), answers: data.answers });
        result.value = r;
        last.value = r;
        running.value = false;
        if (r.stars >= 2) celebrate();
        else message.info('练完了！错的题已经放进错题本');
    } finally {
        submitting.value = false;
    }
};
</script>

<style scoped>
.lp {
    min-height: 160px;
}
.runner {
    border: 3px solid var(--sb-primary-border);
    border-radius: 18px;
    overflow: hidden;
    background: var(--sb-paper);
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.intro,
.empty,
.result {
    display: grid;
    gap: 10px;
    justify-items: start;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.result {
    background: var(--sb-accent-soft);
    border-radius: 14px;
    padding: 12px 16px;
    margin-bottom: 14px;
}
.r-stars {
    color: #fab005;
    font-size: 22px;
    letter-spacing: 2px;
}
.kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.kind {
    background: var(--sb-fill);
    border-radius: 999px;
    padding: 4px 12px;
    font-size: 14px;
}
.muted.small {
    margin: -4px 0 0;
    font-size: 12px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
    line-height: 1.7;
    margin: 0;
}
.empty {
    background: var(--sb-fill-2);
    border-radius: 14px;
    padding: 18px;
}
</style>
