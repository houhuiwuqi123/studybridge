<template>
    <n-card :bordered="false" class="page-card">
        <div class="head">
            <div class="stats">
                <div class="stat pending">
                    <b>{{ stats.pending }}</b>
                    <span>道还没掌握</span>
                </div>
                <div class="stat mastered">
                    <b>{{ stats.mastered }}</b>
                    <span>道已经掌握</span>
                </div>
            </div>
            <div class="review">
                <n-button type="primary" size="large" round :disabled="!stats.pending || !family.currentId" :loading="preparing" @click="startReview">
                    📒 开始复习{{ stats.pending ? `（${Math.min(stats.pending, REVIEW_SIZE)} 题）` : '' }}
                </n-button>
                <span class="muted">每次复习最多 {{ REVIEW_SIZE }} 题，答对就算掌握啦</span>
            </div>
        </div>
    </n-card>

    <n-card :bordered="false">
        <div class="search-bar">
            <n-radio-group v-model:value="query.status" size="small" @update:value="search">
                <n-radio-button :value="0" label="未掌握" />
                <n-radio-button :value="1" label="已掌握" />
                <n-radio-button :value="-1" label="全部" />
            </n-radio-group>
            <n-select v-model:value="query.subject" :options="subjectSelect" placeholder="学科" clearable @update:value="search" />
        </div>

        <n-spin :show="loading">
            <div class="list">
                <div v-for="w in list" :key="w.id" class="item" :class="{ done: w.status === 1 }">
                    <div class="item-head">
                        <n-tag size="small" :bordered="false">{{ subjectMeta(w.subject).emoji }} {{ subjectMeta(w.subject).label }}</n-tag>
                        <n-tag size="small" :bordered="false" type="info">{{ QUESTION_TYPES[w.question.type].label }}</n-tag>
                        <span class="muted task">来自「{{ w.task_title }}」</span>
                        <span class="spacer" />
                        <n-tag v-if="w.status === 1" size="small" type="success" :bordered="false">已掌握</n-tag>
                        <span v-else class="count">错 {{ w.wrong_count }} 次</span>
                    </div>
                    <div class="stem">
                        <template v-if="w.question.type === 'word'">{{ w.question.emoji }} {{ w.question.stem }} <span class="muted">{{ w.question.phonetic }}</span></template>
                        <template v-else-if="w.question.type === 'dictation'">🎧 {{ w.question.stem }} <span class="muted">{{ w.question.phonetic }}</span></template>
                        <template v-else-if="w.question.type === 'recite'">📜 {{ w.question.meaning }}<div class="muted recite">{{ w.question.stem }}</div></template>
                        <template v-else>{{ w.question.stem }}</template>
                    </div>
                    <div v-if="w.question.type === 'choice'" class="opts">
                        <span v-for="(o, i) in w.question.options" :key="i">{{ OPTION_LABELS[i] }}. {{ o }}</span>
                    </div>
                    <div class="answers">
                        <span v-if="w.question.type === 'read' || w.question.type === 'recite'" class="mine">✘ {{ w.question.type === 'read' ? '跟读' : '背诵' }}识别：{{ w.last_answer || '（没有读出来）' }}</span>
                        <span v-else class="mine">✘ {{ w.question.type === 'word' ? '当时不认识' : `我的答案：${childAnswerText(w.question, w.last_answer)}` }}</span>
                        <span v-if="w.question.type !== 'recite'" class="right">✔ 正确答案：{{ answerText(w.question) }}</span>
                    </div>
                    <div v-if="w.question.explain" class="explain">💡 {{ w.question.explain }}</div>
                    <div class="item-foot">
                        <span class="muted">最近一次 {{ formatTime(w.last_wrong_on) }}<template v-if="w.mastered_on"> · {{ formatTime(w.mastered_on) }} 掌握</template></span>
                        <n-button v-if="store.can('growth:wrong:remove')" size="tiny" text type="error" @click="remove(w)">移除</n-button>
                    </div>
                </div>
                <n-empty v-if="!list.length && !loading" :description="query.status === 0 ? '没有要复习的错题，太棒了！🎉' : '暂无记录'" style="margin: 40px 0" />
            </div>
        </n-spin>
        <n-pagination
            v-if="pagination.itemCount > pagination.pageSize"
            v-model:page="pagination.page"
            :page-size="pagination.pageSize"
            :item-count="pagination.itemCount"
            style="margin-top: 16px; justify-content: flex-end"
            @update:page="pagination.onChange"
        />
    </n-card>

    <n-modal v-model:show="reviewShow" :mask-closable="false" :close-on-esc="false">
        <div class="practice-box">
            <PracticeRunner
                v-if="reviewShow"
                title="错题复习"
                :questions="reviewItems.map((w) => w.question)"
                :ask-mood="false"
                :submitting="submitting"
                @close="reviewShow = false"
                @submit="submitReview"
            />
        </div>
    </n-modal>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import PracticeRunner from '@/components/practice/PracticeRunner.vue';
