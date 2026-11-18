<template>
    <div class="space">
        <EnglishToday v-if="family.currentId && userStore.can('english:read:view')" class="en-hero" :child-id="family.currentId" :tutor-name="tutor.config.name || '学习助手'" :unit-hint="enUnitHint" />
        <div class="main">
            <section class="tasks">
                <div class="today-head">
                    <div>
                        <h2>{{ family.current ? `${family.current.avatar} ${family.current.nickname || family.current.name} 的今日任务` : '今日任务' }}</h2>
                        <div class="muted">{{ todayText }} · 每个小任务 10~15 分钟，完成后记得打卡哦</div>
                    </div>
                    <div class="today-progress">
                        <n-progress type="line" :percentage="pct" :height="14" :border-radius="7" color="var(--sb-primary)" rail-color="var(--sb-primary-soft)" indicator-placement="inside" />
                        <span>{{ doneCount }}/{{ allTasks.length }}</span>
                    </div>
                </div>

                <n-spin :show="loading">
                    <div v-if="!family.currentId" class="empty">请先在顶部选择一个孩子</div>
                    <template v-else>
                        <h3 class="group-title">🎯 主线任务 <small>校内必修，按顺序完成</small></h3>
                        <div class="cards">
                            <TaskCard v-for="t in main" :key="t.id" :task="t" @start="start(t)" @checkin="openCheckin(t)" />
                            <div v-if="!main.length" class="empty small">今天没有主线任务，休息一下吧 🌈</div>
                        </div>

                        <h3 class="group-title">🧭 支线任务 <small>兴趣拓展，自由探索</small></h3>
                        <div class="cards">
                            <TaskCard v-for="t in side" :key="t.id" :task="t" @start="start(t)" @checkin="openCheckin(t)" />
                            <div v-if="!side.length" class="empty small">还没有支线任务，去右边开一个兴趣盲盒吧 🎁</div>
                        </div>
                    </template>
                </n-spin>
            </section>
        </div>

        <aside class="aside">
            <!-- 爸爸妈妈在“每日反馈”里写给孩子的话（今天或昨天的） -->
            <div v-if="parentWord" class="word-card">
                <b>💌 爸爸妈妈的话 <small>{{ parentWord.date === today ? '今天' : '昨天' }}</small></b>
                <p v-if="parentWord.comment">{{ parentWord.comment }}</p>
                <span v-if="parentWord.liked" class="liked">👍 为你那天的表现点了赞</span>
            </div>

            <button v-if="todayStory" type="button" class="story-card" :style="{ background: STORY_CATEGORIES[todayStory.category].bg }" @click="router.push({ path: '/story/hall', query: { open: todayStory.id } })">
                <span class="story-cover">{{ todayStory.cover }}</span>
                <span class="story-body">
                    <small>📖 今日故事 · {{ STORY_CATEGORIES[todayStory.category].label }}</small>
                    <b>{{ todayStory.title }}</b>
                    <span>{{ todayStory.summary }}</span>
                </span>
            </button>

            <div class="box-card">
                <div class="box-head">
                    <b>🎁 兴趣盲盒</b>
                    <n-select v-model:value="boxCategory" :options="categorySelect" size="small" style="width: 130px" />
                </div>
                <button class="mystery" :class="{ shaking: drawing }" type="button" :disabled="drawing || !family.currentId" @click="draw">
                    <span v-if="!drawn">🎁</span>
                    <span v-else class="drawn">
                        <span class="drawn-emoji">{{ subjectMeta(drawn.category).emoji }}</span>
                        <b>{{ drawn.title }}</b>
                        <small>{{ drawn.minutes }} 分钟 · {{ DIFFICULTY[drawn.difficulty] }} · +{{ drawn.points }} ⭐</small>
                    </span>
                </button>
                <div class="muted center">{{ drawn ? '已加入今天的支线任务' : '点一下礼物盒，抽一个今天的探索任务' }}</div>
            </div>

            <div class="box-card">
                <b>🌠 我的愿望清单</b>
                <div class="wish-form">
                    <n-input v-model:value="wish.title" placeholder="我想学……（如：做一个小机器人）" :maxlength="40" />
                    <n-input v-model:value="wish.reason" type="textarea" :autosize="{ minRows: 2, maxRows: 3 }" placeholder="为什么想学？" :maxlength="120" />
                    <div class="wish-row">
                        <n-select v-model:value="wish.category" :options="categoryOptions" size="medium" />
                        <n-button type="primary" :disabled="!wish.title.trim() || !family.currentId" :loading="wishSaving" @click="submitWish">许愿</n-button>
                    </div>
                </div>
                <div v-for="w in wishes" :key="w.id" class="wish">
                    <span>{{ subjectMeta(w.category).emoji }} {{ w.title }}</span>
                    <n-tag size="small" :type="WISH_STATUS[w.status].type" :bordered="false">{{ WISH_STATUS[w.status].label }}</n-tag>
                </div>
            </div>
        </aside>

        <!-- 专注计时 -->
        <n-modal v-model:show="timerShow" :mask-closable="false" class="timer-modal">
            <div class="timer">
                <div class="timer-title">{{ subjectMeta(active?.subject || '').emoji }} {{ active?.title }}</div>
                <div v-if="active?.content" class="timer-content">{{ active.content }}</div>
                <n-progress type="circle" :percentage="timerPct" :stroke-width="7" color="var(--sb-primary)" rail-color="var(--sb-primary-soft)" :style="{ width: '200px' }">
                    <div class="clock">
                        <b>{{ clock }}</b>
                        <span>{{ remain > 0 ? '专注中' : '时间到！' }}</span>
                    </div>
                </n-progress>
                <div class="timer-btns">
                    <n-button size="large" round @click="paused = !paused">{{ paused ? '▶ 继续' : '⏸ 暂停' }}</n-button>
                    <n-button size="large" round type="primary" @click="finishTimer">✅ 完成啦</n-button>
                    <n-button size="large" round quaternary @click="closeTimer">稍后再做</n-button>
                </div>
            </div>
        </n-modal>

        <!-- 打卡 -->
        <n-modal v-model:show="checkinShow" preset="card" :title="`打卡：${active?.title || ''}`" style="width: 460px; max-width: calc(100vw - 32px)">
            <div class="mood-q">做完这个任务，心情怎么样？</div>
            <div class="moods">
                <button v-for="m in 5" :key="m" type="button" class="mood" :class="{ on: form.mood === m }" @click="form.mood = m">
                    <span>{{ MOODS[m] }}</span>
                    <small>{{ MOOD_LABELS[m] }}</small>
                </button>
            </div>
            <n-form-item label="用了多少分钟" label-placement="left">
                <n-input-number v-model:value="form.minutes" :min="1" :max="240" style="width: 140px" />
            </n-form-item>
            <n-input v-model:value="form.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="想对爸爸妈妈说点什么？学到了什么？（可以不写）" :maxlength="200" />
            <template #footer>
                <n-button type="primary" block size="large" :loading="saving" @click="submitCheckin">打卡 🎉</n-button>
            </template>
        </n-modal>

        <!-- 练习 -->
        <n-modal v-model:show="practiceShow" :mask-closable="false" :close-on-esc="false" class="practice-modal">
            <div class="practice-box">
                <PracticeRunner
                    v-if="practiceShow && practiceTask"
                    :title="practiceTask.title"
                    :questions="practiceList"
                    :submitting="practiceSaving"
                    @close="closePractice"
                    @submit="submitPracticeResult"
                />
            </div>
        </n-modal>

        <!-- 新勋章 -->
        <n-modal v-model:show="badgeShow" preset="card" title="🎊 获得新勋章！" style="width: 380px; max-width: calc(100vw - 32px)">
            <div v-for="b in newBadges" :key="b.id" class="new-badge">
                <span class="new-badge-icon" :style="{ borderColor: BADGE_LEVELS[b.level].color }">{{ b.icon }}</span>
                <b>{{ b.name }}</b>
                <span class="muted">{{ b.description }}</span>
            </div>
            <template #footer>
                <n-button type="primary" block @click="badgeShow = false">太棒了！</n-button>
            </template>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, reactive, ref, type PropType } from 'vue';
