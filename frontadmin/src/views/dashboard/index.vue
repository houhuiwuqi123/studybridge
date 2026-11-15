<template>
    <div>
        <n-card v-if="family.loaded && !family.children.length" :bordered="false">
            <n-empty description="还没有孩子档案">
                <template #extra>
                    <n-button v-if="store.can('family:child:add')" type="primary" @click="router.push('/family/child')">去添加孩子</n-button>
                    <span v-else class="muted">请联系管理员为你的账号绑定孩子</span>
                </template>
            </n-empty>
        </n-card>

        <n-spin v-else :show="loading">
            <template v-if="board">
                <!-- 孩子概览 -->
                <div class="hero">
                    <div class="hero-main">
                        <div class="hero-avatar">{{ board.child.avatar || '🙂' }}</div>
                        <div>
                            <h2>{{ greeting }}，{{ board.child.nickname || board.child.name }}！</h2>
                            <div class="hero-sub">{{ gradeLabel(board.child.grade) }} · {{ encourage }}</div>
                            <n-button v-if="store.can('study:space:view')" type="primary" round style="margin-top: 12px" @click="router.push('/study/space')">
                                🚀 进入学习空间
                            </n-button>
                        </div>
                    </div>
                    <div class="hero-ring">
                        <n-progress type="circle" :percentage="todayPct" :stroke-width="9" color="var(--sb-primary)" rail-color="var(--sb-primary-soft)" :style="{ width: '108px' }">
                            <div class="ring-text">
                                <b>{{ board.today.done }}/{{ board.today.total }}</b>
                                <span>今日任务</span>
                            </div>
                        </n-progress>
                    </div>
                </div>

                <n-grid cols="2 s:4" responsive="screen" :x-gap="16" :y-gap="16" class="stats">
                    <n-gi v-for="s in stats" :key="s.label">
                        <div class="stat">
                            <span class="stat-icon">{{ s.icon }}</span>
                            <div>
                                <div class="stat-value">{{ s.value }}<small>{{ s.unit }}</small></div>
                                <div class="stat-label">{{ s.label }}</div>
                            </div>
                        </div>
                    </n-gi>
                </n-grid>

                <n-grid cols="1 l:3" responsive="screen" :x-gap="16" :y-gap="16">
                    <n-gi span="1 l:2">
                        <n-card title="近 7 天完成任务" :bordered="false" size="small" class="card">
                            <WeekBars :days="board.week" />
                        </n-card>
                    </n-gi>
                    <n-gi>
                        <n-card title="本周学科进度" :bordered="false" size="small" class="card">
                            <div v-for="s in board.subjects" :key="s.track + s.subject" class="subject">
                                <span class="subject-name">{{ subjectMeta(s.subject).emoji }} {{ subjectMeta(s.subject).label }}</span>
                                <n-progress
                                    type="line"
                                    :percentage="s.total ? Math.round((s.done / s.total) * 100) : 0"
                                    :show-indicator="false"
                                    :height="10"
                                    :color="s.track === 'main' ? '#2a78d6' : '#eb6834'"
                                    rail-color="#f1f3f5"
                                />
                                <span class="subject-num">{{ s.done }}/{{ s.total }}</span>
                            </div>
                            <n-empty v-if="!board.subjects.length" size="small" description="本周还没有安排任务" />
                        </n-card>
                    </n-gi>
                    <n-gi span="1 l:2">
                        <n-card title="最近获得的勋章" :bordered="false" size="small" class="card">
                            <template #header-extra>
                                <n-button text type="primary" @click="router.push('/growth/badge')">勋章墙 →</n-button>
                            </template>
                            <div class="badges">
                                <div v-for="b in board.badges_recent" :key="b.id" class="badge" :title="b.reason || b.description">
                                    <span class="badge-icon" :style="{ borderColor: BADGE_LEVELS[b.level].color }">{{ b.icon }}</span>
                                    <b>{{ b.name }}</b>
                                    <span class="muted">{{ formatDate(b.awarded_on) }}</span>
                                </div>
                                <n-empty v-if="!board.badges_recent.length" size="small" description="完成任务就能获得第一枚勋章啦" />
                            </div>
                        </n-card>
                    </n-gi>
                    <n-gi>
                        <n-card title="即将解锁" :bordered="false" size="small" class="card">
                            <div v-for="n in board.next_badges" :key="n.badge.id" class="next">
                                <span class="next-icon">{{ n.badge.icon }}</span>
                                <div class="next-body">
                                    <div class="next-title">
                                        <b>{{ n.badge.name }}</b>
                                        <span class="muted">{{ n.current }}/{{ n.badge.threshold }}{{ BADGE_RULES[n.badge.rule]?.unit }}</span>
                                    </div>
                                    <n-progress type="line" :percentage="Math.min(100, Math.round((n.current / n.badge.threshold) * 100))" :show-indicator="false" :height="8" color="#fab219" rail-color="#fff3bf" />
                                    <div class="muted">{{ BADGE_RULES[n.badge.rule]?.label }}，还差 {{ Math.max(0, n.badge.threshold - n.current) }}{{ BADGE_RULES[n.badge.rule]?.unit }}</div>
                                </div>
                            </div>
                            <n-empty v-if="!board.next_badges.length" size="small" description="所有勋章都拿到啦！" />
                        </n-card>
                    </n-gi>
                </n-grid>
            </template>
        </n-spin>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import WeekBars from '@/components/WeekBars.vue';
