<template>
    <div>
        <n-card v-if="family.loaded && !family.children.length" :bordered="false">
            <n-empty description="还没有孩子档案">
                <template #extra>
                    <span v-if="!store.member" class="muted">这里是家长、孩子看学习情况的地方；管理员请从左侧菜单管理课程库、故事课和账号</span>
                    <n-button v-else-if="store.can('family:child:add')" type="primary" @click="router.push('/family/child')">去添加孩子</n-button>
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

                <!-- 探索档案：做过的探索就是作品集；做到一半的可以直接接着做（没有分数，只有尝试） -->
                <section v-if="lab" class="journal">
                    <header class="journal-head">
                        <div>
                            <small>🧭 探索档案</small>
                            <h3>{{ journalTitle }}</h3>
                        </div>
                        <div class="journal-nums">
                            <span><b>{{ lab.stats.challenges }}</b>个挑战</span>
                            <span><b>{{ lab.stats.attempts }}</b>次尝试</span>
                            <span><b>{{ lab.stats.retries }}</b>次跌倒再来</span>
                            <span><b>{{ lab.stats.works }}</b>件作品</span>
                        </div>
                    </header>

                    <div v-if="recent.length" class="journal-list">
                        <button v-for="r in recent" :key="r.challenge.id" type="button" class="trip" :class="{ doing: r.status === 'doing' }" @click="openTrip(r)">
                            <span class="trip-emoji" :style="{ background: LAB_KINDS[r.kind].bg }" aria-hidden="true">{{ r.challenge.emoji }}</span>
                            <span class="trip-body">
                                <b>{{ r.challenge.title }}</b>
                                <span class="trip-meta">
                                    <i :style="{ color: LAB_KINDS[r.kind].color }">{{ LAB_KINDS[r.kind].label }}</i>
                                    · 第 {{ r.no }} 次 · {{ ago(r.modified_on) }}
                                </span>
                            </span>
                            <span class="trip-act">{{ r.status === 'doing' ? (canPlay ? '▶ 接着做' : '做到一半') : canPlay ? '↻ 再试一次' : '看看记录' }}</span>
                        </button>
                    </div>
                    <p v-else class="journal-empty">还没有出发过。去星辰学院点亮第一颗星，做过的挑战都会收进这里，做到一半也能从这里接着来。</p>

                    <footer class="journal-foot">
                        <span class="muted">{{ LAB_RULES.join(' · ') }}</span>
                        <div class="journal-btns">
                            <n-button v-if="store.can('growth:footprint:list')" size="small" round ghost color="#ffffff" text-color="#ffffff" @click="router.push('/growth/footprint')">📒 全部作品集</n-button>
                            <n-button v-if="store.can('lab:hall:view')" size="small" type="primary" round @click="router.push('/lab/hall')">🚀 找新的挑战</n-button>
                        </div>
                    </footer>
                </section>
                <LabPlayer v-if="tripCur && board" :show="tripShow" :child-id="board.child.id" :challenge="tripCur" @close="tripShow = false" @change="loadLab(board.child.id)" />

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
import LabPlayer from '@/components/lab/LabPlayer.vue';
import { listLabAttempts, type LabAttemptItem, type LabChallenge, type LabStats } from '@/api/lab';
import { LAB_KINDS, LAB_RULES } from '@/utils/lab';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { BADGE_LEVELS, BADGE_RULES, duration, gradeLabel, subjectMeta } from '@/utils/study';

const store = useUserStore();
const router = useRouter();
const board = ref<Board | null>(null);
const loading = ref(false);

const { family } = useCurrentChild(async (id) => {
    loading.value = true;
    loadLab(id);
    try {
        board.value = await growthBoard(id);
    } finally {
        loading.value = false;
    }
});

// 探索档案：最近做过的几个挑战（同一个挑战只留最近一次）
const lab = ref<{ stats: LabStats; list: LabAttemptItem[] } | null>(null);
const loadLab = (id: number) =>
    listLabAttempts({ child_id: id, page: 1, page_size: 20 })
        .then((r) => (lab.value = { stats: r.stats, list: r.list }))
        .catch(() => (lab.value = null));