import { listWrong, removeWrong, reviewWrong, type AnswerRecord, type WrongItem } from '@/api/practice';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { celebrate } from '@/utils/celebrate';
import { OPTION_LABELS, answerText, childAnswerText } from '@/utils/practice';
import { CATEGORIES, QUESTION_TYPES, SUBJECTS, subjectMeta } from '@/utils/study';

const REVIEW_SIZE = 10;

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const subjectSelect = [...SUBJECTS, ...CATEGORIES].map((s) => ({ label: `${s.emoji} ${s.label}`, value: s.value }));

const query = reactive<{ status: number; subject: string | null }>({ status: 0, subject: null });
const stats = ref({ pending: 0, mastered: 0 });
const { list, loading, pagination, load, search } = usePagedTable<WrongItem>(async (p) => {
    const res = await listWrong({ ...p, child_id: family.currentId, status: query.status < 0 ? '' : query.status, subject: query.subject ?? '' });
    stats.value = res.stats;
    return res;
});
pagination.pageSize = 10;
const { family } = useCurrentChild(() => search());

// ---------------------------------------------------------------- 复习
const reviewShow = ref(false);
const reviewItems = ref<WrongItem[]>([]);
const preparing = ref(false);
const submitting = ref(false);

/** 取最早的未掌握错题（错得多的优先） */
const startReview = async () => {
    preparing.value = true;
    try {
        const res = await listWrong({ child_id: family.currentId, status: 0, page: 1, page_size: REVIEW_SIZE, order: 'review' });
        reviewItems.value = res.list;
        reviewShow.value = res.list.length > 0;
    } finally {
        preparing.value = false;
    }
};

const submitReview = async (data: { answers: AnswerRecord[] }) => {
    submitting.value = true;
    try {
        const results = data.answers.map((a, i) => ({ id: reviewItems.value[i].id, correct: a.correct, answer: a.answer }));
        const r = await reviewWrong(family.currentId, results);
        reviewShow.value = false;
        message.success(r.mastered ? `掌握了 ${r.mastered} 道错题！+${r.points} ⭐` : '复习完成，这些题我们下次再练');
        if (r.mastered) celebrate(r.mastered === results.length ? 'confetti' : 'star');
        load();
    } finally {
        submitting.value = false;
    }
};

const remove = (w: WrongItem) =>
    dialog.warning({
        title: '移除错题',
        content: '确定从错题本中移除这道题吗？',
        positiveText: '移除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeWrong([w.id]);
            message.success('已移除');
            load();
        },
    });
</script>

<style scoped>
.head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
}
.stats {
    display: flex;
    gap: 16px;
}
.stat {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 12px 18px;
    border-radius: 14px;
}
.stat b {
    font-size: 30px;
    font-variant-numeric: tabular-nums;
}
.stat.pending {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.stat.mastered {
    background: #ebfbee;
    color: #2b8a3e;
}
.review {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
}
.search-bar .n-radio-group {
    width: auto;
}
.list {
    display: grid;
    gap: 12px;
    margin-top: 16px;
}
.item {
    border: 1px solid var(--sb-border);
    border-left: 4px solid var(--sb-primary-light);
    border-radius: 10px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.item.done {
    border-left-color: #51cf66;
    opacity: 0.8;
}
.item-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.task {
    font-size: 12px;
}
.spacer {
    flex: 1;
}
.count {
    color: var(--sb-primary-strong);
    font-size: 13px;
}
.stem {
    font-size: 16px;
    font-weight: 600;
    white-space: pre-wrap;
}
.opts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    color: var(--sb-text-2);
    font-size: 14px;
}
.answers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
    font-size: 14px;
}
.mine {
    color: #e03131;
}
.right {
    color: #2b8a3e;
}
.explain {
    background: var(--sb-fill-2);
    border-radius: 8px;
    padding: 6px 10px;
    color: var(--sb-text-2);
    font-size: 13px;
}
.item-foot {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.practice-box {
    width: 760px;
    max-width: calc(100vw - 24px);
    border-radius: 20px;
    overflow: hidden;
    border: 3px solid var(--sb-primary-border);
    background: var(--sb-paper);
}
@media (max-width: 640px) {
    .review {
        align-items: stretch;
        width: 100%;
    }
}
.recite {
    font-size: 14px;
    font-weight: 400;
    white-space: pre-wrap;
    margin-top: 4px;
}
</style>
