<template>
    <div class="sim">
        <!-- 现在的状况 -->
        <div class="meters" aria-label="现在的状况">
            <div v-for="m in def.meters" :key="m.key" class="meter" :class="{ low: meters[m.key] <= 2, zero: meters[m.key] <= 0 }">
                <span class="m-name">{{ m.emoji }} {{ m.label }}</span>
                <span class="m-bar" role="img" :aria-label="`${m.label} ${meters[m.key]}，满格 ${SIM_MAX}`">
                    <i v-for="n in SIM_MAX" :key="n" :class="{ on: n <= meters[m.key] }" />
                </span>
                <b>{{ meters[m.key] }}</b>
                <span v-if="delta[m.key]" class="m-delta" :class="{ up: delta[m.key] > 0 }">{{ delta[m.key] > 0 ? '+' : '−' }}{{ Math.abs(delta[m.key]) }}</span>
            </div>
        </div>

        <!-- ================================================================ 结局 -->
        <div v-if="log.outcome" class="ending" :class="log.outcome">
            <span class="end-emoji" aria-hidden="true">{{ log.outcome === 'made' ? '🎉' : '💥' }}</span>
            <h3>{{ log.outcome === 'made' ? `你们做到了：${def.goal}` : `${roundTitle(log.rounds.length - 1)}，「${meterLabel(log.broke)}」用光了` }}</h3>
            <p v-if="log.outcome === 'made'">最紧张的是「{{ meterLabel(tightest.key) }}」，最低的时候只剩 {{ tightest.min }}。这是你的第 {{ attempt.no }} 次尝试。</p>
            <p v-else>这一局撑不下去了。这不是做错了题——你现在知道了一件之前不知道的事：「{{ meterLabel(log.broke) }}」会先撑不住。这是第 {{ attempt.no }} 次尝试，很少有人第一次就能撑到最后。</p>
            <template v-if="attempt.status !== 'done'">
                <label class="q">{{ log.outcome === 'made' ? '回头看，哪个决定最关键？换一种做法会怎样？' : '如果重来一次，你会改什么？' }}</label>
                <SayInput v-model="lesson" placeholder="说说你的想法，下次开始前会给你看" />
                <div class="btns">
                    <n-button type="primary" :loading="saving" :disabled="lesson.trim().length < 2" @click="finish">记下来</n-button>
                </div>
            </template>
            <template v-else>
                <p class="lesson">📝 {{ log.lesson }}</p>
                <div class="btns">
                    <n-button @click="emit('close')">收工</n-button>
                    <n-button type="primary" @click="emit('again')">🔁 再来一次（第 {{ attempt.no + 1 }} 次）</n-button>
                </div>
            </template>
        </div>

        <!-- ================================================================ 这一回合的结果 -->
        <div v-else-if="phase === 'result'" class="result">
            <h3>{{ roundTitle(log.rounds.length - 1) }} 过去了</h3>
            <p v-if="lastReply" class="reply">💬 {{ lastReply }}</p>
            <p class="muted">每个回合大家都要吃饭喝水：{{ effectText(def, def.upkeep) }}</p>
            <div class="btns">
                <n-button type="primary" @click="nextRound">下一回合 →</n-button>
            </div>
        </div>

        <!-- ================================================================ 做决定 -->
        <template v-else>
            <div class="round-head">
                <h3>{{ round.title }}</h3>
                <span class="muted">{{ log.rounds.length + 1 }} / {{ def.rounds.length }} · 目标：{{ def.goal }}</span>
            </div>
            <div v-if="round.event" class="event">
                ⚠️ {{ round.event.text }}
                <b>{{ effectText(def, round.event.effects) }}</b>
            </div>

            <h4>这一回合做哪 {{ def.picks }} 件事？<small>已选 {{ picks.length }} / {{ def.picks }}</small></h4>
            <div class="actions">
                <button v-for="a in def.actions" :key="a.key" type="button" class="action" :class="{ on: picks.includes(a.key) }" :aria-pressed="picks.includes(a.key)" @click="togglePick(a.key)">
                    <span class="a-emoji" aria-hidden="true">{{ a.emoji }}</span>
                    <span class="a-body">
                        <b>{{ a.label }}</b>
                        <small>{{ a.desc }}</small>
                        <em>{{ effectText(def, a.effects) }}</em>
                    </span>
                </button>
            </div>

            <div v-if="round.dilemma" class="dilemma">
                <div class="who">
                    <TutorAvatar :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="36" />
                    <b>{{ round.dilemma.who }}来找你</b>
                    <span class="muted">（{{ tutor.config.name }}扮演）</span>
                </div>
                <p class="say">“{{ round.dilemma.say }}”</p>
                <div class="choices">
                    <button v-for="c in round.dilemma.choices" :key="c.label" type="button" class="choice" :class="{ on: choice === c.label }" :aria-pressed="choice === c.label" @click="choice = c.label">{{ c.label }}</button>
                </div>
                <template v-if="choice">
                    <label class="q">你会怎么跟{{ round.dilemma.who }}说？<small>（可以不写）</small></label>
                    <SayInput v-model="reason" placeholder="把你的理由说给他听" :rows="1" />
                </template>
            </div>

            <div class="btns">
                <span class="muted">每回合自然消耗：{{ effectText(def, def.upkeep) }}</span>
                <n-button type="primary" :loading="saving" :disabled="!ready" @click="commit">就这么定了</n-button>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import SayInput from './SayInput.vue';
