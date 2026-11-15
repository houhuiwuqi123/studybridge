<template>
    <div class="hall">
        <div class="head card-box">
            <div>
                <h2>🎬 视频库</h2>
                <div class="muted">爸爸妈妈挑好的学习视频：看完答几道小题，学到的单词和句子会进错题本帮你复习</div>
            </div>
            <div class="stats">
                <div class="stat">
                    <b>{{ hall?.stats.done ?? 0 }}<small> / {{ hall?.stats.total ?? 0 }}</small></b>
                    <span>看完的视频</span>
                </div>
                <div class="stat blue">
                    <b>{{ Math.floor(todaySeconds / 60) }}<small v-if="limit"> / {{ limit }}</small></b>
                    <span>今天看了（分钟）</span>
                </div>
            </div>
        </div>

        <div v-if="!family.currentId" class="card-box empty">请先在顶部选择一个孩子</div>

        <template v-else>
            <n-alert v-if="limit && leftSeconds <= 0" type="info" :show-icon="false" class="rest-tip">
                🌙 今天的 {{ limit }} 分钟视频时间用完啦，眼睛休息一下，去
                <router-link to="/story/hall">故事馆</router-link>
                读个故事吧！
            </n-alert>

            <!-- 继续看 -->
            <button v-if="next && (!limit || leftSeconds > 0)" type="button" class="next" :style="{ background: bgOf(next.subject) }" @click="open(next)">
                <span class="next-cover">{{ next.cover }}</span>
                <span class="next-body">
                    <span class="next-tag">{{ next.watched ? '▶ 接着看' : '⭐ 下一个' }}<template v-if="next.series"> · {{ next.series }}</template></span>
                    <b>{{ next.title }}</b>
                    <span>{{ next.summary }}</span>
                    <span class="next-meta">{{ clock(next.duration) }}<template v-if="next.question_count"> · 看完答 {{ next.question_count }} 题</template> · +{{ next.points }} ⭐</span>
                </span>
                <span class="next-go">{{ next.watched ? '继续 →' : '开始看 →' }}</span>
            </button>

            <div class="card-box">
                <div class="tabs" role="tablist">
                    <button v-for="t in tabs" :key="t.value" type="button" role="tab" class="tab" :class="{ on: tab === t.value }" :aria-selected="tab === t.value" @click="tab = t.value">{{ t.label }}</button>
                </div>
                <n-spin :show="loading">
                    <div v-for="g in groups" :key="g.name" class="group">
                        <div class="group-head">
                            <b>{{ g.name || '更多视频' }}</b>
                            <span class="muted">{{ g.list.filter((v) => v.done).length }} / {{ g.list.length }} 看完</span>
                        </div>
                        <div class="grid">
                            <button v-for="v in g.list" :key="v.id" type="button" class="video" :class="{ done: v.done }" @click="open(v)">
                                <span class="cover" :style="{ background: bgOf(v.subject) }">
                                    <img v-if="v.cover_url" :src="v.cover_url" alt="" />
                                    <span v-else class="cover-emoji">{{ v.cover }}</span>
                                    <span class="dur">{{ clock(v.duration) }}</span>
                                    <span v-if="v.series && v.episode" class="ep">第 {{ v.episode }} 集</span>
                                    <span v-if="v.done" class="check">✓</span>
                                </span>
                                <span class="v-body">
                                    <b>{{ v.title }}</b>
                                    <span class="v-meta">
                                        <span :style="{ color: subjectMeta(v.subject).color }">{{ subjectMeta(v.subject).emoji }} {{ subjectMeta(v.subject).label }}</span>
                                        <template v-if="v.question_count"> · {{ v.question_count }} 题</template>
                                        <template v-if="v.best_score !== null && v.best_score !== undefined"> · 🏅 {{ v.best_score }} 分</template>
                                    </span>
                                    <span v-if="!v.done && v.watched" class="v-progress"><i :style="{ width: `${progressOf(v)}%` }" /></span>
                                </span>
                            </button>
                        </div>
                    </div>
                    <n-empty v-if="!groups.length && !loading" description="还没有视频，请爸爸妈妈在「视频管理」里添加" style="padding: 30px 0" />
                </n-spin>
            </div>
        </template>

        <n-modal v-model:show="watchShow" :mask-closable="false" :close-on-esc="false">
            <div class="watch-box">
                <VideoWatcher v-if="watching && hall" :video="watching" :child-id="family.currentId" :setting="hall.setting" :today-seconds="todaySeconds" @close="closeWatch" @changed="onChanged" />
            </div>
        </n-modal>

        <n-modal v-model:show="badgeShow" preset="card" title="🎊 获得新勋章！" style="width: 360px; max-width: calc(100vw - 32px)">
            <div v-for="b in newBadges" :key="b.name" class="new-badge">
                <span class="new-badge-icon">{{ b.icon }}</span>
                <b>{{ b.name }}</b>
            </div>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useDialog } from 'naive-ui';
