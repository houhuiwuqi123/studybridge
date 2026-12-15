<template>
    <div class="tutor-chat">
        <header class="head">
            <TutorAvatar :avatar="cfg.avatar" :url="cfg.avatar_url" :size="44" :state="avatarState" />
            <div class="head-text">
                <b>{{ cfg.name }}</b>
                <span>{{ statusText }}</span>
            </div>
            <button v-if="canSpeak && cfg.tts_enabled" class="hbtn" type="button" :title="tutor.muted ? '打开声音' : '静音'" @click="toggleMute">{{ tutor.muted ? '🔇' : '🔊' }}</button>
            <button v-if="closable" class="hbtn" type="button" title="收起" @click="emit('close')">✕</button>
        </header>

        <div ref="listRef" class="list" aria-live="polite">
            <div v-if="!childId" class="hint">登录以后，{{ cfg.name }}就能陪你聊天啦</div>
            <template v-for="(m, i) in messages" :key="i">
                <div v-if="m.role === 'assistant'" class="row bot">
                    <TutorAvatar :avatar="cfg.avatar" :url="cfg.avatar_url" :size="30" />
                    <div class="bubble bot-bubble">
                        <div>{{ m.text }}</div>
                        <button v-if="canSpeak" class="replay" type="button" title="再听一遍" @click="say(m.text, true)">🔊</button>
                        <button v-if="m.follow_up" class="clue" type="button" :disabled="busy" @click="send(m.follow_up)">💡 {{ m.follow_up }}</button>
                        <span v-if="m.points" class="points">+{{ m.points }} ⭐</span>
                    </div>
                </div>
                <div v-else class="row me">
                    <div class="bubble me-bubble">{{ m.text }}</div>
                </div>
            </template>
            <div v-if="busy" class="row bot">
                <TutorAvatar :avatar="cfg.avatar" :url="cfg.avatar_url" :size="30" />
                <div class="bubble bot-bubble typing"><i /><i /><i /></div>
            </div>
            <div v-if="messages.length <= 1 && childId" class="quick">
                <button v-for="q in QUICK" :key="q" type="button" :disabled="busy" @click="send(q)">{{ q }}</button>
            </div>
        </div>

        <footer class="foot">
            <template v-if="mode === 'voice'">
                <div class="interim">
                    <VoiceWave v-if="listening" :levels="levels" />
                    <span v-else-if="interim" class="interim-text">{{ interim }}</span>
                    <span v-else class="hint-text">{{ canRecognize ? '点一下大按钮，说出你的问题' : '当前浏览器不支持语音识别，请点左边的键盘打字' }}</span>
                    <span v-if="listening && interim" class="interim-text live">{{ interim }}</span>
                </div>
                <div class="voice-row">
                    <button class="side-btn" type="button" title="打字" @click="mode = 'text'">⌨️</button>
                    <button
                        class="mic"
                        :class="{ on: listening }"
                        type="button"
                        :disabled="!childId || busy || !canRecognize"
                        :aria-label="listening ? '停止说话' : '开始说话'"
                        @click="toggleListen"
                    >
                        <span class="mic-ic">{{ listening ? '⏹' : '🎤' }}</span>
                    </button>
                    <button class="side-btn" type="button" title="清空对话" @click="reset">🧹</button>
                </div>
            </template>
            <div v-else class="text-row">
                <button class="side-btn" type="button" title="说话" @click="mode = 'voice'">🎤</button>
                <input v-model="input" class="kid-input" :maxlength="300" placeholder="想问什么，写在这里" :disabled="!childId || busy" @keydown.enter.prevent="send()" />
                <button class="send" type="button" :disabled="!childId || busy || !input.trim()" @click="send()">发送</button>
            </div>
        </footer>
    </div>
</template>

