<template>
    <div class="report">
        <div v-if="loading && !data" class="muted">加载中…</div>
        <template v-else-if="data">
            <!-- 学习点评：大模型按最近的记录写（没配模型按规则写） -->
            <section class="sec summary">
                <div class="s-head">
                    <h3>🧑‍🏫 学习点评</h3>
                    <span v-if="data.summary" class="muted">{{ formatTime(data.summary.created_on) }} · {{ data.summary.ai ? 'AI 根据最近的学习记录写的' : '按学习记录整理的' }}</span>
                    <n-button size="small" :loading="summarizing" @click="summarize">{{ data.summary ? '重新写一份' : '写一份学习点评' }}</n-button>
                </div>
                <p v-if="!data.summary" class="muted">根据孩子最近的学习记录（掌握度、写的方案、和导师的问答、课后动手做），写一份点评：做得好的地方、需要陪伴的地方、今晚可以聊的话题。</p>
                <div v-else class="s-body">
                    <div v-if="data.summary.content.highlights.length">
                        <b>✨ 做得好的</b>
                        <ul>
                            <li v-for="(x, i) in data.summary.content.highlights" :key="i">{{ x }}</li>
                        </ul>
                    </div>
                    <div v-if="data.summary.content.care.length">
                        <b>🤝 需要陪伴的</b>
                        <ul>
                            <li v-for="(x, i) in data.summary.content.care" :key="i">{{ x }}</li>
                        </ul>
                    </div>
                    <div v-if="data.summary.content.talk.length">
                        <b>💬 今晚可以聊</b>
                        <ul>
                            <li v-for="(x, i) in data.summary.content.talk" :key="i">{{ x }}</li>
                        </ul>
                    </div>
                    <p v-if="data.summary.content.next" class="next">👉 {{ data.summary.content.next }}</p>
                </div>
                <p v-if="data.review && data.review.learned" class="muted review">🔁 学过 {{ data.review.learned }} 颗星，{{ data.review.due ? `有 ${data.review.due} 颗该复习了（星辰学院页面的“复习”）` : '复习都跟上了' }}。</p>
            </section>

            <!-- 四门课：点亮了几颗、小星图 -->
            <div class="courses">
                <div v-for="c in data.courses" :key="c.key" class="course" :style="{ '--c': c.color }">
                    <div class="c-head">
                        <span class="c-icon">{{ c.icon }}</span>
                        <div>
                            <b>{{ c.name }}</b>
                            <small>点亮 {{ c.lit.length }} / {{ c.total }} · 学完 {{ c.learned.length }}</small>
                        </div>
                    </div>
                    <svg class="mini" viewBox="0 0 1000 600" role="img" :aria-label="`${c.name}知识星图：点亮 ${c.lit.length} 颗`">
                        <line v-for="e in edgesOf(c.key, c.lit)" :key="e.key" :x1="e.x1" :y1="e.y1" :x2="e.x2" :y2="e.y2" :class="e.state" />
                        <g v-for="n in GRAPHS[c.key as CourseKey]" :key="n.id" :transform="`translate(${n.x * 1000} ${n.y * 600})`" :class="['n', nodeState(n, c.lit)]">
                            <circle r="26" />
                            <text y="70">{{ n.name }}</text>
                        </g>
                    </svg>
                    <!-- 掌握度：小检查第一次就答对的比例，低的提醒家长陪孩子再看看 -->
                    <div v-if="masteryOf(c).length" class="mastery" :aria-label="`${c.name}掌握度`">
                        <span v-for="m in masteryOf(c)" :key="m.id" :class="{ weak: m.v < 60 }" :title="m.v < 60 ? '小检查第一次答错的比较多，可以陪孩子回顾一下' : '小检查第一次就答对的比例'">{{ m.name }} {{ m.v }}%</span>
                    </div>
                </div>
            </div>

            <!-- 点亮记录 -->
            <section class="sec">
                <h3>✦ 点亮记录</h3>
                <p v-if="!data.events.length" class="muted">还没有点亮过知识星。</p>
                <ol v-else class="events">
                    <li v-for="(e, i) in data.events" :key="i">
                        <span class="e-when">{{ formatTime(e.at) }}</span>
                        <div class="e-body">
                            <b>{{ courseOf(e.course)?.icon }} {{ courseOf(e.course)?.name }} · 「{{ e.name }}」</b>
                            <span class="muted">完成的挑战：{{ e.challenge }}</span>
                            <span v-if="e.team.length" class="team">👥 和 {{ e.team.join('、') }} 一起完成</span>
                            <blockquote v-if="e.thought">{{ e.thought }}</blockquote>
                        </div>
                    </li>
                </ol>
            </section>

            <!-- 课后动手做 -->
            <section v-if="data.tryits?.length" class="sec">
                <h3>🛠️ 课后动手做</h3>
                <div class="tryits">
                    <div v-for="(t, i) in data.tryits" :key="i" class="tryit">
                        <a v-if="t.photo" :href="t.photo" target="_blank" rel="noopener"><img :src="t.photo" :alt="`${t.name}的照片`" /></a>
                        <div>
                            <b>{{ courseOf(t.course)?.icon }} 「{{ t.name }}」</b>
                            <span class="muted">{{ formatTime(t.at) }}</span>
                            <p v-if="t.text">{{ t.text }}</p>
                        </div>
                    </div>
                </div>
            </section>

            <!-- 综合任务 -->
            <section v-if="data.projects?.length" class="sec">
                <h3>🏗️ 综合任务</h3>
                <ol class="events">
                    <li v-for="(p, i) in data.projects" :key="i">
                        <span class="e-when">{{ formatTime(p.done_on || p.at) }}</span>
                        <div class="e-body">
                            <b>{{ courseOf(p.course)?.icon }} {{ courseOf(p.course)?.name }} · {{ p.title }}</b>
                            <span class="muted">{{ p.status === 1 ? '✓ 完成了' : '进行中' }}</span>
                            <img v-if="p.photo" :src="p.photo" alt="做出来的样子" class="p-photo" />
                            <blockquote v-if="p.plan">{{ p.plan }}</blockquote>
                        </div>
                    </li>
                </ol>
            </section>

            <!-- 组队与聊天 -->
            <section class="sec">
                <h3>👥 组队与聊天</h3>
                <p class="muted tip">🛡️ 组队聊天是自由聊天，但电话、微信 / QQ 号、住址和不文明用语会自动打码；被打码的消息在这里标黄。</p>
                <p v-if="!data.rooms.length" class="muted">还没有组过队。</p>
                <n-collapse v-else>
                    <n-collapse-item v-for="r in data.rooms" :key="r.code + r.at" :name="r.code + r.at">
                        <template #header>
                            <span class="r-head">
                                队伍 <b>{{ r.code }}</b>
                                <span class="muted">{{ formatTime(r.at) }}</span>
                                <span v-if="r.mates.length">· 队友 {{ r.mates.join('、') }}</span>
                                <span class="muted">· {{ r.messages.length }} 条消息</span>
                                <n-tag v-if="flaggedCount(r) > 0" size="small" type="warning" round>{{ flaggedCount(r) }} 条被打码</n-tag>
                            </span>
                        </template>
                        <p v-if="!r.messages.length" class="muted">这次没有聊天。</p>
                        <div v-for="(m, i) in r.messages" :key="i" class="m" :class="{ flagged: m.flags.length }">
                            <span class="m-who">{{ m.avatar }} {{ m.name }}</span>
                            <span class="m-text">{{ m.text }}</span>
                            <span class="m-when muted">{{ formatTime(m.at) }}</span>
                            <n-tag v-if="m.flags.length" size="tiny" type="warning">已打码：{{ flagText(m.flags) }}</n-tag>
                        </div>
                    </n-collapse-item>
                </n-collapse>
            </section>
        </template>
    </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { makeStarSummary, starReport, type StarReport } from '@/api/lab';
