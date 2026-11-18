<template>
    <div class="report">
        <div v-if="loading && !data" class="muted">加载中…</div>
        <template v-else-if="data">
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
import { starReport, type StarReport } from '@/api/lab';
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