import VideoWatcher from '@/components/video/VideoWatcher.vue';
import { videoHall, type VideoHall, type VideoItem } from '@/api/video';
import { useCurrentChild } from '@/utils/child';
import { subjectMeta } from '@/utils/study';
import { celebrate } from '@/utils/celebrate';
import { COMPLETE_RATIO, clock } from '@/utils/video';

const dialog = useDialog();
const hall = ref<VideoHall | null>(null);
const loading = ref(false);
const todaySeconds = ref(0);

const load = async (childId: number) => {
    loading.value = true;
    try {
        hall.value = await videoHall(childId);
        todaySeconds.value = hall.value.today.seconds;
    } finally {
        loading.value = false;
    }
};
const { family, reload } = useCurrentChild(load);

const limit = computed(() => hall.value?.setting.daily_minutes ?? 0);
const leftSeconds = computed(() => limit.value * 60 - todaySeconds.value);

// 学科页签：只显示有视频的学科
const tab = ref('all');
const tabs = computed(() => {
    const subjects = [...new Set((hall.value?.list ?? []).map((v) => v.subject))];
    return [{ label: '全部', value: 'all' }, ...subjects.map((s) => ({ label: `${subjectMeta(s).emoji} ${subjectMeta(s).label}`, value: s }))];
});
const groups = computed(() => {
    const list = (hall.value?.list ?? []).filter((v) => tab.value === 'all' || v.subject === tab.value);
    const map = new Map<string, VideoItem[]>();
    for (const v of list) map.set(v.series, [...(map.get(v.series) ?? []), v]);
    return [...map.entries()].map(([name, list]) => ({ name, list })).sort((a, b) => (!a.name ? 1 : !b.name ? -1 : 0));
});
/** 接着看：看了一半的优先，其次是合集里下一个没看完的、适合年级的 */
const next = computed(() => {
    const list = hall.value?.list ?? [];
    const grade = family.current?.grade ?? 0;
    return list.find((v) => !v.done && (v.watched ?? 0) > 0) ?? list.find((v) => !v.done && grade >= v.grade_min && grade <= v.grade_max) ?? list.find((v) => !v.done) ?? null;
});

const bgOf = (subject: string) => `${subjectMeta(subject).color}1f`;
const progressOf = (v: VideoItem) => (v.duration ? Math.min(100, Math.round(((v.watched ?? 0) / (v.duration * COMPLETE_RATIO)) * 100)) : 0);

// ---------------------------------------------------------------- 观看
const watchShow = ref(false);
const watching = ref<VideoItem | null>(null);
const open = (v: VideoItem) => {
    if (limit.value && leftSeconds.value <= 0) {
        // 时间用完了：看过够时长、还没答题的视频仍然可以进去答题
        const canQuiz = v.question_count > 0 && !v.done && (v.watched ?? 0) >= v.duration * COMPLETE_RATIO;
        if (!canQuiz) {
            dialog.info({ title: '🌙 今天的视频时间用完啦', content: '眼睛也要休息哦，明天再来看吧！', positiveText: '好的' });
            return;
        }
    }
    watching.value = v;
    watchShow.value = true;
};
const closeWatch = () => {
    watchShow.value = false;
    watching.value = null;
    reload();
};

const badgeShow = ref(false);
const newBadges = ref<{ name: string; icon: string }[]>([]);
const onChanged = (d: { todaySeconds: number; badges: { name: string; icon: string }[] }) => {
    todaySeconds.value = d.todaySeconds;
    if (d.badges.length) {
        newBadges.value = d.badges;
        badgeShow.value = true;
        celebrate('badge', d.badges[0].icon);
    }
};
</script>

