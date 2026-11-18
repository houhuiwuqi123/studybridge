<template>
    <n-card :bordered="false" class="page-card">
        <div class="day-bar">
            <n-button quaternary @click="shift(-1)">‹ 前一天</n-button>
            <n-date-picker v-model:formatted-value="date" value-format="yyyy-MM-dd" type="date" :is-date-disabled="(ts: number) => ts > Date.now()" style="width: 160px" @update:formatted-value="reload" />
            <n-button quaternary :disabled="date >= today" @click="shift(1)">后一天 ›</n-button>
            <n-button v-if="date !== today" text type="primary" @click="(date = today), reload()">回到今天</n-button>
        </div>
    </n-card>

    <n-spin :show="loading">
        <n-grid v-if="data" cols="1 l:3" responsive="screen" :x-gap="16" :y-gap="16">
            <n-gi span="1 l:2">
                <n-card :bordered="false" :title="`${family.current?.avatar || ''} ${family.current?.nickname || family.current?.name || ''} · ${md(date)} ${weekday(date)}`">
                    <n-grid cols="2 s:3 m:5" responsive="screen" :y-gap="12" class="sum">
                        <n-gi><n-statistic label="完成任务" :value="`${data.done} / ${data.total}`" /></n-gi>
                        <n-gi><n-statistic label="学习时长" :value="duration(data.minutes)" /></n-gi>
                        <n-gi><n-statistic label="获得积分" :value="`+${data.points}`" /></n-gi>
                        <n-gi><n-statistic label="练习正确率" :value="data.accuracy === null ? '-' : `${data.accuracy}%`" /></n-gi>
                        <n-gi><n-statistic label="今日心情" :value="data.mood ? `${MOODS[Math.round(data.mood)]} ${MOOD_LABELS[Math.round(data.mood)]}` : '-'" /></n-gi>
                    </n-grid>

                    <n-divider title-placement="left">任务明细</n-divider>
                    <div v-for="t in data.tasks" :key="t.id" class="task">
                        <span class="task-icon">{{ t.status === 2 ? '✅' : t.status === 3 ? '⏭️' : '⬜' }}</span>
                        <div class="task-body">
                            <div>
                                <n-tag size="small" :bordered="false" :type="t.track === 'main' ? 'info' : 'warning'">{{ t.track === 'main' ? '主线' : '支线' }}</n-tag>
                                {{ subjectMeta(t.subject).emoji }} <b>{{ t.title }}</b>
                                <span class="muted"> · 建议 {{ t.minutes }} 分钟</span>
                            </div>
                            <div v-for="c in checkinsOf(t.id)" :key="c.id" class="checkin">
                                {{ formatTime(c.created_on).slice(11) }} 打卡 · 用时 {{ c.minutes }} 分钟 · {{ MOODS[c.mood] }} {{ MOOD_LABELS[c.mood] }}
                                <template v-if="c.score !== null && c.score !== undefined"> · 练习答对 {{ c.correct }}/{{ c.total }}（{{ c.score }} 分）</template>
                                <div v-if="c.note" class="note">“{{ c.note }}”</div>
                            </div>
                        </div>
                        <n-tag size="small" :type="TASK_STATUS[t.status].type" :bordered="false">{{ TASK_STATUS[t.status].label }}</n-tag>
                    </div>
                    <n-empty v-if="!data.tasks.length" description="这一天没有安排任务" />
                    <n-alert v-if="data.wrong_added" type="warning" :show-icon="false" style="margin-top: 12px">
                        今天有 {{ data.wrong_added }} 道题答错，已放进错题本，可以提醒孩子在「错题本」里复习。
                    </n-alert>
                    <div v-if="data.stories?.length" class="stories">
                        <div class="stories-head">📖 今天读的故事</div>
                        <div v-for="r in data.stories" :key="r.id" class="story-read">
                            <div>
                                <b>《{{ r.story_title }}》</b>
                                <span class="muted"> · {{ STORY_CATEGORIES[r.category].label }}<template v-if="r.total"> · 动脑题 {{ r.correct }}/{{ r.total }}</template></span>
                            </div>
                            <div v-for="(t, i) in r.thoughts" :key="i" class="thought">
                                <div class="muted">💬 {{ t.prompt }}</div>
                                <div>🙋 {{ t.answer }}</div>
                            </div>
                        </div>
                        <div class="muted tip">可以在下面的反馈里和孩子聊聊这些想法 💡</div>
                    </div>
                    <div v-if="data.videos?.length" class="stories videos">
                        <div class="stories-head">🎬 今天看的视频 <span class="muted">· 共 {{ minutesText(data.videos.reduce((s, v) => s + v.seconds, 0)) }}</span></div>
                        <div v-for="v in data.videos" :key="v.id" class="video-row">
                            <span>{{ subjectMeta(v.subject).emoji }} {{ v.video_title }}</span>
                            <span class="muted">{{ minutesText(v.seconds) }} · {{ v.completed ? '看完' : '没看完' }}<template v-if="v.score !== null"> · 答题 {{ v.score }} 分</template></span>
                        </div>
                    </div>
                </n-card>
            </n-gi>

            <n-gi>
                <n-card :bordered="false" title="💌 给孩子的反馈">
                    <div class="like-row">
                        <button type="button" class="like" :class="{ on: liked }" :disabled="!canComment" @click="liked = !liked">
                            {{ liked ? '❤️' : '🤍' }}
                        </button>
                        <span class="muted">{{ liked ? '已为今天点赞' : '为今天的表现点个赞' }}</span>
                    </div>
                    <n-input v-model:value="comment" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" :maxlength="300" show-count :disabled="!canComment" placeholder="写几句鼓励或建议，孩子会在学习空间看到（学习助手也会读给 TA 听）" />
                    <div class="phrases">
                        <n-button v-for="p in PHRASES" :key="p" size="tiny" round secondary :disabled="!canComment" @click="comment = comment ? `${comment}${p}` : p">{{ p }}</n-button>
                    </div>
                    <n-button v-if="canComment" type="primary" block :loading="saving" style="margin-top: 12px" @click="save">保存反馈</n-button>
                    <div v-if="data.commented_on" class="muted saved">{{ data.parent_name }} 于 {{ formatTime(data.commented_on) }} 反馈</div>
                </n-card>
            </n-gi>
        </n-grid>
        <n-empty v-else-if="!family.currentId" description="请先在顶部选择孩子" style="margin-top: 60px" />
    </n-spin>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { commentDaily, dailyFeedback, type DailyFeedback } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { formatTime } from '@/utils/format';