import { GRAPHS, courseOf, nodeState, type CourseKey } from '@/utils/academy';
import { FLAG_TEXT, type ChatFlag } from '@/utils/chatSafe';
import { formatTime } from '@/utils/format';

/** 家长端：孩子在星辰学院点亮了哪些星、写了什么想法、和谁组过队、聊了什么 */
const props = defineProps<{ childId: number }>();
const data = ref<StarReport | null>(null);
const loading = ref(false);
const load = async () => {
    if (!props.childId) return;
    loading.value = true;
    try {
        data.value = await starReport(props.childId);
    } finally {
        loading.value = false;
    }
};
watch(() => props.childId, load, { immediate: true });
defineExpose({ load });

const summarizing = ref(false);
const summarize = async () => {
    summarizing.value = true;
    try {
        const s = await makeStarSummary(props.childId);
        if (data.value) data.value.summary = s;
    } finally {
        summarizing.value = false;
    }
};

/** 学过的星的掌握度，按星图顺序 */
const masteryOf = (c: StarReport['courses'][number]) =>
    (GRAPHS[c.key as CourseKey] ?? []).filter((n) => c.mastery?.[n.id] !== undefined).map((n) => ({ id: n.id, name: n.name, v: c.mastery![n.id] }));
const edgesOf = (key: string, lit: string[]) => {
    const nodes = GRAPHS[key as CourseKey];
    return nodes.flatMap((n) =>
        n.needs.map((id) => {
            const f = nodes.find((x) => x.id === id)!;
            return { key: `${id}-${n.id}`, x1: f.x * 1000, y1: f.y * 600, x2: n.x * 1000, y2: n.y * 600, state: lit.includes(id) && lit.includes(n.id) ? 'lit' : 'dim' };
        }),
    );
};
const flagText = (fs: string[]) => fs.map((f) => FLAG_TEXT[f as ChatFlag] ?? f).join('、');
const flaggedCount = (r: StarReport['rooms'][number]) => r.messages.filter((m) => m.flags.length).length;
</script>