<style scoped>
.hall {
    display: grid;
    gap: 16px;
}
.card-box {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 18px 20px;
}
.head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
}
.head h2 {
    margin: 0 0 4px;
}
.stats {
    display: flex;
    gap: 12px;
}
.stat {
    background: var(--sb-primary-soft);
    border-radius: 14px;
    padding: 10px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.stat b {
    font-size: 26px;
    color: var(--sb-primary-strong);
}
.stat small {
    font-size: 14px;
    color: var(--sb-text-4);
}
.stat span {
    font-size: 13px;
    color: var(--sb-text-3);
    white-space: nowrap;
}
.stat.blue {
    background: #e7f5ff;
}
.stat.blue b {
    color: #1971c2;
}
.empty {
    text-align: center;
    color: var(--sb-text-3);
}
.rest-tip {
    border-radius: 14px;
}
.next {
    display: flex;
    align-items: center;
    gap: 18px;
    border: none;
    border-radius: 20px;
    padding: 18px 22px;
    text-align: left;
    cursor: pointer;
    font: inherit;
    color: inherit;
}
.next:focus-visible {
    outline: 3px solid #4dabf7;
}
.next-cover {
    font-size: 56px;
    line-height: 1;
}
.next-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.next-body b {
    font-size: 20px;
}
.next-tag {
    font-size: 13px;
    color: var(--sb-primary-strong);
    font-weight: 600;
}
.next-meta {
    font-size: 13px;
    color: var(--sb-text-3);
}
.next-go {
    background: var(--sb-surface);
    border-radius: 20px;
    padding: 8px 16px;
    font-weight: 600;
    color: var(--sb-primary-strong);
    white-space: nowrap;
}
.tabs {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 14px;
}
.tab {
    border: none;
    background: var(--sb-fill);
    border-radius: 18px;
    padding: 6px 14px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text-2);
}
.tab.on {
    background: var(--sb-primary-light);
    color: #fff;
}
.tab:focus-visible {
    outline: 3px solid #4dabf7;
}
.group + .group {
    margin-top: 18px;
}
.group-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-bottom: 10px;
}
.group-head b {
    font-size: 16px;
}
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 14px;
}
.video {
    display: flex;
    flex-direction: column;
    border: 2px solid var(--sb-fill);
    border-radius: 18px;
    background: var(--sb-surface);
    padding: 0;
    overflow: hidden;
    cursor: pointer;
    text-align: left;
    font: inherit;
    color: inherit;
    transition: border-color 0.15s, transform 0.15s;
}
.video:hover {
    border-color: var(--sb-primary-border);
    transform: translateY(-2px);
}
.video:focus-visible {
    outline: 3px solid #4dabf7;
}
.cover {
    position: relative;
    aspect-ratio: 16 / 9;
    display: flex;
    align-items: center;
    justify-content: center;
}
.cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.cover-emoji {
    font-size: 52px;
}
.dur,
.ep {
    position: absolute;
    bottom: 6px;
    font-size: 12px;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
    border-radius: 8px;
    padding: 1px 7px;
}
.dur {
    right: 6px;
}
.ep {
    left: 6px;
}
.check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: #40c057;
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
}
.v-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px 12px;
}
.v-meta {
    font-size: 12px;
    color: var(--sb-text-3);
}
.v-progress {
    height: 6px;
    background: var(--sb-fill);
    border-radius: 3px;
    overflow: hidden;
}
.v-progress i {
    display: block;
    height: 100%;
    background: #fab005;
}
.watch-box {
    width: 860px;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    border-radius: 20px;
    background: var(--sb-paper);
    border: 3px solid var(--sb-primary-border);
    padding: 16px 18px;
}
.new-badge {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 16px;
}
.new-badge-icon {
    font-size: 40px;
}
@media (max-width: 640px) {
    .next {
        flex-wrap: wrap;
    }
    .next {
        gap: 12px;
        padding: 16px;
    }
    .next-cover {
        font-size: 44px;
    }
    .next-body {
        flex: 1 1 calc(100% - 60px);
    }
    .next-go {
        margin-left: auto;
    }
    .stats {
        width: 100%;
    }
    .stat {
        flex: 1;
    }
}
@media (prefers-reduced-motion: reduce) {
    .video {
        transition: none;
    }
    .video:hover {
        transform: none;
    }
}
</style>