import { STORY_CATEGORIES } from '@/utils/story';
import { minutesText } from '@/utils/video';
import { MOOD_LABELS, MOODS, TASK_STATUS, addDays, duration, md, subjectMeta, weekday, ymd } from '@/utils/study';

const PHRASES = ['今天很专注，为你骄傲！', '遇到难题没有放弃，真棒！', '明天我们一起复习一下错题吧。', '记得早点休息哦。', '支线任务完成得很有创意！'];

const store = useUserStore();
const message = useMessage();
const today = ymd();
const date = ref(today);
const data = ref<DailyFeedback | null>(null);
const loading = ref(false);
const saving = ref(false);
const comment = ref('');
const liked = ref(false);
const canComment = computed(() => store.can('feedback:daily:comment'));

const load = async (id: number) => {
    loading.value = true;
    try {
        data.value = await dailyFeedback(id, date.value);
        comment.value = data.value.comment;
        liked.value = data.value.liked;
    } finally {
        loading.value = false;
    }
};
const { family, reload } = useCurrentChild(load);

const shift = (n: number) => {
    date.value = addDays(date.value, n);
    reload();
};

const checkinsOf = (taskId: number) => data.value?.checkins.filter((c) => c.task_id === taskId) ?? [];

const save = async () => {
    saving.value = true;
    try {
        await commentDaily({ child_id: family.currentId, date: date.value, comment: comment.value.trim(), liked: liked.value });
        message.success('反馈已保存');
        reload();
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.stories {
    margin-top: 14px;
    background: #f3f0ff;
    border-radius: 12px;
    padding: 10px 14px;
    display: grid;
    gap: 8px;
}
.stories-head {
    font-weight: 600;
}
.videos {
    background: #e7f5ff;
}
.video-row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
}
.story-read {
    display: grid;
    gap: 4px;
}
.thought {
    background: var(--sb-surface);
    border-radius: 8px;
    padding: 6px 10px;
    line-height: 1.6;
}
.stories .tip {
    font-size: 12px;
}
.day-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.sum {
    margin-bottom: 4px;
}
.task {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 0;
    border-bottom: 1px dashed var(--sb-border);
}
.task-icon {
    font-size: 18px;
}
.task-body {
    flex: 1;
    min-width: 0;
}
.checkin {
    font-size: 13px;
    color: var(--sb-text-2);
    margin-top: 4px;
}
.note {
    background: #fff9db;
    border-radius: 6px;
    padding: 4px 8px;
    margin-top: 4px;
    color: #7a5a2e;
}
.like-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
}
.like {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 2px solid #ffe3e3;
    background: var(--sb-surface);
    font-size: 24px;
    cursor: pointer;
    transition: transform 0.15s;
}
.like.on {
    background: #fff5f5;
    transform: scale(1.08);
}
.phrases {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}
.saved {
    margin-top: 8px;
    text-align: center;
}
</style>