import { NButton, useMessage } from 'naive-ui';
import EnglishToday from '@/components/english/EnglishToday.vue';
import PracticeRunner from '@/components/practice/PracticeRunner.vue';
import { addWish, checkin, dailyFeedback, drawBox, listWish, setTaskStatus, todayTasks, type BoxItem, type CheckinResult, type ChildBadge, type Task, type Wish } from '@/api/study';
import { practiceQuestions, submitPractice, type AnswerRecord, type Question } from '@/api/practice';
import { useCurrentChild } from '@/utils/child';
import { celebrate } from '@/utils/celebrate';
import { speak, stopSpeak } from '@/utils/speech';
import { useTutorStore } from '@/store/tutor';
import { useUserStore } from '@/store/user';
import { storyHall, type StoryItem } from '@/api/story';
import { STORY_CATEGORIES } from '@/utils/story';
import { useRouter } from 'vue-router';
import { addDays, BADGE_LEVELS, CATEGORIES, DIFFICULTY, MOOD_LABELS, MOODS, WISH_STATUS, categoryOptions, starsOf, subjectMeta, weekday, ymd } from '@/utils/study';

/** 任务卡片 */
const TaskCard = defineComponent({
    props: { task: { type: Object as PropType<Task>, required: true } },
    emits: ['start', 'checkin'],
    setup(props, { emit }) {
        return () => {
            const t = props.task;
            const meta = subjectMeta(t.subject);
            const done = t.status === 2;
            return h('div', { class: ['task-card', { done }], style: { '--c': meta.color } }, [
                h('div', { class: 'task-emoji' }, done ? '✅' : meta.emoji),
                h('div', { class: 'task-body' }, [
                    h('div', { class: 'task-subject' }, `${meta.label} · ${t.minutes} 分钟 · +${t.points} ⭐${t.question_count ? ` · 📝 ${t.question_count} 道练习` : ''}`),
                    h('div', { class: 'task-title' }, t.title),
                    t.content ? h('div', { class: 'task-content' }, t.content) : null,
                ]),
                done
                    ? h('div', { class: 'task-done' }, [
                          h('div', null, '已打卡'),
                          t.score !== null && t.score !== undefined
                              ? h('div', { class: 'task-score' }, [h('span', { class: 'task-stars' }, '★'.repeat(Math.max(1, starsOf(t.score))) + '☆'.repeat(3 - Math.max(1, starsOf(t.score)))), ` ${t.score} 分`])
                              : null,
                      ])
                    : h('div', { class: 'task-actions' }, [
                          h(NButton, { round: true, type: 'primary', onClick: () => emit('start') }, () => (t.subject === 'english' && t.point_kind === 'read' ? '去精读' : t.question_count ? '开始练习' : t.status === 1 ? '继续' : '开始')),
                          // 有练习题的任务要做完练习才能打卡
                          t.question_count ? null : h(NButton, { round: true, quaternary: true, size: 'small', onClick: () => emit('checkin') }, () => '直接打卡'),
                      ]),
            ]);
        };
    },
});