import { saveLabAttempt, type LabAttempt, type LabChallenge, type SimLog } from '@/api/lab';
import { SIM_MAX, effectText, simApply, simBroke, simStart } from '@/utils/lab';
import { useTutorStore } from '@/store/tutor';

/**
 * 困境模拟：一回合一回合做决定，数值按规则变化；任何一项到 0 这一局就结束。
 * 没有对错，只有后果；结局不好可以重来，上一次写下的“会改什么”下次开始前能看到
 */
const props = defineProps<{ challenge: LabChallenge; attempt: LabAttempt }>();
const emit = defineEmits<{ update: [LabAttempt]; again: []; close: [] }>();
const tutor = useTutorStore();
const def = computed(() => props.challenge.sim!);

const log = ref<SimLog>(JSON.parse(JSON.stringify(props.attempt.sim ?? { rounds: [], outcome: '', broke: '', lesson: '' })));
const meters = ref<Record<string, number>>(log.value.rounds.length ? { ...log.value.rounds[log.value.rounds.length - 1].meters } : simStart(def.value));
/** 上一回合每一项变了多少（结果页上显示） */
const delta = ref<Record<string, number>>({});
const phase = ref<'plan' | 'result'>('plan');
const round = computed(() => def.value.rounds[Math.min(log.value.rounds.length, def.value.rounds.length - 1)]);
const roundTitle = (i: number) => def.value.rounds[i]?.title.split(' · ')[0] ?? '';
const meterLabel = (k: string) => def.value.meters.find((m) => m.key === k)?.label ?? k;

const picks = ref<string[]>([]);
const choice = ref('');
const reason = ref('');
const lastReply = ref('');
const togglePick = (key: string) => {
    if (picks.value.includes(key)) picks.value = picks.value.filter((k) => k !== key);
    else if (picks.value.length < def.value.picks) picks.value = [...picks.value, key];
    // 选满了再点别的：换掉最早选的那个
    else picks.value = [...picks.value.slice(1), key];
};
const ready = computed(() => picks.value.length === def.value.picks && (!round.value.dilemma || !!choice.value));

const saving = ref(false);
const save = async (status: 'doing' | 'done') => {
    saving.value = true;
    try {
        emit('update', await saveLabAttempt({ id: props.attempt.id, status, sim: log.value }));
    } finally {
        saving.value = false;
    }
};
const commit = async () => {
    if (!ready.value) return;
    const r = round.value;
    const d = r.dilemma?.choices.find((c) => c.label === choice.value);
    const before = meters.value;
    const after = simApply(before, r.event?.effects, ...picks.value.map((k) => def.value.actions.find((a) => a.key === k)!.effects), d?.effects, def.value.upkeep);
    delta.value = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));
    meters.value = after;
    log.value.rounds.push({ picks: [...picks.value], ...(d ? { dilemma: { choice: d.label, reason: reason.value.trim() } } : {}), meters: after });
    lastReply.value = d?.reply ?? '';
    const broke = simBroke(def.value, after);
    if (broke) Object.assign(log.value, { outcome: 'collapsed', broke });
    else if (log.value.rounds.length >= def.value.rounds.length) log.value.outcome = 'made';
    else phase.value = 'result';
    await save('doing');
};
const nextRound = () => {
    picks.value = [];
    choice.value = '';
    reason.value = '';
    delta.value = {};
    phase.value = 'plan';
};

