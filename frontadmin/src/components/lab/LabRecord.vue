<template>
    <div class="record">
        <!-- 困境模拟 -->
        <template v-if="attempt.kind === 'sim' && attempt.sim && challenge.sim">
            <div class="chips">
                <span class="chip" :class="attempt.sim.outcome">{{ attempt.sim.outcome === 'made' ? '🎉' : attempt.sim.outcome === 'collapsed' ? '💥' : '⏳' }} {{ simSummary(challenge.sim, attempt.sim) }}</span>
            </div>
            <ol class="rounds">
                <li v-for="(r, i) in attempt.sim.rounds" :key="i">
                    <b>{{ challenge.sim.rounds[i]?.title.split(' · ')[0] }}</b>
                    <span>{{ r.picks.map(actionLabel).join(' + ') }}</span>
                    <span v-if="r.dilemma" class="dil">🤝 {{ r.dilemma.choice }}<template v-if="r.dilemma.reason">：“{{ r.dilemma.reason }}”</template></span>
                    <span class="nums">{{ challenge.sim.meters.map((m) => `${m.emoji}${r.meters[m.key]}`).join(' ') }}</span>
                </li>
            </ol>
            <p v-if="attempt.sim.lesson" class="child">📝 {{ attempt.sim.outcome === 'made' ? '回头看' : '如果重来' }}：{{ attempt.sim.lesson }}</p>
        </template>

        <!-- 造物挑战 -->
        <template v-else-if="attempt.kind === 'make' && attempt.make">
            <div class="chips">
                <span v-if="attempt.make.result" class="chip" :class="attempt.make.result">{{ MAKE_RESULTS[attempt.make.result].emoji }} {{ MAKE_RESULTS[attempt.make.result].label }}</span>
                <span v-else class="chip">⏳ 还在做</span>
                <span v-if="attempt.make.tools.length" class="chip">🃏 翻了 {{ attempt.make.tools.length }} 张工具卡</span>
            </div>
            <div class="make-body">
                <img v-if="attempt.make.photo" :src="attempt.make.photo" alt="这一次做出来的样子" />
                <dl>
                    <template v-if="attempt.make.plan"><dt>打算</dt><dd>{{ attempt.make.plan }}</dd></template>
                    <template v-if="attempt.make.what"><dt>结果</dt><dd>{{ attempt.make.what }}</dd></template>
                    <template v-if="attempt.make.broke"><dt>{{ attempt.make.result === 'ok' ? '还不够好' : '哪里坏的' }}</dt><dd>{{ attempt.make.broke }}</dd></template>
                    <template v-if="attempt.make.next"><dt>下次改</dt><dd>{{ attempt.make.next }}</dd></template>
                </dl>
            </div>
        </template>

        <!-- 大问题 -->
        <template v-else-if="attempt.kind === 'ask' && attempt.ask">
            <div class="chips">
                <span class="chip">一开始：{{ attempt.ask.side || '—' }}</span>
                <template v-if="attempt.ask.final">
                    <span aria-hidden="true">→</span>
                    <span class="chip">最后：{{ attempt.ask.final_side }}</span>
                    <span class="chip made">{{ attempt.ask.final === 'change' ? '🔄 改变了想法' : attempt.ask.final === 'stay' ? '💪 坚持了想法' : '🤔 还在想' }}</span>
                </template>
                <span v-else class="chip">⏳ 聊到一半</span>
            </div>
            <div v-for="(t, i) in attempt.ask.turns" :key="i" class="turn" :class="t.role">
                <span aria-hidden="true">{{ t.role === 'ai' ? '🦉' : '🙋' }}</span>
                <span>{{ t.text }}</span>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import type { LabAttempt, LabChallenge } from '@/api/lab';
import { MAKE_RESULTS, simSummary } from '@/utils/lab';

/** 一次尝试的记录（只读）：孩子回看、爸妈查看都用它。没有分数，只有决定、作品和原话 */
const props = defineProps<{ challenge: LabChallenge; attempt: LabAttempt }>();
const actionLabel = (key: string) => {
    const a = props.challenge.sim?.actions.find((x) => x.key === key);
    return a ? `${a.emoji}${a.label}` : key;
};
</script>

<style scoped>
.record {
    display: grid;
    gap: 8px;
}
.chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.chip {
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--sb-fill);
    font-size: 13px;
}
.chip.made,
.chip.ok {
    background: var(--sb-accent-soft);
    color: var(--sb-accent);
}
.chip.collapsed,
.chip.fail,
.chip.half {
    background: #fff4e6;
    color: #d9480f;
}
.rounds {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 4px;
}
.rounds li {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    align-items: baseline;
    font-size: 13px;
    line-height: 1.7;
    border-bottom: 1px dashed var(--sb-border-strong);
    padding-bottom: 4px;
}
.dil {
    color: var(--sb-text-2);
}
.nums {
    margin-left: auto;
    color: var(--sb-text-3);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.child {
    margin: 0;
    background: var(--sb-primary-soft);
    border-radius: 10px;
    padding: 6px 10px;
    line-height: 1.7;
}
.make-body {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
}
.make-body img {
    width: 160px;
    height: 120px;
    object-fit: cover;
    border-radius: 10px;
}
dl {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    flex: 1;
    min-width: 220px;
    line-height: 1.7;
}
dt {
    color: var(--sb-text-3);
    font-size: 13px;
    white-space: nowrap;
}
dd {
    margin: 0;
}
.turn {
    display: flex;
    gap: 6px;
    line-height: 1.7;
    font-size: 14px;
}
.turn.ai {
    color: var(--sb-text-2);
}
</style>