const recent = computed(() => {
    const seen = new Set<number>();
    const out: LabAttemptItem[] = [];
    // 做到一半的排前面
    for (const a of [...(lab.value?.list ?? [])].sort((x, y) => Number(y.status === 'doing') - Number(x.status === 'doing') || y.modified_on - x.modified_on)) {
        if (seen.has(a.challenge_id)) continue;
        seen.add(a.challenge_id);
        out.push(a);
    }
    return out.slice(0, 4);
});
const journalTitle = computed(() => {
    const doing = recent.value.filter((r) => r.status === 'doing').length;
    if (!recent.value.length) return '第一次探索，等你出发';
    if (doing) return store.isChild() ? `有 ${doing} 个挑战做到一半，接着来吧` : `孩子有 ${doing} 个挑战做到一半`;
    return store.isChild() ? '你走过的路都记在这里' : '孩子最近的探索';
});
/** 孩子自己能直接接着做；家长看记录 */
const canPlay = computed(() => store.isChild() && store.can('lab:hall:view'));
const tripCur = ref<LabChallenge | null>(null);
const tripShow = ref(false);
const openTrip = (r: LabAttemptItem) => {
    if (!canPlay.value) {
        if (store.can('growth:footprint:list')) router.push('/growth/footprint');
        return;
    }
    tripCur.value = r.challenge;
    tripShow.value = true;
};
const ago = (t: number) => {
    const d = Math.floor((Date.now() / 1000 - t) / 86400);
    return d <= 0 ? '今天' : d === 1 ? '昨天' : d < 30 ? `${d} 天前` : new Date(t * 1000).toLocaleDateString();
};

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
.journal {
    position: relative;
    overflow: hidden;
    border-radius: 18px;
    padding: 18px 20px 14px;
    margin-bottom: 16px;
    color: #e6edf7;
    background: radial-gradient(120% 140% at 100% 0%, #3b2a7a 0%, transparent 55%), radial-gradient(90% 120% at 0% 100%, #0e4a6b 0%, transparent 60%), #10142b;
    box-shadow: 0 10px 30px rgba(16, 20, 43, 0.18);
}
.journal::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image: radial-gradient(1px 1px at 12% 30%, #fff8, transparent), radial-gradient(1px 1px at 68% 18%, #fff6, transparent), radial-gradient(1.5px 1.5px at 86% 64%, #fff7, transparent), radial-gradient(1px 1px at 38% 80%, #fff5, transparent);
}
.journal-head {
    position: relative;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px 24px;
    flex-wrap: wrap;
}
.journal-head small {
    color: #a5b4fc;
    font-weight: 600;
    letter-spacing: 0.08em;
}
.journal-head h3 {
    margin: 2px 0 0;
    font-size: 19px;
    color: #fff;
}
.journal-nums {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    font-size: 12px;
    color: #94a3b8;
}
.journal-nums b {
    display: block;
    font-size: 20px;
    line-height: 1.2;
    color: #fbbf24;
    font-variant-numeric: tabular-nums;
}
.journal-list {
    position: relative;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 10px;
    margin-top: 14px;
}
.trip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    background: rgba(255, 255, 255, 0.05);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: transform 0.15s, background 0.15s, border-color 0.15s;
}
.trip:hover,
.trip:focus-visible {
    transform: translateY(-2px);
    background: rgba(255, 255, 255, 0.1);
    border-color: rgba(165, 180, 252, 0.5);
    outline: none;
}
.trip.doing {
    border-color: rgba(251, 191, 36, 0.55);
    box-shadow: inset 3px 0 0 #fbbf24;
}
.trip-emoji {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    font-size: 22px;
}
.trip-body {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
}
.trip-body b {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: #fff;
}
.trip-meta {
    font-size: 12px;
    color: #94a3b8;
}
.trip-meta i {
    font-style: normal;
    filter: brightness(1.6);
}
.trip-act {
    flex: none;
    font-size: 12px;
    font-weight: 600;
    color: #a5b4fc;
}
.trip.doing .trip-act {
    color: #fbbf24;
}
.journal-empty {
    position: relative;
    margin: 14px 0 4px;
    color: #cbd5e1;
    font-size: 13px;
}
.journal-foot {
    position: relative;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px 12px;
    flex-wrap: wrap;
    margin-top: 12px;
}
.journal-foot .muted {
    font-size: 12px;
    color: #94a3b8;
}
.journal-btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}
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