// 结局
const lesson = ref('');
const tightest = computed(() => {
    let key = def.value.meters[0].key;
    let min = SIM_MAX;
    for (const r of log.value.rounds) for (const m of def.value.meters) if (r.meters[m.key] < min) [key, min] = [m.key, r.meters[m.key]];
    return { key, min };
});
const finish = async () => {
    log.value.lesson = lesson.value.trim();
    await save('done');
};
</script>

<style scoped>
.sim {
    display: grid;
    gap: 14px;
}
.meters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px 16px;
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 10px 14px;
}
.meter {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
}
.m-name {
    width: 70px;
    flex: none;
}
.m-bar {
    display: flex;
    gap: 2px;
    flex: 1;
}
.m-bar i {
    flex: 1;
    height: 10px;
    border-radius: 3px;
    background: var(--sb-border-strong);
}
.m-bar i.on {
    background: #51cf66;
}
.meter.low .m-bar i.on {
    background: #fa5252;
}
.meter b {
    width: 20px;
    text-align: right;
    font-variant-numeric: tabular-nums;
}
.meter.zero b {
    color: #e03131;
}
.m-delta {
    width: 28px;
    font-size: 12px;
    color: #e03131;
    font-variant-numeric: tabular-nums;
}
.m-delta.up {
    color: #2f9e44;
}
.round-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
}
h3 {
    margin: 0;
    font-size: 17px;
}
h4 {
    margin: 0;
    font-size: 15px;
}
h4 small,
.q small {
    font-weight: 400;
    color: var(--sb-text-3);
    margin-left: 6px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
}
.event {
    background: #fff4e6;
    color: #8a4b00;
    border-radius: 12px;
    padding: 10px 14px;
    line-height: 1.7;
}
.event b {
    margin-left: 6px;
    white-space: nowrap;
}
.actions {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 8px;
}
.action,
.choice {
    border: 2px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text);
    border-radius: 12px;
    cursor: pointer;
    text-align: left;
}
.action {
    display: flex;
    gap: 10px;
    padding: 10px 12px;
}
.action.on,
.choice.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.a-emoji {
    font-size: 26px;
    line-height: 1.2;
}
.a-body {
    display: grid;
    gap: 2px;
    min-width: 0;
}
.a-body small {
    color: var(--sb-text-3);
    font-size: 12px;
}
.a-body em {
    font-style: normal;
    font-size: 12px;
    color: var(--sb-text-2);
}
.dilemma {
    border: 2px dashed var(--sb-primary-border);
    border-radius: 14px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.who {
    display: flex;
    align-items: center;
    gap: 8px;
}
.say {
    margin: 0;
    line-height: 1.8;
    font-size: 15px;
}
.choices {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.choice {
    padding: 8px 14px;
    font-size: 14px;
}
.choice.on {
    font-weight: 600;
}
.q {
    font-size: 14px;
    font-weight: 500;
}
.btns {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
}
.btns .muted {
    margin-right: auto;
}
.result,
.ending {
    display: grid;
    gap: 10px;
    border-radius: 14px;
    padding: 16px;
    background: var(--sb-fill-2);
}
.result p,
.ending p {
    margin: 0;
    line-height: 1.8;
}
.reply {
    background: var(--sb-surface);
    border-radius: 10px;
    padding: 8px 12px;
}
.ending.made {
    background: var(--sb-accent-soft);
}
.ending.collapsed {
    background: #fff4e6;
}
.end-emoji {
    font-size: 40px;
    line-height: 1;
}
.lesson {
    background: var(--sb-surface);
    border-radius: 10px;
    padding: 8px 12px;
}
</style>
