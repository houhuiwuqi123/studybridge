<template>
    <div class="dialog">
        <div class="scene">🎬 {{ question.stem }}</div>

        <div ref="listRef" class="msgs">
            <template v-for="(m, i) in msgs" :key="i">
                <div class="msg" :class="m.from">
                    <span v-if="m.from === 'npc'" class="who">{{ question.emoji || '🧑' }}</span>
                    <div class="bubble" :class="{ ok: m.ok === true, miss: m.ok === false }">
                        {{ m.text }}
                        <button v-if="m.from === 'npc' && canSpeak" type="button" class="replay" title="再听一遍" @click="say(m.text)">🔊</button>
                    </div>
                    <span v-if="m.from === 'me'" class="who">🙋</span>
                </div>
            </template>
        </div>

        <template v-if="!finished && turn">
            <div v-if="tip" class="tip">{{ tip }}</div>
            <div v-if="showSample" class="sample">
                💡 可以这样说：<b>{{ turn.sample }}</b>
                <button v-if="canSpeak" type="button" class="replay" @click="say(turn.sample, 0.8)">🔊</button>
            </div>

            <VoiceWave v-if="listening" :levels="levels" />
            <div v-if="listening && interim" class="muted center">{{ interim }}</div>

            <div class="reply">
                <template v-if="typing || !canRecognize">
                    <n-input v-model:value="text" round placeholder="Type your answer in English…" :disabled="busy" @keydown.enter.prevent="sendText" />
                    <n-button type="primary" round :disabled="!text.trim() || busy" @click="sendText">发送</n-button>
                </template>
                <template v-else>
                    <button type="button" class="mic" :class="{ on: listening }" :disabled="busy" :aria-label="listening ? '说完了' : '用英语回答'" @click="toggleMic">
                        <n-icon :size="32"><mic-outline v-if="!listening" /><stop v-else /></n-icon>
                    </button>
                    <span class="muted">{{ listening ? '说完点一下' : '点麦克风，用英语回答' }}</span>
                </template>
            </div>
            <div class="tools">
                <n-button v-if="canRecognize" size="small" quaternary round @click="typing = !typing">{{ typing ? '🎙️ 改用语音' : '⌨️ 改成打字' }}</n-button>
                <n-button v-if="!showSample" size="small" quaternary round @click="showSample = true">💡 不知道怎么说</n-button>
                <n-button size="small" quaternary round @click="skipTurn">跳过这一句</n-button>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { MicOutline, Stop } from '@vicons/ionicons5';
