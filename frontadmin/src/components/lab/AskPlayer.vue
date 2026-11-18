<template>
    <div class="ask">
        <div class="question">{{ def.question }}</div>

        <!-- 先站一边 -->
        <template v-if="!log.turns.length">
            <h4>你现在怎么想？</h4>
            <div class="sides">
                <button v-for="s in sideOptions" :key="s" type="button" class="side" :class="{ on: side === s }" :aria-pressed="side === s" @click="side = s">{{ s }}</button>
            </div>
            <template v-if="side">
                <label>{{ side === UNSURE ? '是什么让你拿不定主意？' : '为什么？' }}</label>
                <SayInput v-model="text" placeholder="想到什么说什么，没有对错" />
                <div class="btns">
                    <span class="muted">接下来{{ tutor.config.name }}会故意站到你对面。这不是说你错了，是想听你怎么回应。</span>
                    <n-button type="primary" :loading="busy" :disabled="text.trim().length < 2" @click="send">说完了</n-button>
                </div>
            </template>
        </template>

        <!-- 来回几轮 -->
        <template v-else>
            <div class="chips">
                <span class="chip">一开始：{{ log.side }}</span>
                <template v-if="log.final">
                    <span aria-hidden="true">→</span>
                    <span class="chip">最后：{{ log.final_side }}</span>
                    <span class="chip good">{{ FINALS[log.final] }}</span>
                </template>
            </div>
            <div class="turns">
                <div v-for="(t, i) in log.turns" :key="i" class="turn" :class="t.role">
                    <TutorAvatar v-if="t.role === 'ai'" :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="32" />
                    <p>{{ t.text }}</p>
                </div>
                <div v-if="busy" class="turn ai">
                    <TutorAvatar :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="32" state="thinking" />
                    <p class="muted">在想怎么反驳你……</p>
                </div>
            </div>

            <template v-if="!log.final">
                <!-- 还在来回 -->
                <template v-if="waitingChild && aiCount < ROUNDS">
                    <SayInput v-model="text" placeholder="你怎么回应？可以反驳，也可以说“这一点我没想过”" />
                    <div class="btns">
                        <n-button type="primary" :loading="busy" :disabled="text.trim().length < 2" @click="send">回应</n-button>
                    </div>
                </template>
                <!-- 最后一轮：回应新情况，再选一次 -->
                <template v-else-if="waitingChild">
                    <SayInput v-model="text" placeholder="这个新情况会改变你的想法吗？" />
                    <h4>聊到这里，你现在怎么想？</h4>
                    <div class="sides">
                        <button v-for="s in sideOptions" :key="s" type="button" class="side" :class="{ on: finalSide === s }" :aria-pressed="finalSide === s" @click="finalSide = s">{{ s }}</button>
                    </div>
                    <div class="btns">
                        <n-button type="primary" :loading="busy" :disabled="text.trim().length < 2 || !finalSide" @click="finish">就聊到这儿</n-button>
                    </div>
                </template>
            </template>

            <div v-else class="after">
                <p>{{ closing }}</p>
                <div class="btns">
                    <n-button @click="emit('close')">收工</n-button>
                    <n-button type="primary" @click="emit('again')">🔁 换一边再聊一次（第 {{ attempt.no + 1 }} 次）</n-button>
                </div>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import SayInput from './SayInput.vue';
import { labAskReply, saveLabAttempt, type AskLog, type LabAttempt, type LabChallenge } from '@/api/lab';
import { useTutorStore } from '@/store/tutor';

/**
 * 大问题：孩子先站一边说理由，助手故意站到对面追问两轮，再抛一个新情况，最后孩子重新选一次
 * 不下结论：坚持、改变、还没想好，三种都算数
 */
const props = defineProps<{ challenge: LabChallenge; attempt: LabAttempt }>();
const emit = defineEmits<{ update: [LabAttempt]; again: []; close: [] }>();
const tutor = useTutorStore();
const def = computed(() => props.challenge.ask!);