const message = useMessage();
const tutor = useTutorStore();

const main = ref<Task[]>([]);
const side = ref<Task[]>([]);
const wishes = ref<Wish[]>([]);
const loading = ref(false);
const allTasks = computed(() => [...main.value, ...side.value]);
const doneCount = computed(() => allTasks.value.filter((t) => t.status === 2).length);
const pct = computed(() => (allTasks.value.length ? Math.round((doneCount.value / allTasks.value.length) * 100) : 0));
const today = ymd();
const todayText = `${today.slice(5, 7)}月${today.slice(8)}日 ${weekday(today)}`;

const loadWishes = async (id: number) => {
    wishes.value = (await listWish({ child_id: id, page: 1, page_size: 5 })).list;
};

const router = useRouter();
const userStore = useUserStore();
const todayStory = ref<StoryItem | null>(null);
const loadStory = async (id: number) => {
    todayStory.value = userStore.can('story:hall:view') ? (await storyHall(id).catch(() => null))?.today ?? null : null;
};

// 爸爸妈妈的话：取今天的反馈，没有就取昨天的
const parentWord = ref<{ date: string; comment: string; liked: boolean } | null>(null);
const loadParentWord = async (id: number) => {
    parentWord.value = null;
    for (const date of [today, addDays(today, -1)]) {
        const f = await dailyFeedback(id, date).catch(() => null);
        if (f && (f.comment || f.liked)) {
            parentWord.value = { date, comment: f.comment, liked: f.liked };
            return;
        }
    }
};