import VoiceWave from '@/components/tutor/VoiceWave.vue';
import type { Question } from '@/api/practice';
import { canRecognize, canSpeak, createRecognizer, listenLevels, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { dialogHit, parseTurns } from '@/utils/practice';

const props = defineProps<{ question: Question }>();
/** 对话结束：平均得分（每轮第一次就说对 100，看了提示或第二次说对 70，跳过 0）、孩子说过的话 */
const emit = defineEmits<{ done: [score: number, transcript: string] }>();

const message = useMessage();
const turns = computed(() => parseTurns(props.question));
const idx = ref(0);
const turn = computed(() => turns.value[idx.value]);
const msgs = ref<{ from: 'npc' | 'me'; text: string; ok?: boolean }[]>([]);
const scores: number[] = [];
const said: string[] = [];
let tries = 0;
const tip = ref('');
const showSample = ref(false);
const finished = ref(false);
const busy = ref(false);
const typing = ref(false);
const text = ref('');
const listRef = ref<HTMLElement | null>(null);

const PRAISE = ['Great! 👍', 'Well done! 🌟', 'Good job! 🎉', 'Nice! 😊'];

const scroll = () => nextTick(() => listRef.value?.scrollTo({ top: listRef.value.scrollHeight, behavior: 'smooth' }));
const say = (t: string, rate = 0.9) => speak(t, { lang: 'en-US', rate });

const npcSay = (line: string) => {
    msgs.value.push({ from: 'npc', text: line });
    scroll();
    say(line);
};

const nextTurn = () => {
    tries = 0;
    tip.value = '';
    showSample.value = false;
    text.value = '';
    idx.value++;
    if (idx.value >= turns.value.length) {
        finished.value = true;
        const score = turns.value.length ? Math.round(scores.reduce((s, x) => s + x, 0) / turns.value.length) : 0;
        setTimeout(() => emit('done', score, said.join(' / ')), 500);
        return;
    }
    setTimeout(() => npcSay(turn.value.line), 600);
};

const answer = (reply: string) => {
    reply = reply.trim();
    if (!reply || !turn.value) return;
    said.push(reply);
    tries++;
    const ok = dialogHit(reply, turn.value.keywords);
    msgs.value.push({ from: 'me', text: reply, ok });
    scroll();
    if (ok) {
        scores.push(tries === 1 && !showSample.value ? 100 : 70);
        tip.value = PRAISE[Math.floor(Math.random() * PRAISE.length)];
        busy.value = true;
        setTimeout(() => {
            busy.value = false;
            nextTurn();
        }, 700);
    } else {
        tip.value = tries >= 2 ? '没关系，看看提示，跟着说一遍吧' : '好像没说到点子上，再试一次～';
        if (tries >= 2) showSample.value = true;
    }
};

const skipTurn = () => {
    scores.push(0);
    msgs.value.push({ from: 'me', text: '（跳过）', ok: false });
    nextTurn();
};

const sendText = () => {
    answer(text.value);
    text.value = '';
};

// ---------------------------------------------------------------- 语音回答
const listening = ref(false);
const interim = ref('');
const levels = ref<number[] | null>(null);
let rec: Recognizer | null = null;
let closeLevels: (() => void) | null = null;
const stopLevels = () => {
    closeLevels?.();
    closeLevels = null;
    levels.value = null;
};
const toggleMic = async () => {
    if (listening.value) {
        rec?.stop();
        return;
    }
    stopSpeak();
    interim.value = '';
    let finalText = '';
    rec = createRecognizer(
        {
            onText: (t, final) => {
                interim.value = t;
                if (final) finalText = t;
            },
            onEnd: () => {
                listening.value = false;
                stopLevels();
                answer(finalText || interim.value);
                interim.value = '';
            },
            onError: (msg) => message.warning(msg),
        },
        'en-US',
    );
    if (!rec) return;
    listening.value = true;
    rec.start();
    closeLevels = await listenLevels(24, (l) => (levels.value = l));
    if (!listening.value) stopLevels();
};

onMounted(() => {
    if (turns.value.length) setTimeout(() => npcSay(turn.value.line), 400);
    else emit('done', 0, '');
});
onBeforeUnmount(() => {
    rec?.abort();
    stopLevels();
    stopSpeak();
});
</script>

<style scoped>
.dialog {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.scene {
    background: #f3f0ff;
    color: #5f3dc4;
    border-radius: 12px;
    padding: 8px 14px;
    font-size: 15px;
}
.msgs {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 300px;
    overflow-y: auto;
    padding: 4px;
}
.msg {
    display: flex;
    align-items: flex-end;
    gap: 8px;
}
.msg.me {
    justify-content: flex-end;
}
.who {
    font-size: 30px;
    line-height: 1;
}
.bubble {
    max-width: 75%;
    padding: 10px 14px;
    border-radius: 16px;
    font-size: 19px;
    line-height: 1.5;
    background: var(--sb-surface);
    border: 2px solid var(--sb-border);
}
.msg.npc .bubble {
    border-bottom-left-radius: 4px;
}
.msg.me .bubble {
    border-bottom-right-radius: 4px;
    background: #e7f5ff;
    border-color: #a5d8ff;
}
.bubble.ok {
    background: #ebfbee;
    border-color: #8ce99a;
}
.bubble.miss {
    background: #fff5f5;
    border-color: #ffc9c9;
}
.replay {
    border: none;
    background: none;
    cursor: pointer;
    font-size: 15px;
}
.tip {
    text-align: center;
    font-weight: 600;
    color: var(--sb-primary-strong);
}
.sample {
    text-align: center;
    background: #fff9db;
    border-radius: 12px;
    padding: 8px 12px;
    font-size: 17px;
}
.reply {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
}
.reply :deep(.n-input) {
    max-width: 380px;
}
.mic {
    width: 68px;
    height: 68px;
    border-radius: 50%;
    border: none;
    color: #fff;
    background: radial-gradient(circle at 35% 30%, #b197fc, #7048e8);
    box-shadow: 0 6px 18px rgba(112, 72, 232, 0.35);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
.mic.on {
    background: radial-gradient(circle at 35% 30%, #ff8787, #e03131);
}
.mic:disabled {
    opacity: 0.5;
}
.tools {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px;
}
.center {
    text-align: center;
}
</style>