const UNSURE = '还没想好';
/** 助手一共说几次：两个反问 + 一个新情况 */
const ROUNDS = 3;
const FINALS: Record<string, string> = { stay: '💪 坚持了自己的想法', change: '🔄 改变了想法', unsure: '🤔 还在想' };
const sideOptions = computed(() => [...def.value.sides, UNSURE]);

const log = ref<AskLog>({ side: '', turns: [], final: '', final_side: '', ...JSON.parse(JSON.stringify(props.attempt.ask ?? {})) });
const side = ref('');
const finalSide = ref('');
const text = ref('');
const busy = ref(false);
const aiCount = computed(() => log.value.turns.filter((t) => t.role === 'ai').length);
const waitingChild = computed(() => log.value.turns[log.value.turns.length - 1]?.role === 'ai');

const save = async (status: 'doing' | 'done') => emit('update', await saveLabAttempt({ id: props.attempt.id, status, ask: log.value }));
const send = async () => {
    const said = text.value.trim();
    if (said.length < 2 || busy.value) return;
    if (!log.value.turns.length) log.value.side = side.value;
    log.value.turns.push({ role: 'child', text: log.value.turns.length ? said : `${log.value.side}。${said}` });
    text.value = '';
    busy.value = true;
    try {
        const r = await labAskReply({ child_id: props.attempt.child_id, challenge_id: props.challenge.id, side: log.value.side, step: aiCount.value, text: said });
        log.value.turns.push({ role: 'ai', text: r.reply });
        await save('doing');
    } finally {
        busy.value = false;
    }
};
const finish = async () => {
    busy.value = true;
    try {
        log.value.turns.push({ role: 'child', text: text.value.trim() });
        text.value = '';
        log.value.final_side = finalSide.value;
        log.value.final = finalSide.value === UNSURE ? 'unsure' : finalSide.value === log.value.side ? 'stay' : 'change';
        await save('done');
    } finally {
        busy.value = false;
    }
};
const closing = computed(() => {
    if (log.value.final === 'change') return `你一开始说「${log.value.side}」，现在说「${log.value.final_side}」。听到新的理由愿意改主意，是很了不起的本领。这个问题大人们也还在吵，没有标准答案。`;
    if (log.value.final === 'unsure') return '你说还没想好。能说出“我还不确定”，比急着选一边更难。这个问题大人们也还在吵，可以带着它慢慢想。';
    return `被反问了几轮，你还是说「${log.value.final_side}」，而且每一次都给出了回应。坚持和改变都可以，只要是你自己想明白的。`;
});
</script>

<style scoped>
.ask {
    display: grid;
    gap: 12px;
}
.question {
    font-size: 18px;
    font-weight: 600;
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 12px 16px;
    line-height: 1.6;
}
h4 {
    margin: 4px 0 0;
    font-size: 15px;
}
label {
    font-size: 14px;
    font-weight: 500;
}
.sides {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.side {
    border: 2px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text);
    border-radius: 12px;
    padding: 8px 18px;
    cursor: pointer;
    font-size: 15px;
}
.side.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
    font-weight: 600;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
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
    max-width: 420px;
    line-height: 1.6;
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
.chip.good {
    background: var(--sb-accent-soft);
    color: var(--sb-accent);
}
.turns {
    display: grid;
    gap: 10px;
}
.turn {
    display: flex;
    gap: 8px;
    align-items: flex-start;
}
.turn p {
    margin: 0;
    padding: 8px 12px;
    border-radius: 4px 14px 14px 14px;
    background: var(--sb-fill-2);
    line-height: 1.7;
    max-width: 85%;
}
.turn.child {
    justify-content: flex-end;
}
.turn.child p {
    border-radius: 14px 4px 14px 14px;
    background: var(--sb-primary-soft);
}
.after {
    display: grid;
    gap: 10px;
    background: var(--sb-accent-soft);
    border-radius: 14px;
    padding: 14px 16px;
}
.after p {
    margin: 0;
    line-height: 1.8;
}
</style>