const { family, reload } = useCurrentChild(async (id) => {
    loading.value = true;
    drawn.value = null;
    try {
        const r = await todayTasks(id);
        main.value = r.main;
        side.value = r.side;
        loadWishes(id);
        loadStory(id);
        loadParentWord(id);
    } finally {
        loading.value = false;
    }
});

// ---------------------------------------------------------------- 专注计时
const active = ref<Task | null>(null);
const timerShow = ref(false);
const total = ref(0);
const remain = ref(0);
const paused = ref(false);
let tick = 0;
const clock = computed(() => {
    const s = Math.max(0, remain.value);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
});
const timerPct = computed(() => (total.value ? Math.round(((total.value - remain.value) / total.value) * 100) : 0));
const stopTick = () => window.clearInterval(tick);

/** 英语“课文精读”任务：直接去精读页，读完自动打卡 */
const isEnRead = (t: Task) => t.subject === 'english' && t.point_kind === 'read';
const enUnitHint = computed(() => main.value.find((t) => t.subject === 'english' && t.status !== 2 && t.unit_id)?.unit_id);

const start = (t: Task) => {
    if (isEnRead(t)) {
        if (t.status === 0) setTaskStatus(t.id, 1).then(() => (t.status = 1));
        router.push({ path: '/english/read', query: { unit: t.unit_id } });
        return;
    }
    if (t.question_count) {
        openPractice(t);
        return;
    }
    active.value = t;
    total.value = t.minutes * 60;
    remain.value = total.value;
    paused.value = false;
    timerShow.value = true;
    if (t.status === 0) {
        setTaskStatus(t.id, 1).then(() => (t.status = 1));
    }
    stopTick();
    tick = window.setInterval(() => {
        if (paused.value) return;
        remain.value--;
        if (remain.value === 0) {
            celebrate('star');
            if (!tutor.muted) speak('时间到啦，你真专注！记得打卡哦', { voice: tutor.config.tts_voice });
        }
    }, 1000);
};
const closeTimer = () => {
    stopTick();
    timerShow.value = false;
};
const finishTimer = () => {
    const used = Math.max(1, Math.round((total.value - remain.value) / 60));
    closeTimer();
    if (active.value) openCheckin(active.value, used);
};
onBeforeUnmount(stopTick);

// ---------------------------------------------------------------- 打卡
const checkinShow = ref(false);
const saving = ref(false);
const form = reactive({ mood: 4, minutes: 15, note: '' });
const badgeShow = ref(false);
const newBadges = ref<ChildBadge[]>([]);

const openCheckin = (t: Task, minutes?: number) => {
    active.value = t;
    Object.assign(form, { mood: 4, minutes: minutes ?? t.minutes, note: '' });
    checkinShow.value = true;
};

const submitCheckin = async () => {
    if (!active.value) return;
    saving.value = true;
    try {
        const r = await checkin({ task_id: active.value.id, ...form });
        active.value.status = 2;
        checkinShow.value = false;
        afterCheckin(r);
    } finally {
        saving.value = false;
    }
};

/** 打卡成功后的鼓励：提示、动效、朗读、新勋章 */
const afterCheckin = (r: CheckinResult, extra = '') => {
    message.success(`打卡成功！+${r.points} ⭐  已连续打卡 ${r.streak} 天${extra}`);
    celebrate(r.all_done ? 'confetti' : 'star');
    if (!tutor.muted && tutor.config.tts_enabled) {
        speak(r.all_done ? '哇，今天的任务全部完成了，你太棒了！' : '打卡成功，继续加油！', { voice: tutor.config.tts_voice, rate: tutor.config.tts_rate });
    }
    if (r.new_badges.length) {
        newBadges.value = r.new_badges;
        window.setTimeout(() => {
            celebrate('badge', r.new_badges[0].icon);
            badgeShow.value = true;
        }, 900);
    }
};

// ---------------------------------------------------------------- 练习
const practiceShow = ref(false);
const practiceTask = ref<Task | null>(null);
const practiceList = ref<Question[]>([]);
const practiceSaving = ref(false);

const openPractice = async (t: Task) => {
    const r = await practiceQuestions(t.id);
    if (!r.questions.length) {
        message.warning('这个任务的练习题还没准备好，先计时完成吧');
        t.question_count = 0;
        start(t);
        return;
    }
    practiceTask.value = t;
    practiceList.value = r.questions;
    practiceShow.value = true;
    if (t.status === 0) setTaskStatus(t.id, 1).then(() => (t.status = 1));
};