import { growthBoard, type Board } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { BADGE_LEVELS, BADGE_RULES, duration, gradeLabel, subjectMeta } from '@/utils/study';

const store = useUserStore();
const router = useRouter();
const board = ref<Board | null>(null);
const loading = ref(false);

const { family } = useCurrentChild(async (id) => {
    loading.value = true;
    try {
        board.value = await growthBoard(id);
    } finally {
        loading.value = false;
    }
});

const hour = new Date().getHours();
const greeting = hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

const todayPct = computed(() => (board.value?.today.total ? Math.round((board.value.today.done / board.value.today.total) * 100) : 0));
const encourage = computed(() => {
    const t = board.value?.today;
    if (!t || !t.total) return '今天还没有安排任务，去挑一个兴趣盲盒吧';
    if (t.done >= t.total) return '今天的任务全部完成，太厉害了！';
    if (t.done === 0) return '新的一天，从第一个小任务开始吧';
    return `再完成 ${t.total - t.done} 个任务就大功告成啦`;
});

const stats = computed(() => {
    const b = board.value;
    if (!b) return [];
    return [
        { icon: '🔥', label: `连续打卡（最长 ${b.child.max_streak} 天）`, value: b.child.streak, unit: '天' },
        { icon: '⭐', label: '累计积分', value: b.child.points, unit: '分' },
        { icon: '🏅', label: '获得勋章', value: b.child.badge_count, unit: '枚' },
        { icon: '⏱️', label: '今日学习时长', value: duration(b.today.minutes), unit: '' },
    ];
});

const formatDate = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
};
</script>

<style scoped>
.hero {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 20px 24px;
    border-radius: 16px;
    background: linear-gradient(120deg, var(--sb-primary-soft) 0%, #fff9db 55%, #e7f5ff 100%);
    margin-bottom: 16px;
}
.hero-main {
    display: flex;
    align-items: center;
    gap: 18px;
    min-width: 0;
}
.hero-avatar {
    width: 76px;
    height: 76px;
    border-radius: 50%;
    background: var(--sb-surface);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 44px;
    box-shadow: 0 4px 14px rgba(247, 103, 7, 0.18);
    flex-shrink: 0;
}
.hero h2 {
    margin: 0 0 4px;
    font-size: 22px;
}
.hero-sub {
    color: #7a5a2e;
}
.ring-text {
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1.2;
}
.ring-text b {
    font-size: 20px;
}
.ring-text span {
    font-size: 12px;
    color: var(--sb-text-3);
}
.stats {
    margin-bottom: 16px;
}
.stat {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--sb-surface);
    border-radius: 12px;
    padding: 14px 16px;
}
.stat-icon {
    font-size: 30px;
}
.stat-value {
    font-size: 22px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
}
.stat-value small {
    font-size: 13px;
    font-weight: 400;
    margin-left: 2px;
    color: var(--sb-text-2);
}
.stat-label {
    font-size: 12px;
    color: var(--sb-text-3);
}
.card {
    height: 100%;
    border-radius: 12px;
}
.subject {
    display: grid;
    grid-template-columns: 96px 1fr 44px;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
    font-size: 14px;
}
.subject-num {
    text-align: right;
    color: var(--sb-text-2);
    font-variant-numeric: tabular-nums;
}
.badges {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
}
.badge {
    width: 96px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
    font-size: 13px;
}
.badge-icon {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    border: 4px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 32px;
    background: var(--sb-paper);
}
.next {
    display: flex;
    gap: 12px;
    margin-bottom: 14px;
}
.next-icon {
    font-size: 30px;
    filter: grayscale(0.6);
}
.next-body {
    flex: 1;
    min-width: 0;
    font-size: 13px;
}
.next-title {
    display: flex;
    justify-content: space-between;
    margin-bottom: 4px;
}
@media (max-width: 640px) {
    .hero {
        flex-direction: column;
        align-items: flex-start;
        padding: 16px;
    }
    .hero-ring {
        align-self: center;
    }
}
</style>