<script setup lang="ts">
// 从 frontadmin/src/components/tutor/TutorChat.vue 搬来：去掉 Naive UI，换成孩子端的纸张样式（逻辑不变）
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@/utils/discrete';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import VoiceWave from '@/components/tutor/VoiceWave.vue';
import { tutorChat } from '@/api/ai';
import { useTutorStore } from '@/store/tutor';
import { useFamilyStore } from '@/store/family';
import { canRecognize, canSpeak, createRecognizer, listenLevels, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { celebrate } from '@/utils/celebrate';
import { helperClip } from './helperVoice';

defineProps<{ closable?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const QUICK = ['今天学什么？', '给我讲个小故事', '这道题我不会', '我完成任务啦！', '考考我吧'];

interface Msg {
    role: 'user' | 'assistant';
    text: string;
    follow_up?: string;
    points?: number;
}

const tutor = useTutorStore();
const family = useFamilyStore();
const cfg = computed(() => tutor.config);
const childId = computed(() => family.currentId);

const messages = ref<Msg[]>([]);
const input = ref('');
const busy = ref(false);
const talking = ref(false);
const listening = ref(false);
const interim = ref('');
const levels = ref<number[] | null>(null);
const mode = ref<'voice' | 'text'>(canRecognize ? 'voice' : 'text');
const listRef = ref<HTMLElement | null>(null);

const avatarState = computed(() => (listening.value ? 'listening' : busy.value ? 'thinking' : talking.value ? 'talking' : 'idle'));
const statusText = computed(() =>
    listening.value ? '我在听…' : busy.value ? '让我想一想…' : talking.value ? '正在说话' : family.current ? `陪 ${family.current.nickname || family.current.name} 学习中` : '你的学习伙伴',
);

const scrollDown = () =>
    nextTick(() => {
        if (listRef.value) listRef.value.scrollTop = listRef.value.scrollHeight;
    });

const say = (text: string, force = false) => {
    if (!canSpeak || !cfg.value.tts_enabled || (tutor.muted && !force)) return;
    talking.value = true;
    // 欢迎语这类固定的话有提前合成好的声音；聊天回复没有，只显示文字
    speak(text, { preset: (t) => helperClip(cfg.value.avatar, t), onEnd: () => (talking.value = false) });
};

const toggleMute = () => {
    tutor.muted = !tutor.muted;
    if (tutor.muted) {
        stopSpeak();
        talking.value = false;
    }
};

const greet = () => {
    const name = family.current?.nickname || family.current?.name;
    const text = name ? cfg.value.greeting.replace(/^你好呀/, `${name}，你好呀`) : cfg.value.greeting;
    messages.value = [{ role: 'assistant', text }];
};

const reset = () => {
    stopSpeak();
    talking.value = false;
    greet();
};

const send = async (text?: string) => {
    const content = (text ?? input.value).trim();
    if (!content || busy.value || !childId.value) return;
    stopSpeak();
    input.value = '';
    interim.value = '';
    // 只带最近 10 轮上下文，控制提示词长度
    const history = messages.value.slice(-20).map((m) => ({ role: m.role, text: m.text }));
    messages.value.push({ role: 'user', text: content });
    scrollDown();
    busy.value = true;
    try {
        const r = await tutorChat({ child_id: childId.value, text: content, history });
        messages.value.push({ role: 'assistant', text: r.reply, follow_up: cfg.value.follow_up ? r.follow_up : '', points: r.points });
        if (r.effect && r.effect !== 'none') celebrate(r.effect);
        say(r.reply);
    } catch {
        const sorry = '哎呀，我刚才走神了，能再说一遍吗？';
        messages.value.push({ role: 'assistant', text: sorry });
        say(sorry);
    } finally {
        busy.value = false;
        scrollDown();
    }
};

// ---------------------------------------------------------------- 语音输入
let recognizer: Recognizer | null = null;
let closeLevels: (() => void) | null = null;
let finalText = '';

const stopLevels = () => {
    closeLevels?.();
    closeLevels = null;
    levels.value = null;
};

const toggleListen = async () => {
    if (listening.value) {
        recognizer?.stop();
        return;
    }
    stopSpeak();
    talking.value = false;
    finalText = '';
    interim.value = '';
    recognizer = createRecognizer({
        onText: (t, final) => {
            interim.value = t;
            if (final) finalText = t;
        },
        onEnd: () => {
            listening.value = false;
            stopLevels();
            const text = (finalText || interim.value).trim();
            if (text) send(text);
        },
        onError: (msg) => message.warning(msg),
    });
    if (!recognizer) return;
    listening.value = true;
    recognizer.start();
    // 声波动画：拿不到麦克风音量时使用模拟动画
    closeLevels = await listenLevels(24, (l) => (levels.value = l));
    if (!listening.value) stopLevels();
};

watch(childId, reset);
watch(() => cfg.value.greeting, () => messages.value.length <= 1 && greet());

onMounted(() => {
    greet();
    scrollDown();
});
onBeforeUnmount(() => {
    recognizer?.abort();
    stopLevels();
    stopSpeak();
});

defineExpose({ greetAloud: () => messages.value[0] && say(messages.value[0].text) });
</script>

<style scoped>
.tutor-chat {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--sb-paper);
    font-size: 16px;
}
.head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    background: linear-gradient(135deg, var(--sb-primary-soft), #fff3bf);
}
.head-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.3;
}
.head-text b {
    font-size: 17px;
}
.head-text span {
    font-size: 12px;
    color: #9c6b2f;
}
.list {
    flex: 1;
    overflow-y: auto;
    padding: 14px 12px;
}
.hint {
    text-align: center;
    color: #9c6b2f;
    background: #fff3bf;
    border-radius: 12px;
    padding: 10px;
    margin-bottom: 12px;
    font-size: 14px;
}
.row {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
    align-items: flex-end;
}
.row.me {
    justify-content: flex-end;
}
.bubble {
    max-width: 80%;
    padding: 10px 14px;
    line-height: 1.65;
    word-break: break-word;
    white-space: pre-wrap;
    position: relative;
    animation: pop 0.25s ease-out;
}
.bot-bubble {
    background: var(--sb-surface);
    border: 2px solid var(--sb-primary-border);
    border-radius: 18px 18px 18px 4px;
    color: #3d2c1a;
}
.me-bubble {
    background: #4dabf7;
    color: #fff;
    border-radius: 18px 18px 4px 18px;
}
.replay {
    border: none;
    background: none;
    cursor: pointer;
    font-size: 15px;
    padding: 0;
    margin-top: 4px;
}
.clue {
    display: block;
    margin-top: 8px;
    border: 1.5px dashed var(--sb-primary-light);
    background: #fff9db;
    color: var(--sb-primary-strong);
    border-radius: 12px;
    padding: 6px 10px;
    font-size: 14px;
    text-align: left;
    cursor: pointer;
    white-space: normal;
}
.points {
    position: absolute;
    right: -6px;
    top: -10px;
    background: #fcc419;
    color: #5c3d00;
    font-size: 12px;
    font-weight: 700;
    border-radius: 10px;
    padding: 1px 6px;
}
.typing {
    display: flex;
    gap: 5px;
    padding: 14px 16px;
}
.typing i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--sb-primary-light);
    animation: dot 1s infinite;
}
.typing i:nth-child(2) {
    animation-delay: 0.15s;
}
.typing i:nth-child(3) {
    animation-delay: 0.3s;
}
.quick {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-left: 38px;
}
.quick button {
    border: 1.5px solid var(--sb-primary-border);
    background: var(--sb-surface);
    color: var(--sb-primary-strong);
    border-radius: 16px;
    padding: 6px 12px;
    font-size: 14px;
    cursor: pointer;
}
.quick button:hover {
    background: var(--sb-primary-soft);
}
.foot {
    padding: 10px 12px 14px;
    border-top: 2px dashed var(--sb-primary-soft);
    background: var(--sb-surface);
}
.interim {
    min-height: 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-size: 14px;
}
.interim-text {
    color: #3d2c1a;
}
.interim-text.live {
    font-size: 13px;
    color: #9c6b2f;
}
.voice-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 28px;
    margin-top: 6px;
}
.side-btn {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 2px solid var(--sb-primary-soft);
    background: var(--sb-surface);
    font-size: 20px;
    cursor: pointer;
    flex-shrink: 0;
}
.mic {
    width: 84px;
    height: 84px;
    border-radius: 50%;
    border: none;
    color: #fff;
    background: radial-gradient(circle at 35% 30%, var(--sb-primary-light), var(--sb-primary));
    box-shadow: 0 6px 18px rgba(247, 103, 7, 0.4);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s;
}
.mic:hover:not(:disabled) {
    transform: scale(1.05);
}
.mic:disabled {
    background: var(--sb-border-strong);
    box-shadow: none;
    cursor: not-allowed;
}
.mic.on {
    background: radial-gradient(circle at 35% 30%, #ff8787, #e03131);
    animation: pulse 1.2s infinite;
}
.text-row {
    display: flex;
    gap: 8px;
    align-items: center;
}
.hint-text {
    color: #a3a3a3;
}
@keyframes pop {
    from {
        transform: scale(0.9);
        opacity: 0;
    }
    to {
        transform: scale(1);
        opacity: 1;
    }
}
@keyframes dot {
    0%,
    100% {
        transform: translateY(0);
        opacity: 0.5;
    }
    50% {
        transform: translateY(-5px);
        opacity: 1;
    }
}
@keyframes pulse {
    0% {
        box-shadow: 0 0 0 0 rgba(224, 49, 49, 0.45);
    }
    100% {
        box-shadow: 0 0 0 22px rgba(224, 49, 49, 0);
    }
}
@media (prefers-reduced-motion: reduce) {
    .bubble,
    .typing i,
    .mic.on {
        animation: none;
    }
}

.hbtn {
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: var(--sb-fill);
    font-size: 18px;
    cursor: pointer;
}
.mic-ic {
    font-size: 34px;
    line-height: 1;
}
.kid-input {
    flex: 1;
    min-width: 0;
    height: 46px;
    padding: 0 16px;
    border: 2px solid var(--sb-border-strong);
    border-radius: 999px;
    background: #fff;
    font-size: 17px;
    outline: none;
}
.kid-input:focus {
    border-color: var(--sb-primary);
}
.send {
    height: 46px;
    padding: 0 20px;
    border: 0;
    border-radius: 999px;
    background: var(--sb-primary);
    color: #fff;
    font-size: 17px;
    font-weight: 800;
    cursor: pointer;
}
.send:disabled {
    opacity: 0.5;
}
</style>