const closePractice = () => {
    stopSpeak();
    practiceShow.value = false;
};

const submitPracticeResult = async (data: { answers: AnswerRecord[]; minutes: number; mood: number; note: string }) => {
    const t = practiceTask.value;
    if (!t) return;
    practiceSaving.value = true;
    try {
        const r = await submitPractice({ task_id: t.id, ...data });
        t.status = 2;
        t.score = r.score;
        practiceShow.value = false;
        afterCheckin(r, r.wrong_added ? `，${r.wrong_added} 道题放进了错题本` : '');
    } finally {
        practiceSaving.value = false;
    }
};

// ---------------------------------------------------------------- 兴趣盲盒
const boxCategory = ref('');
const categorySelect = [{ label: '🎲 随机', value: '' }, ...CATEGORIES.map((c) => ({ label: `${c.emoji} ${c.label}`, value: c.value }))];
const drawing = ref(false);
const drawn = ref<BoxItem | null>(null);
const draw = async () => {
    drawing.value = true;
    drawn.value = null;
    try {
        const [r] = await Promise.all([drawBox(family.currentId, boxCategory.value || undefined), new Promise((ok) => setTimeout(ok, 900))]);
        drawn.value = r.item;
        side.value.push(r.task);
        celebrate('star');
    } finally {
        drawing.value = false;
    }
};

// ---------------------------------------------------------------- 愿望清单
const wish = reactive({ title: '', reason: '', category: 'science' });
const wishSaving = ref(false);
const submitWish = async () => {
    wishSaving.value = true;
    try {
        await addWish({ child_id: family.currentId, ...wish, title: wish.title.trim() });
        message.success('愿望已经告诉爸爸妈妈啦，等他们回复吧 🌠');
        Object.assign(wish, { title: '', reason: '' });
        loadWishes(family.currentId);
    } finally {
        wishSaving.value = false;
    }
};

defineExpose({ reload });
</script>