<style scoped>
.report {
    display: grid;
    gap: 18px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
}
.courses {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 12px;
}
.course {
    padding: 14px;
    border-radius: 14px;
    border: 1px solid var(--sb-border);
    border-top: 3px solid var(--c);
    background: var(--sb-surface);
}
.c-head {
    display: flex;
    gap: 10px;
    align-items: center;
}
.c-icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    font-size: 20px;
    background: color-mix(in srgb, var(--c) 14%, transparent);
}
.c-head b {
    display: block;
    font-size: 14px;
}
.c-head small {
    font-size: 12px;
    color: var(--sb-text-3);
}
.mini {
    width: 100%;
    margin-top: 6px;
    overflow: visible;
}
.mini line {
    stroke-width: 4;
}
.mini line.dim {
    stroke: var(--sb-border-strong);
    stroke-dasharray: 8 10;
}
.mini line.lit {
    stroke: var(--c);
}
.n circle {
    fill: var(--sb-fill);
    stroke: var(--sb-border-strong);
    stroke-width: 4;
}
.n.open circle {
    fill: var(--sb-surface);
    stroke: var(--c);
    stroke-dasharray: 8 6;
}
.n.lit circle {
    fill: var(--c);
    stroke: var(--c);
}
.n text {
    text-anchor: middle;
    font-size: 40px;
    fill: var(--sb-text-2);
}
.sec h3 {
    margin: 0 0 10px;
    font-size: 15px;
}
.summary .s-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
}
.summary .s-head h3 {
    margin: 0;
}
.summary .s-head .n-button {
    margin-left: auto;
}
.s-body {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
}
.s-body ul {
    margin: 6px 0 0;
    padding-left: 18px;
    line-height: 1.7;
    font-size: 14px;
}
.s-body .next {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 14px;
}
.summary .review {
    margin: 10px 0 0;
    font-size: 13px;
}
.tryits {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 12px;
}
.tryit {
    display: flex;
    gap: 10px;
    padding: 10px;
    border-radius: 10px;
    background: var(--sb-fill-2);
}
.tryit img {
    width: 72px;
    height: 72px;
    object-fit: cover;
    border-radius: 8px;
}
.tryit p {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.6;
    white-space: pre-wrap;
}
.tryit .muted {
    margin-left: 6px;
    font-size: 12px;
}
.p-photo {
    max-width: 200px;
    border-radius: 8px;
}
.events {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 12px;
}
.events li {
    display: grid;
    grid-template-columns: 130px minmax(0, 1fr);
    gap: 12px;
}
.e-when {
    font-size: 12px;
    color: var(--sb-text-3);
    font-variant-numeric: tabular-nums;
}
.e-body {
    display: grid;
    gap: 4px;
}
.team {
    font-size: 13px;
    color: var(--sb-primary);
}
blockquote {
    margin: 2px 0 0;
    padding: 6px 12px;
    border-left: 3px solid var(--sb-primary);
    background: var(--sb-fill-2);
    border-radius: 0 8px 8px 0;
    font-size: 13px;
    line-height: 1.7;
    /* 方案 + 导师的追问 + 孩子的回答，一行一段 */
    white-space: pre-wrap;
}
.mastery {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}
.mastery span {
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 12px;
    background: var(--sb-fill-2);
    color: var(--sb-text-2, #475569);
}
.mastery span.weak {
    background: #fff4e6;
    color: #d9480f;
}
.tip {
    margin: 0 0 8px;
}
.r-head {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.m {
    display: grid;
    grid-template-columns: 90px minmax(0, 1fr) auto;
    gap: 4px 10px;
    align-items: baseline;
    padding: 6px 8px;
    border-radius: 8px;
}
.m.flagged {
    background: color-mix(in srgb, #f59e0b 12%, transparent);
}
.m-who {
    font-size: 13px;
}
.m-text {
    font-size: 14px;
    word-break: break-word;
}
.m-when {
    font-size: 11px;
}
.m .n-tag {
    grid-column: 2 / -1;
    justify-self: start;
}
@media (max-width: 640px) {
    .events li {
        grid-template-columns: 1fr;
        gap: 2px;
    }
    .m {
        grid-template-columns: 1fr auto;
    }
    .m-text {
        grid-column: 1 / -1;
    }
}
</style>