<style scoped>
.space {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 16px;
    align-items: start;
}
.en-hero {
    grid-column: 1 / -1;
}
.main {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
}
.tasks {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 20px;
    min-width: 0;
}
.today-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 8px;
}
.today-head h2 {
    margin: 0 0 4px;
    font-size: 22px;
}
.today-progress {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 260px;
    max-width: 100%;
    font-weight: 600;
}
.group-title {
    margin: 20px 0 10px;
    font-size: 17px;
}
.group-title small {
    font-weight: 400;
    font-size: 13px;
    color: var(--sb-text-3);
    margin-left: 6px;
}
.cards {
    display: grid;
    gap: 12px;
}
.empty {
    text-align: center;
    padding: 40px 0;
    color: var(--sb-text-3);
}
.empty.small {
    padding: 16px;
    background: var(--sb-fill-2);
    border-radius: 12px;
}
.cards :deep(.task-card) {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 2px solid var(--sb-fill);
    border-left: 6px solid var(--c);
    background: var(--sb-surface);
    transition: transform 0.15s, box-shadow 0.15s;
}
.cards :deep(.task-card:hover) {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.06);
}
.cards :deep(.task-card.done) {
    background: var(--sb-fill-2);
    opacity: 0.75;
}
.cards :deep(.task-emoji) {
    font-size: 34px;
    width: 48px;
    text-align: center;
    flex-shrink: 0;
}
.cards :deep(.task-body) {
    flex: 1;
    min-width: 0;
}
.cards :deep(.task-subject) {
    font-size: 12px;
    color: var(--sb-text-3);
}
.cards :deep(.task-title) {
    font-size: 17px;
    font-weight: 600;
    margin: 2px 0;
}
.cards :deep(.task-content) {
    font-size: 13px;
    color: var(--sb-text-2);
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}
.cards :deep(.task-actions) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}
.cards :deep(.task-done) {
    color: #2f9e44;
    font-weight: 600;
    flex-shrink: 0;
    text-align: center;
}
.cards :deep(.task-score) {
    font-size: 13px;
    color: var(--sb-text-2);
    font-weight: 400;
}
.cards :deep(.task-stars) {
    color: #fab005;
    letter-spacing: 1px;
}
.story-card {
    display: flex;
    align-items: center;
    gap: 12px;
    border: none;
    border-radius: 18px;
    padding: 14px 16px;
    text-align: left;
    cursor: pointer;
    color: var(--sb-text);
    transition: transform 0.15s;
}
.story-card:hover {
    transform: translateY(-2px);
}
.story-cover {
    font-size: 44px;
}
.story-body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
.story-body small {
    opacity: 0.7;
    font-weight: 600;
}
.story-body b {
    font-size: 17px;
}
.story-body span {
    font-size: 13px;
    opacity: 0.8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.practice-box {
    width: 760px;
    max-width: calc(100vw - 24px);
    border-radius: 20px;
    overflow: hidden;
    border: 3px solid var(--sb-primary-border);
    background: var(--sb-paper);
}
.aside {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
}
.word-card {
    background: var(--sb-highlight);
    color: #5c4400;
    border-radius: 16px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    line-height: 1.6;
}
.word-card small {
    font-weight: 400;
    opacity: 0.7;
    margin-left: 4px;
}
.word-card p {
    margin: 0;
}
.liked {
    font-size: 13px;
}
.box-card {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 16px;
}
.box-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.mystery {
    width: 100%;
    min-height: 120px;
    margin: 12px 0 6px;
    border: 3px dashed var(--sb-primary-border);
    border-radius: 16px;
    background: #fff9db;
    font-size: 56px;
    cursor: pointer;
}
.mystery:disabled {
    cursor: default;
}
.mystery.shaking span {
    display: inline-block;
    animation: shake 0.3s infinite;
}
.drawn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    font-size: 16px;
    animation: pop 0.4s ease-out;
}
.drawn-emoji {
    font-size: 40px;
}
.drawn small {
    color: var(--sb-text-3);
}
.center {
    text-align: center;
}
.wish-form {
    display: grid;
    gap: 8px;
    margin: 10px 0;
}
.wish-row {
    display: flex;
    gap: 8px;
}
.wish {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 6px 0;
    border-top: 1px dashed var(--sb-fill);
    font-size: 14px;
}
.timer {
    width: 420px;
    max-width: calc(100vw - 32px);
    background: var(--sb-surface);
    border-radius: 20px;
    padding: 28px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    text-align: center;
}
.timer-title {
    font-size: 20px;
    font-weight: 700;
}
.timer-content {
    color: var(--sb-text-2);
    font-size: 14px;
}
.clock {
    display: flex;
    flex-direction: column;
    align-items: center;
}
.clock b {
    font-size: 40px;
    font-variant-numeric: tabular-nums;
}
.clock span {
    color: var(--sb-text-3);
}
.timer-btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
}
.mood-q {
    margin-bottom: 10px;
}
.moods {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 16px;
}
.mood {
    flex: 1;
    border: 2px solid var(--sb-fill);
    background: var(--sb-surface);
    border-radius: 12px;
    padding: 8px 0;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.mood span {
    font-size: 30px;
}
.mood small {
    font-size: 12px;
    color: var(--sb-text-3);
}
.mood.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.new-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
    margin-bottom: 12px;
}
.new-badge-icon {
    width: 96px;
    height: 96px;
    border-radius: 50%;
    border: 5px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 52px;
    background: var(--sb-paper);
}
@keyframes shake {
    0%,
    100% {
        transform: rotate(0);
    }
    25% {
        transform: rotate(-12deg);
    }
    75% {
        transform: rotate(12deg);
    }
}
@keyframes pop {
    from {
        transform: scale(0.5);
        opacity: 0;
    }
}
@media (max-width: 1100px) {
    .space {
        grid-template-columns: 1fr;
    }
    /* 窄屏时右栏排到下面：三张卡片并排，放不下再换行 */
    .aside {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
        align-items: start;
    }
}
@media (max-width: 640px) {
    .tasks {
        padding: 14px;
    }
    .cards :deep(.task-card) {
        flex-wrap: wrap;
    }
    .cards :deep(.task-body) {
        flex-basis: calc(100% - 62px);
    }
    .cards :deep(.task-actions) {
        width: 100%;
        flex-direction: row-reverse;
        justify-content: flex-start;
        gap: 8px;
    }
}
</style>
