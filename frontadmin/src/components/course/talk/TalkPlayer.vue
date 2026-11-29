<template>
    <div class="talk" :class="{ dark: theme === 'dark' }" :style="{ '--talk-font': FONT }">
        <!-- 顶栏：课题 + 上课方式 / 倍速 / 声音 / 要点 -->
        <div class="bar">
            <div class="bar-title">
                <b>{{ talk?.title || title }}</b>
                <span v-if="talk?.goal" class="goal">{{ talk.goal }}</span>
            </div>
            <div class="bar-tools">
                <div class="seg" role="radiogroup" aria-label="上课方式">
                    <button v-for="m in MODES" :key="m.key" type="button" role="radio" :aria-checked="mode === m.key" :class="{ on: mode === m.key }" :title="m.tip" @click="setMode(m.key)">{{ m.label }}</button>
                </div>
                <n-dropdown trigger="click" :to="false" :options="SPEEDS.map((s) => ({ label: `${s}x`, key: s }))" @select="setSpeed">
                    <button type="button" class="tool" aria-label="语速">{{ speed }}x ▾</button>
                </n-dropdown>
                <n-dropdown v-if="voiceOptions.length > 1" trigger="click" :to="false" :options="voiceOptions" @select="setTeacherVoice">
                    <button type="button" class="tool" aria-label="老师的声音" title="老师的声音">🗣 {{ voiceOptions.find((o) => o.key === teacherVoice)?.label ?? '老师' }} ▾</button>
                </n-dropdown>
                <button type="button" class="tool" :aria-label="muted ? '打开声音' : '静音'" :title="muted ? '打开声音' : '静音（只看字幕）'" @click="toggleMute">{{ muted ? '🔇' : '🔊' }}</button>
                <button type="button" class="tool" :class="{ on: kbOpen }" :disabled="!talk" title="这一课的要点和易错点" @click="kbOpen = !kbOpen">📌 要点</button>
                <n-dropdown v-if="canEdit && talk" trigger="click" :to="false" :options="[{ label: '让老师重新备课', key: 'regen' }]" @select="regen">
                    <button type="button" class="tool" aria-label="更多">⋯</button>
                </n-dropdown>
            </div>
        </div>

        <!-- 白板 -->
        <div ref="viewRef" class="view" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @wheel.prevent="onWheel">
            <div ref="canvasRef" class="canvas" :class="{ glide: !dragging }" :style="{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }">
                <section v-for="(sec, si) in shownSections" :key="si" class="col">
                    <h3 class="col-title">{{ sec.title }}</h3>
                    <div
                        v-for="f in stepsOf(si)"
                        :key="f.key"
                        :data-k="f.key"
                        class="step"
                        :class="{ cur: f.n === cur && phase !== 'done', jumpable: f.n !== cur }"
                        :title="f.n !== cur ? '从这里接着讲' : undefined"
                        @click="onStepClick($event, f.n)"
                    >
                        <TalkItem v-for="(el, i) in f.step.show" :key="i" :el="el" class="el" :style="{ animationDelay: `${i * 0.5}s` }" @say-en="sayEn" @say-zh="sayZh" />
                        <button v-if="f.step.page && hasPdf" type="button" class="page-link" @click.stop="openPage(f.step.page)">📖 看课本这一页</button>

                        <!-- 停下来提问 -->
                        <div v-if="f.step.ask && askVisible(f.n)" class="ask" @click.stop>
                            <div class="ask-q">🤔 {{ f.step.ask.q }}</div>
                            <template v-if="f.step.ask.type === 'choice'">
                                <div class="opts">
                                    <button
                                        v-for="o in f.step.ask.options"
                                        :key="o"
                                        type="button"
                                        class="opt"
                                        :class="{ right: revealedAns(f.n) && o === f.step.ask.answer?.[0], wrong: askOf(f.n).tried.includes(o) && o !== f.step.ask.answer?.[0] }"
                                        :disabled="!canAnswer(f.n) || askOf(f.n).tried.includes(o)"
                                        @click="pickOption(f.n, o)"
                                    >
                                        {{ o }}
                                    </button>
                                </div>
                            </template>
                            <div v-else-if="f.step.ask.type === 'fill' && mode === 'interact'" class="fill">
                                <input v-model="askOf(f.n).input" :disabled="!canAnswer(f.n)" placeholder="写下你的答案" aria-label="你的答案" @keydown.enter="submitFill(f.n)" />
                                <button type="button" class="go small" :disabled="!canAnswer(f.n) || !askOf(f.n).input.trim()" @click="submitFill(f.n)">确定</button>
                            </div>
                            <div v-else-if="f.step.ask.type === 'say' && mode === 'interact'" class="say">
                                <button v-if="canRecognize" type="button" class="mic" :class="{ on: listening === f.n }" :disabled="!canAnswer(f.n)" @click="listenSay(f.n)">🎤 {{ listening === f.n ? '我在听…' : '按一下，说给老师听' }}</button>
                                <input v-model="askOf(f.n).heard" :disabled="!canAnswer(f.n)" :placeholder="canRecognize ? '也可以打字' : '把你想说的写下来'" aria-label="你说的话" />
                                <button type="button" class="go small" :disabled="!canAnswer(f.n)" @click="sayDone(f.n)">说好了</button>
                            </div>
                            <div v-if="thinking === f.n" class="think">
                                想一想
                                <b class="count">{{ countdown }}</b>
                            </div>
                            <div v-if="askOf(f.n).hint && !resultOf(f.n)" class="res wrong">再想想，你可以的！</div>
                            <div v-if="resultOf(f.n)" class="res" :class="resultOf(f.n)">
                                <b>{{ resultLabel(f.n) }}</b>
                                <span v-if="f.step.ask.type === 'fill' && resultOf(f.n) !== 'right'">答案：{{ f.step.ask.answer?.[0] }}。</span>
                                <span v-if="f.step.ask.explain">{{ f.step.ask.explain }}</span>
                                <span v-if="askOf(f.n).match" class="match" aria-label="说到的词">
                                    <span v-for="(m, i) in askOf(f.n).match!.list" :key="i" :class="{ ok: m.ok }">{{ m.w }}</span>
                                </span>
                                <span v-if="f.step.ask.sample" class="sample">可以这样说：{{ f.step.ask.sample }}</span>
                            </div>
                            <button v-if="phase === 'asking' && askAt === f.n && askOf(f.n).result" type="button" class="go" @click="continueAsk">继续 ›</button>
                            <button v-else-if="phase === 'asking' && askAt === f.n && mode === 'interact'" type="button" class="skip" @click="skipAsk(f.n)">不会，告诉我答案</button>
                        </div>

                        <!-- 互动：一节讲完问听懂了没有 -->
                        <div v-if="checkAt === f.n" class="check" @click.stop>
                            <span>📝 「{{ talk?.sections[f.sec].title }}」这一节听懂了吗？</span>
                            <div class="check-btns">
                                <button type="button" class="go" @click="answerCheck('go')">听懂了，继续 ›</button>
                                <button type="button" class="tool" @click="answerCheck('again')">↺ 再讲一遍</button>
                            </div>
                        </div>

                        <!-- 举手问过的 -->
                        <div v-for="(h, i) in notes[f.n] ?? []" :key="`h${i}`" class="hand-note" @click.stop>
                            <div class="hq">✋ {{ h.q }}</div>
                            <div class="ha">{{ h.a }}</div>
                        </div>
                    </div>
                </section>

                <!-- 讲完了 -->
                <section v-if="phase === 'done' && talk" class="col end" data-k="end">
                    <h3 class="col-title">🎉 这节课讲完了</h3>
                    <ul class="end-points">
                        <li v-for="(p, i) in talk.points" :key="i">
                            <b>{{ p.title }}</b>
                            <span>{{ p.detail }}</span>
                        </li>
                    </ul>
                    <div class="end-btns">
                        <button v-if="homework" type="button" class="go" @click="$emit('homework')">{{ endLabel ?? '✏️ 去做作业' }}</button>
                        <button type="button" class="tool" @click="restart">↺ 从头再听</button>
                    </div>
                </section>
            </div>

            <!-- 封面：还没开始 -->
            <div v-if="phase === 'cover'" class="cover">
                <div class="cover-card">
                    <div class="cover-icon" aria-hidden="true">🎙️</div>
                    <h2>{{ talk?.title || title }}</h2>
                    <p v-if="talk?.goal" class="muted">{{ talk.goal }}</p>
                    <template v-if="loading">
                        <n-spin size="small" />
                    </template>
                    <template v-else-if="making || state?.status === 'working'">
                        <n-spin size="small" />
                        <p class="muted">老师正在备课，大约半分钟到两分钟。<br />{{ waitTip ?? '可以先去「课本原页」看看，备好了回来就能上课。' }}</p>
                    </template>
                    <template v-else-if="!talk && state && !state.model_ready">
                        <p class="muted">还没有配置大模型，老师没法备课。<br />请管理员在「AI 模型管理」里添加并填好 API Key。</p>
                    </template>
                    <template v-else>
                        <p v-if="state?.status === 'failed'" class="err">上次备课没成功{{ state.error ? `：${state.error}` : '' }}</p>
                        <p class="muted mode-tip">{{ MODES.find((m) => m.key === mode)?.tip }}</p>
                        <button type="button" class="start" @click="start">▶ 开始上课</button>
                        <p v-if="!talk" class="muted small">第一次上这节课，老师要先备课（半分钟到两分钟）</p>
                    </template>
                </div>
            </div>

            <button v-if="!following && phase !== 'cover'" type="button" class="follow" @click="refollow">📍 跟上老师</button>
            <div class="zoom" @pointerdown.stop>
                <button type="button" aria-label="缩小" @click="zoomBy(1 / 1.2)">−</button>
                <span>{{ Math.round(scale * 100) }}%</span>
                <button type="button" aria-label="放大" @click="zoomBy(1.2)">＋</button>
            </div>

            <!-- 本课要点（这一课的知识库） -->
            <transition name="side">
                <aside v-if="kbOpen && talk" class="kb" aria-label="本课要点" @pointerdown.stop @wheel.stop>
                    <div class="kb-head">
                        <b>📌 本课要点</b>
                        <button type="button" class="x" aria-label="关闭" @click="kbOpen = false">✕</button>
                    </div>
                    <ol class="kb-list">
                        <li v-for="(p, i) in talk.points" :key="i">
                            <b>{{ p.title }}</b>
                            <span>{{ p.detail }}</span>
                        </li>
                    </ol>
                    <template v-if="talk.mistakes.length">
                        <div class="kb-sub">⚠️ 容易错的地方</div>
                        <ul class="kb-list warn">
                            <li v-for="(m, i) in talk.mistakes" :key="i">{{ m }}</li>
                        </ul>
                    </template>
                </aside>
            </transition>

            <!-- 举手 -->
            <div v-if="phase === 'hand'" class="hand-panel" @pointerdown.stop @wheel.stop>
                <div class="hand-head">✋ 你想问老师什么？</div>
                <div class="hand-input">
                    <textarea v-model="handQ" rows="2" maxlength="200" placeholder="比如：为什么要先算个位？" :disabled="handBusy" @keydown.enter.exact.prevent="askTeacher" />
                    <button v-if="canRecognize" type="button" class="mic" :class="{ on: listening === -2 }" :disabled="handBusy" aria-label="说出来" @click="listenHand">🎤</button>
                </div>
                <div v-if="handA" class="hand-a">{{ handA }}</div>
                <div class="hand-btns">
                    <button type="button" class="go" :disabled="handBusy || !handQ.trim()" @click="askTeacher">{{ handBusy ? '老师在想…' : '问老师' }}</button>
                    <button type="button" class="tool" @click="closeHand">继续听课 ›</button>
                </div>
            </div>
        </div>

        <!-- 字幕 + 播放控制 -->
        <div class="ctrl">
            <div class="caption" aria-live="polite">
                <span v-if="turnHint" class="turn-hint" :class="mode">{{ turnHint }}</span>
                {{ caption }}
            </div>
            <div class="ctrl-row">
                <button type="button" class="hand-btn" :disabled="!talk || phase === 'cover'" title="有问题就举手，老师会停下来回答" @click="raiseHand">✋ 举手</button>
                <div class="ctrl-mid">
                    <button type="button" class="round" :disabled="!talk || phase === 'cover' || cur <= 0" aria-label="上一步" @click="playFrom(Math.max(0, cur - 1))">⏮</button>
                    <button type="button" class="round big" :disabled="!canToggle" :aria-label="playing ? '暂停' : '播放'" @click="togglePlay">{{ playing ? '⏸' : '▶' }}</button>
                    <button type="button" class="round" :disabled="!talk || phase === 'cover' || cur >= flat.length - 1" aria-label="下一步" @click="playFrom(Math.min(flat.length - 1, cur + 1))">⏭</button>
                </div>
                <!-- 右下角常有悬浮的学习助手，这里只放不怕被挡的进度 -->
                <span class="prog">{{ flat.length ? `${Math.min(cur + 1, flat.length)} / ${flat.length}` : '' }}</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import TalkItem from './TalkItem.vue';
import { courseTalkSource, type Talk, type TalkAsk, type TalkSource, type TalkState, type TalkTarget } from '@/api/course';
import { canRecognize, canSpeak, createRecognizer, prefetchSpeech, speak, stopSpeak, ttsStatus, type Recognizer, type SpeakOptions } from '@/utils/speech';
import { listFamilyVoices, type FamilyVoice } from '@/api/tts';
import { enMatch, fillRight, flatSteps, hasPendingImage, readMs, speechParts, type SpeechPart } from '@/utils/talk';

/**
 * 讲一讲：老师在白板上一边讲一边写。
 *   讲座 —— 一口气讲下去，讲到提问时停一下让孩子想一想，再公布答案
 *   互动 —— 讲到提问时停下来等孩子回答（选一选、填一填、说一说），答完再接着讲
 *   随时可以举手提问；点白板上讲过的地方，从那里接着讲
 */
/**
 * target：课本的一课；source：别的来源（星辰学院的一颗星），两个给一个
 * homework：讲完有下一步（课本是去做作业，星辰学院是小检查）；endLabel / endSay 改按钮文字和老师最后那句话；waitTip 备课时的提示
 * theme：dark 是星辰学院的深空白板（和探索舱一个风格，强调色跟着课程颜色 --c），默认是课本的米色白板
 */
const props = defineProps<{
    target?: TalkTarget;
    source?: TalkSource;
    title: string;
    subject: string;
    canEdit: boolean;
    hasPdf: boolean;
    homework: boolean;
    endLabel?: string;
    endSay?: string;
    waitTip?: string;
    theme?: 'light' | 'dark';
}>();
const emit = defineEmits<{ (e: 'homework'): void; (e: 'page', page: number): void; (e: 'talk', talk: Talk | null): void; (e: 'finished'): void }>();
const src = computed<TalkSource>(() => props.source ?? courseTalkSource(props.target!));
const srcKey = () => src.value.key;
const dialog = useDialog();
const message = useMessage();

const FONT = `'LXGW WenKai', 'KaiTi', 'STKaiti', '楷体', 'Kaiti SC', serif`;
type Mode = 'interact' | 'lecture';
const MODES: { key: Mode; label: string; tip: string }[] = [
    { key: 'interact', label: '互动', tip: '互动：讲到提问会停下来等你回答；每讲完一节问你听懂了没有，没听懂可以再讲一遍' },
    { key: 'lecture', label: '讲座', tip: '讲座：老师一口气讲完；提问时倒数 3 秒就公布答案，只听不用答' },
];
const SPEEDS = [0.75, 1, 1.25, 1.5];
const RESULT: Record<string, string> = { right: '✔ 答对了！', shown: '答案在这里：', said: '说得好！', wrong: '再想想' };

// ---------------------------------------------------------------- 偏好（存在这台设备上）
const pref = <T,>(k: string, d: T): T => {
    try {
        const v = localStorage.getItem('sb_talk_' + k);
        return v === null ? d : (JSON.parse(v) as T);
    } catch {
        return d;
    }
};
const savePref = (k: string, v: unknown) => {
    try {
        localStorage.setItem('sb_talk_' + k, JSON.stringify(v));
    } catch {
        /* 隐私模式 */
    }
};
const mode = ref<Mode>(pref('mode', 'interact'));
const speed = ref<number>(pref('speed', 1));
/** 老师的声音：几种风格，或者家里录的家人的声音（clone:<id>，本地语音服务开着才能用） */
const teacherVoice = ref<string>(pref('voice', 'style:teacher'));
const familyVoices = ref<FamilyVoice[]>([]);
const voiceOptions = computed(() => [
    { key: 'style:teacher', label: '沉稳老师' },
    { key: 'style:gentle', label: '温柔姐姐' },
    { key: 'style:sunny', label: '阳光哥哥' },
    ...familyVoices.value.map((v) => ({ key: `clone:${v.id}`, label: `${v.name}的声音` })),
]);
const setTeacherVoice = (v: string) => savePref('voice', (teacherVoice.value = v));
onMounted(async () => {
    const st = await ttsStatus();
    if (st.clone) familyVoices.value = await listFamilyVoices().catch(() => []);
    // 选过的家人声音被删了：退回沉稳老师
    if (teacherVoice.value.startsWith('clone:') && !familyVoices.value.some((v) => `clone:${v.id}` === teacherVoice.value)) teacherVoice.value = 'style:teacher';
});
const muted = ref<boolean>(pref('muted', false));
const setMode = (m: Mode) => savePref('mode', (mode.value = m));
const setSpeed = (s: number) => savePref('speed', (speed.value = s));
const toggleMute = () => {
    savePref('muted', (muted.value = !muted.value));
    if (muted.value) stopSpeak();
};

// ---------------------------------------------------------------- 讲稿
const state = ref<TalkState | null>(null);
const talk = computed<Talk | null>(() => state.value?.talk ?? null);
const flat = computed(() => flatSteps(talk.value));
const english = computed(() => props.subject === 'english');
const loading = ref(false);
const making = ref(false);

type Phase = 'cover' | 'playing' | 'paused' | 'asking' | 'hand' | 'done';
const phase = ref<Phase>('cover');
const cur = ref(0);
/** 已经讲到（显示出来）的最后一步 */
const revealed = ref(-1);
/** 当前这一步的讲解词读完了没有（暂停后从哪里接着讲） */
const stepDone = ref(false);
const playing = computed(() => phase.value === 'playing' || phase.value === 'asking');
const canToggle = computed(() => !!talk.value && phase.value !== 'cover' && phase.value !== 'hand');
const shownSections = computed(() => (talk.value?.sections ?? []).filter((_, si) => flat.value.some((f) => f.sec === si && f.n <= revealed.value)));
const stepsOf = (si: number) => {
    const real = talk.value?.sections.indexOf(shownSections.value[si]) ?? -1;
    return flat.value.filter((f) => f.sec === real && f.n <= revealed.value);
};
/** 字幕前面的小标签：互动停下来等孩子时“轮到你了”，讲座倒数时“想一想” */
const turnHint = computed(() => {
    if (phase.value !== 'asking') return '';
    if (checkAt.value >= 0) return '👉 轮到你了';
    if (thinking.value >= 0) return `🤔 想一想 ${countdown.value}`;
    return askAt.value >= 0 && !askOf(askAt.value).result ? '👉 轮到你了' : '';
});
const caption = computed(() => {
    if (phase.value === 'cover') return '';
    if (phase.value === 'done') return '这节课讲完了';
    return flat.value[cur.value]?.step.say ?? '';
});

// ---------------------------------------------------------------- 提问
interface AskSt {
    input: string;
    heard: string;
    tried: string[];
    hint: boolean;
    result?: 'right' | 'shown' | 'said';
    /** 英语开口说：参考说法里哪些词说到了 */
    match?: ReturnType<typeof enMatch>;
}
const asks = reactive<Record<number, AskSt>>({});
const askOf = (n: number) => (asks[n] ??= { input: '', heard: '', tried: [], hint: false });
const resultLabel = (n: number) => {
    const st = askOf(n);
    if (st.match) return st.match.score >= 0.8 ? '读得真准！' : st.match.score >= 0.5 ? '不错，再读一遍会更好' : '再听一遍，跟着读';
    const r = resultOf(n);
    if (r === 'shown' && flat.value[n]?.step.ask?.type === 'say') return '';
    return RESULT[r ?? ''] ?? '';
};
const askAt = ref(-1);
const thinking = ref(-1);
/** 提问卡什么时候出现：讲到这一步的提问了、或者以前答过 */
const askVisible = (n: number) => n < cur.value || askAt.value === n || thinking.value === n || !!asks[n]?.result || (n === cur.value && stepDone.value) || phase.value === 'done';
const canAnswer = (n: number) => phase.value === 'asking' && askAt.value === n && !askOf(n).result;
/** 提问的结果；已经讲过去（跳过了）还没答的，直接把答案亮出来 */
const resultOf = (n: number) => askOf(n).result ?? (n < cur.value || phase.value === 'done' ? 'shown' : undefined);
const revealedAns = (n: number) => resultOf(n) === 'right' || resultOf(n) === 'shown';

// ---------------------------------------------------------------- 朗读
let token = 0;
let cancelCur: (() => void) | null = null;
let askResolve: (() => void) | null = null;
const wait = (ms: number, my: number) =>
    new Promise<void>((resolve) => {
        if (my !== token) return resolve();
        const t = window.setTimeout(done, ms);
        function done() {
            window.clearTimeout(t);
            if (cancelCur === done) cancelCur = null;
            resolve();
        }
        cancelCur = done;
    });
const speakPart = (p: SpeechPart, my: number) =>
    new Promise<void>((resolve) => {
        if (my !== token) return resolve();
        const ms = readMs(p.text) / speed.value;
        if (muted.value || !canSpeak) return void wait(ms, my).then(resolve);
        let finished = false;
        const guard = window.setTimeout(fin, ms * 2.5 + 3000);
        function fin() {
            if (finished) return;
            finished = true;
            window.clearTimeout(guard);
            if (cancelCur === fin) cancelCur = null;
            resolve();
        }
        cancelCur = fin;
        speak(p.text, { ...partOpts(p), onEnd: fin });
    });
/** 老师的声音：中文用“沉稳老师”，英文用英文声音；语速跟着倍速 */
// 语速固定、倍速交给播放器：服务器合成一次，换倍速不用重新合成
const partOpts = (p: SpeechPart): SpeakOptions => (p.lang === 'en-US' ? { lang: 'en-US', rate: 0.85, pitch: 1, playbackRate: speed.value } : { voice: teacherVoice.value, rate: 0.95, pitch: 1, playbackRate: speed.value });
/** 整节课要读的话一次交给服务器后台合成（讲一讲一打开就交，孩子点开始时前面几步已经好了） */
const warmLesson = () => {
    const t = talk.value;
    if (!t || muted.value) return;
    const texts = flat.value.flatMap((f) => [f.step.say, f.step.ask?.q ?? '', f.step.ask ? answerWords(f.step.ask) : '']).filter(Boolean);
    texts.push('这一节听懂了吗？', '答对了！', '再想想，你可以的！');
    prefetchSpeech(texts.flatMap((x) => speechParts(x, english.value).map((p) => ({ text: p.text, opts: partOpts(p) }))));
};
const narrate = async (text: string, my: number, en = english.value) => {
    for (const p of speechParts(text, en)) {
        if (my !== token) return;
        await speakPart(p, my);
    }
};
const sayEn = (text: string) => {
    if (playing.value) pause();
    speak(text, { lang: 'en-US', rate: 0.85 });
};
const sayZh = (text: string) => {
    if (playing.value) pause();
    speak(text, { voice: teacherVoice.value, rate: 0.85 });
};
/** 停下一切：朗读、等待、提问 */
const stopAll = () => {
    token++;
    stopSpeak();
    cancelCur?.();
    askResolve?.();
    checkResolve?.('go');
    disarmLecture();
    recognizer?.abort();
    listening.value = -1;
};

// ---------------------------------------------------------------- 上课
const playFrom = async (i: number) => {
    stopAll();
    const my = token;
    phase.value = 'playing';
    for (let k = i; k < flat.value.length; k++) {
        if (my !== token) return;
        cur.value = k;
        stepDone.value = false;
        askAt.value = -1;
        if (k > revealed.value) revealed.value = k;
        await nextTick();
        follow();
        window.setTimeout(() => my === token && follow(), 900);
        await wait(300, my);
        await narrate(flat.value[k].step.say, my);
        if (my !== token) return;
        stepDone.value = true;
        const ask = flat.value[k].step.ask;
        if (ask) await runAsk(k, ask, my);
        if (my !== token) return;
        // 互动：一节讲完问一句听懂了没有
        const next = flat.value[k + 1];
        if (mode.value === 'interact' && next && next.sec !== flat.value[k].sec) {
            if ((await sectionCheck(k, my)) === 'again') {
                if (my === token) void playFrom(flat.value.find((x) => x.sec === flat.value[k].sec)!.n);
                return;
            }
            if (my !== token) return;
        }
        await wait(600 / speed.value, my);
    }
    if (my !== token) return;
    phase.value = 'done';
    revealed.value = flat.value.length - 1;
    await nextTick();
    follow(true, 'end');
    await narrate(props.homework ? (props.endSay ?? '这节课就上到这里，去做作业练一练吧！') : '这节课就上到这里。', my, false);
};
/**
 * 停在提问上：互动——一直等孩子答完点“继续”；讲座——倒数 3 秒，公布答案后自己接着讲。
 *   中途切换上课方式马上生效（见下面 watch(mode)）
 */
const runAsk = async (k: number, ask: TalkAsk, my: number) => {
    const st = askOf(k);
    if (st.result) return;
    await nextTick();
    follow();
    await narrate(ask.q, my);
    if (my !== token) return;
    phase.value = 'asking';
    askAt.value = k;
    const answered = new Promise<void>((r) => (askResolve = r));
    if (mode.value === 'lecture') armLecture(k, my);
    await answered;
    askResolve = null;
    disarmLecture();
    if (my !== token) return;
    phase.value = 'playing';
    askAt.value = -1;
};
/** 讲座的倒数：到 0 公布答案（孩子已经答了就不再念答案），念完自己往下讲 */
const countdown = ref(0);
let lectureTimer: number | undefined;
const disarmLecture = () => {
    window.clearInterval(lectureTimer);
    lectureTimer = undefined;
    thinking.value = -1;
    countdown.value = 0;
};
const armLecture = (k: number, my: number) => {
    disarmLecture();
    thinking.value = k;
    countdown.value = 3;
    lectureTimer = window.setInterval(async () => {
        if (my !== token) return disarmLecture();
        if (--countdown.value > 0) return;
        disarmLecture();
        const ask = flat.value[k]?.step.ask;
        const st = askOf(k);
        if (ask && !st.result) {
            st.result = 'shown';
            await narrate(answerWords(ask), my, english.value || ask.lang === 'en');
        }
        if (my === token && askAt.value === k) askResolve?.();
    }, 1000 / speed.value);
};

/** 互动：每讲完一节问一句“听懂了吗？”——听懂了接着讲，没听懂把这一节再讲一遍 */
const checkAt = ref(-1);
let checkResolve: ((v: 'go' | 'again') => void) | null = null;
const answerCheck = (v: 'go' | 'again') => checkResolve?.(v);
const sectionCheck = async (k: number, my: number): Promise<'go' | 'again'> => {
    checkAt.value = k;
    phase.value = 'asking';
    await nextTick();
    follow();
    void narrate('这一节听懂了吗？', my, false);
    const v = await new Promise<'go' | 'again'>((r) => (checkResolve = r));
    checkResolve = null;
    checkAt.value = -1;
    if (my === token) phase.value = 'playing';
    return v;
};

// 切换上课方式：马上生效，并说清楚有什么不同
watch(mode, (m) => {
    message.info(m === 'lecture' ? '讲座：老师一口气讲下去，提问时倒数 3 秒就公布答案' : '互动：讲到提问会停下来等你回答，每讲完一节还会问你听懂了没有');
    if (phase.value !== 'asking') return;
    if (checkAt.value >= 0 && m === 'lecture') return answerCheck('go');
    if (askAt.value < 0) return;
    if (m === 'lecture' && !askOf(askAt.value).result) armLecture(askAt.value, token);
    if (m === 'interact') disarmLecture();
});
const answerWords = (ask: TalkAsk) => (ask.type === 'say' ? `可以这样说：${ask.sample ?? ''}` : `答案是：${ask.answer?.[0] ?? ''}。${ask.explain ?? ''}`);

const pickOption = (n: number, o: string) => {
    const ask = flat.value[n]?.step.ask;
    if (!ask || !canAnswer(n)) return;
    const st = askOf(n);
    if (o === ask.answer?.[0]) {
        st.result = 'right';
        void narrate(`答对了！${ask.explain ?? ''}`, token);
    } else {
        st.tried.push(o);
        if (st.tried.length >= 2 || st.tried.length >= (ask.options?.length ?? 2) - 1) {
            st.result = 'shown';
            void narrate(answerWords(ask), token);
        } else {
            st.hint = true;
            void narrate('再想想，你可以的！', token);
        }
    }
};
const submitFill = (n: number) => {
    const ask = flat.value[n]?.step.ask;
    const st = askOf(n);
    if (!ask || !canAnswer(n) || !st.input.trim()) return;
    if (fillRight(st.input, ask.answer ?? [])) {
        st.result = 'right';
        void narrate(`答对了！${ask.explain ?? ''}`, token);
    } else {
        st.tried.push(st.input);
        st.input = '';
        if (st.tried.length >= 2) {
            st.result = 'shown';
            void narrate(answerWords(ask), token);
        } else {
            st.hint = true;
            void narrate('再想想，你可以的！', token);
        }
    }
};
const sayDone = (n: number) => {
    const ask = flat.value[n]?.step.ask;
    if (!ask || !canAnswer(n)) return;
    recognizer?.stop();
    const st = askOf(n);
    // 英语：和参考说法对一对，说到八成以上算读得准（不打分，只给鼓励）
    if (ask.lang === 'en' && ask.sample && st.heard.trim()) {
        st.match = enMatch(st.heard, ask.sample);
        const s = st.match.score;
        st.result = 'said';
        const praise = s >= 0.8 ? '读得真准！' : s >= 0.5 ? '不错！再跟着读一遍会更好。' : '再听一遍，跟着读：';
        void narrate(`${praise}${ask.sample}`, token, true);
        return;
    }
    st.result = 'said';
    void narrate(`说得好！${ask.sample ? `也可以这样说：${ask.sample}` : ''}`, token, english.value || ask.lang === 'en');
};
const skipAsk = (n: number) => {
    const ask = flat.value[n]?.step.ask;
    if (!ask) return;
    askOf(n).result = ask.type === 'say' ? 'said' : 'shown';
    void narrate(answerWords(ask), token, english.value || ask.lang === 'en');
};
const continueAsk = () => askResolve?.();

const pause = () => {
    stopAll();
    phase.value = 'paused';
};
/** 暂停后从哪一步接着讲：这一步讲完了（有提问的也答过了）就讲下一步 */
const resumeAt = () => (stepDone.value && (!flat.value[cur.value]?.step.ask || asks[cur.value]?.result) ? cur.value + 1 : cur.value);
const togglePlay = () => {
    if (!canToggle.value) return;
    if (playing.value) return pause();
    if (phase.value === 'done') return restart();
    const at = resumeAt();
    void playFrom(Math.min(at, flat.value.length - 1));
};
const restart = () => {
    for (const k of Object.keys(asks)) delete asks[Number(k)];
    following.value = true;
    void playFrom(0);
};
const jump = (n: number) => {
    // 刚拖完白板松手，不算点击
    if (Date.now() - dragEndAt < 300) return;
    if (n === cur.value && phase.value !== 'done') return;
    following.value = true;
    void playFrom(n);
};
/** 点白板上讲过的一步：从那里接着讲（点的是步骤里的按钮——生字、单词、对话——就只做按钮的事） */
const onStepClick = (e: MouseEvent, n: number) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, a')) return;
    jump(n);
};
const openPage = (page: number) => {
    pause();
    emit('page', page);
};

// ---------------------------------------------------------------- 备课 / 读讲稿
let pollTimer: number | undefined;
const stopPoll = () => window.clearTimeout(pollTimer);
/** 别人正在备课时、情境图还在画时：过一会儿再看看 */
const schedulePoll = (ms: number, tries: number) => {
    stopPoll();
    if (tries <= 0) return;
    pollTimer = window.setTimeout(async () => {
        const key = srcKey();
        const st = await src.value.load().catch(() => null);
        if (!st || key !== srcKey()) return;
        state.value = st;
        if (st.status === 'working') schedulePoll(4000, tries - 1);
        else if (hasPendingImage(st.talk)) schedulePoll(10000, tries - 1);
    }, ms);
};
const reset = () => {
    stopAll();
    stopPoll();
    phase.value = 'cover';
    cur.value = 0;
    revealed.value = -1;
    stepDone.value = false;
    askAt.value = -1;
    thinking.value = -1;
    kbOpen.value = false;
    for (const k of Object.keys(asks)) delete asks[Number(k)];
    for (const k of Object.keys(notes)) delete notes[Number(k)];
    following.value = true;
    tx.value = 40;
    ty.value = 30;
};
const load = async () => {
    reset();
    state.value = null;
    loading.value = true;
    const key = srcKey();
    try {
        const st = await src.value.load().catch(() => null);
        if (key !== srcKey()) return;
        state.value = st;
        if (st?.status === 'working') schedulePoll(4000, 60);
        else if (hasPendingImage(st?.talk ?? null)) schedulePoll(10000, 30);
    } finally {
        loading.value = false;
    }
};

const start = async () => {
    if (!talk.value) {
        const key = srcKey();
        making.value = true;
        try {
            const r = await src.value.make();
            if (key !== srcKey()) return;
            state.value = { ...(state.value ?? { error: '', model_ready: true, can_draw: false }), status: 'done', talk: r.talk };
            if (hasPendingImage(r.talk)) schedulePoll(10000, 30);
        } catch {
            if (key === srcKey()) await load();
            return;
        } finally {
            making.value = false;
        }
    }
    following.value = true;
    void playFrom(0);
};
const regen = () =>
    dialog.warning({
        title: '让老师重新备课',
        content: '会重新备这节课（要调用一次大模型，大约半分钟到两分钟）。现在这一版会被替换掉。',
        positiveText: '重新备课',
        negativeText: '取消',
        onPositiveClick: async () => {
            reset();
            making.value = true;
            try {
                const r = await src.value.make(true);
                state.value = { ...(state.value ?? { error: '', model_ready: true, can_draw: false }), status: 'done', talk: r.talk };
                if (hasPendingImage(r.talk)) schedulePoll(10000, 30);
            } catch {
                await load();
            } finally {
                making.value = false;
            }
        },
    });

// ---------------------------------------------------------------- 举手
const notes = reactive<Record<number, { q: string; a: string }[]>>({});
const handQ = ref('');
const handA = ref('');
const handBusy = ref(false);
let handResume = 0;
const raiseHand = () => {
    if (!talk.value || phase.value === 'cover') return;
    handResume = phase.value === 'done' ? -1 : resumeAt();
    stopAll();
    phase.value = 'hand';
    handQ.value = '';
    handA.value = '';
};
const askTeacher = async () => {
    const q = handQ.value.trim();
    if (!q || handBusy.value) return;
    recognizer?.stop();
    handBusy.value = true;
    try {
        const f = flat.value[cur.value];
        const sec = f ? talk.value?.sections[f.sec].title : '';
        const r = await src.value.ask(q, [sec, f?.step.say].filter(Boolean).join('：'));
        handA.value = r.answer;
        (notes[cur.value] ??= []).push({ q, a: r.answer });
        stopAll();
        void narrate(r.answer, token, false);
    } catch {
        /* 错误提示由请求拦截器弹出 */
    } finally {
        handBusy.value = false;
    }
};
const closeHand = () => {
    stopAll();
    if (handResume < 0) {
        phase.value = 'done';
        return;
    }
    void playFrom(Math.min(handResume, flat.value.length - 1));
};

// ---------------------------------------------------------------- 语音识别（说一说、举手）
const listening = ref(-1);
let recognizer: Recognizer | null = null;
const listen = (n: number, lang: string, onText: (t: string) => void) => {
    if (listening.value === n) {
        recognizer?.stop();
        return;
    }
    recognizer?.abort();
    stopSpeak();
    recognizer = createRecognizer(
        {
            onText: (t) => onText(t),
            onEnd: () => (listening.value = -1),
            onError: () => (listening.value = -1),
        },
        lang,
    );
    if (!recognizer) return;
    listening.value = n;
    recognizer.start();
};
const listenSay = (n: number) => listen(n, flat.value[n]?.step.ask?.lang === 'en' ? 'en-US' : 'zh-CN', (t) => (askOf(n).heard = t));
const listenHand = () => listen(-2, 'zh-CN', (t) => (handQ.value = t));

// ---------------------------------------------------------------- 白板：跟着老师走、拖动、缩放
const viewRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLElement | null>(null);
const scale = ref(window.innerWidth < 700 ? 0.72 : 1);
const tx = ref(40);
const ty = ref(30);
const following = ref(true);
const dragging = ref(false);
const kbOpen = ref(false);

/** 把当前这一步移到白板中间（太高就让它的顶部露出来） */
const follow = (force = false, key?: string) => {
    if (!following.value && !force) return;
    const k = key ?? flat.value[cur.value]?.key;
    const canvas = canvasRef.value;
    const view = viewRef.value;
    const el = canvas?.querySelector<HTMLElement>(`[data-k="${k}"]`);
    if (!canvas || !view || !el) return;
    let x = 0;
    let y = 0;
    for (let n: HTMLElement | null = el; n && n !== canvas; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft;
        y += n.offsetTop;
    }
    const s = scale.value;
    const vw = view.clientWidth;
    const vh = view.clientHeight;
    tx.value = vw * 0.46 - (x + el.offsetWidth / 2) * s;
    ty.value = el.offsetHeight * s > vh - 60 ? 24 - y * s : vh * 0.42 - (y + el.offsetHeight / 2) * s;
};
const refollow = () => {
    following.value = true;
    follow(true, phase.value === 'done' ? 'end' : undefined);
};
const setScale = (s: number, cx: number, cy: number) => {
    const ns = Math.min(2, Math.max(0.3, s));
    tx.value = cx - (cx - tx.value) * (ns / scale.value);
    ty.value = cy - (cy - ty.value) * (ns / scale.value);
    scale.value = ns;
};
const zoomBy = (f: number) => {
    const v = viewRef.value;
    setScale(scale.value * f, (v?.clientWidth ?? 600) / 2, (v?.clientHeight ?? 400) / 2);
    if (following.value) nextTick(() => follow());
};
const pointers = new Map<number, { x: number; y: number }>();
let pinch = 0;
let dragEndAt = 0;
const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, a, .ask, .hand-note, .en-line')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
};
let moved = 0;
const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 6) return;
    // 真的拖起来了才捕获指针（只是点一下的话，点击要落到那一步上）
    if (!dragging.value) viewRef.value?.setPointerCapture?.(e.pointerId);
    dragging.value = true;
    following.value = false;
    if (pointers.size === 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = viewRef.value!.getBoundingClientRect();
        if (pinch) setScale((scale.value * d) / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        pinch = d;
        return;
    }
    tx.value += dx;
    ty.value += dy;
    p.x = e.clientX;
    p.y = e.clientY;
};
const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = 0;
    if (!pointers.size) {
        // 拖过就不算点击（不然松手会触发“从这里接着讲”）
        if (moved >= 6) dragEndAt = Date.now();
        moved = 0;
        window.setTimeout(() => (dragging.value = false), 0);
    }
};
const onWheel = (e: WheelEvent) => {
    following.value = false;
    if (e.ctrlKey || e.metaKey) {
        const r = viewRef.value!.getBoundingClientRect();
        setScale(scale.value * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
        return;
    }
    dragging.value = true;
    tx.value -= e.deltaX;
    ty.value -= e.deltaY;
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => (dragging.value = false), 120);
};
let wheelTimer: number | undefined;

// 空格：播放 / 暂停
const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, textarea, button, [contenteditable]')) return;
    if (!canToggle.value) return;
    e.preventDefault();
    togglePlay();
};
watch([() => talk.value?.built_on, teacherVoice, muted], () => warmLesson());

// 换课就重新读讲稿（放在最后：load 里用到的状态都要先声明好）
watch(() => srcKey(), load, { immediate: true });
watch(talk, (t) => emit('talk', t), { immediate: true });
watch(phase, (p) => p === 'done' && emit('finished'));

let ro: ResizeObserver | null = null;
onMounted(() => {
    window.addEventListener('keydown', onKey);
    // 白板大小变了（全屏、旋转平板）：重新对准
    if (viewRef.value && 'ResizeObserver' in window) {
        ro = new ResizeObserver(() => following.value && phase.value !== 'cover' && follow(false, phase.value === 'done' ? 'end' : undefined));
        ro.observe(viewRef.value);
    }
});
onBeforeUnmount(() => {
    stopAll();
    stopPoll();
    ro?.disconnect();
    window.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
/* 白板的配色：样式里的颜色都写成 var(--tk-xxx, 原来的颜色)，板书组件 TalkItem / TalkFigure / TalkChars 也一样。
   默认不定义这些变量，就是课本原来的米色白板；theme="dark" 定义一套深空配色（星辰学院，和探索舱一个风格，强调色跟着课程颜色 --c） */
.talk.dark {
    /* 按钮、输入框没写颜色的地方，用浏览器的深色默认色（浅色字） */
    color-scheme: dark;
    --tk-ink: #f1f5f9;
    --tk-ink-2: #cbd5e1;
    --tk-muted: #94a3b8;
    --tk-red: #fb7185;
    --tk-red-strong: #fda4af;
    --tk-red-soft: rgba(251, 113, 133, 0.12);
    --tk-red-line: rgba(251, 113, 133, 0.4);
    --tk-blue: #7dd3fc;
    --tk-blue-strong: #bae6fd;
    --tk-blue-soft: rgba(125, 211, 252, 0.1);
    --tk-blue-line: rgba(125, 211, 252, 0.35);
    --tk-green: #6ee7b7;
    --tk-green-strong: #a7f3d0;
    --tk-green-soft: rgba(52, 211, 153, 0.12);
    --tk-green-line: rgba(52, 211, 153, 0.4);
    --tk-purple: #c4b5fd;
    --tk-purple-line: rgba(196, 181, 253, 0.4);
    --tk-accent: var(--c, #f59e0b);
    --tk-accent-strong: color-mix(in srgb, var(--c, #f59e0b) 70%, #fff);
    --tk-accent-soft: color-mix(in srgb, var(--c, #f59e0b) 12%, transparent);
    --tk-accent-line: color-mix(in srgb, var(--c, #f59e0b) 45%, transparent);
    --tk-board: #0c1236;
    --tk-paper: #141b45;
    --tk-paper-2: rgba(248, 250, 252, 0.06);
    --tk-line: rgba(248, 250, 252, 0.14);
    --tk-frame: color-mix(in srgb, var(--c, #f59e0b) 35%, rgba(248, 250, 252, 0.1));
    --tk-on-accent: #0b1036;
    --tk-shade: rgba(0, 0, 0, 0.35);
    --tk-hi: color-mix(in srgb, var(--c, #f59e0b) 45%, transparent);
    --tk-hi-soft: color-mix(in srgb, var(--c, #f59e0b) 14%, transparent);
    --tk-board-glass: rgba(12, 18, 54, 0.7);
    --tk-blue-a18: rgba(125, 211, 252, 0.2);
    --tk-blue-a70: rgba(125, 211, 252, 0.7);
    --tk-blue-a28: rgba(125, 211, 252, 0.3);
    --tk-blue-a08: rgba(125, 211, 252, 0.08);
    --tk-accent-a55: color-mix(in srgb, var(--c, #f59e0b) 55%, transparent);
    --tk-accent-a30: color-mix(in srgb, var(--c, #f59e0b) 30%, transparent);
    --tk-pen-0: #7dd3fc;
    --tk-pen-1: #fb7185;
    --tk-pen-2: #6ee7b7;
    --tk-pen-3: #c4b5fd;
    --tk-pen-4: #fcd34d;
    --tk-pen-5: #f1f5f9;
}
.talk {
    display: flex;
    flex-direction: column;
    /* 页面上方还有书架、标签：让底部的播放按钮在一屏里看得到 */
    height: min(calc(100vh - 300px), 820px);
    min-height: 460px;
    border: 1px solid var(--tk-frame, var(--sb-border));
    border-radius: var(--sb-radius-lg, 14px);
    overflow: hidden;
    background: var(--tk-board, #fffdf6);
    color: var(--tk-ink, inherit);
}
.muted {
    color: var(--tk-muted, #8a8270);
}
.small {
    font-size: 12px;
}

/* 顶栏 */
.bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px 14px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border-bottom: 1px solid var(--tk-paper-2, #efe8d6);
    background: var(--tk-board, #fffaf0);
}
.bar-title {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
    flex: 1 1 260px;
}
.bar-title b {
    font-size: 15px;
    white-space: nowrap;
}
.goal {
    color: var(--tk-muted, #8a8270);
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.bar-tools {
    display: flex;
    align-items: center;
    gap: 6px;
}
.seg {
    display: inline-flex;
    padding: 2px;
    border-radius: 999px;
    background: var(--tk-paper-2, #f2ecdc);
}
.seg button {
    padding: 4px 12px;
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--tk-ink-2, #6b6352);
    font-size: 13px;
    cursor: pointer;
}
.seg button.on {
    background: var(--tk-paper, #fff);
    color: var(--tk-ink, #2b2b2b);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}
.tool {
    padding: 5px 10px;
    border: 1px solid var(--tk-line, #e6dcc4);
    border-radius: 999px;
    background: var(--tk-paper, #fff);
    color: var(--tk-ink-2, #4a4436);
    font-size: 13px;
    cursor: pointer;
}
.tool:disabled {
    opacity: 0.5;
    cursor: default;
}
.tool.on {
    border-color: var(--tk-accent, var(--sb-primary, #f08c2e));
    color: var(--tk-accent-strong, var(--sb-primary-strong, #c76b12));
}

/* 白板 */
.view {
    position: relative;
    flex: 1;
    overflow: hidden;
    touch-action: none;
    cursor: grab;
    background-color: var(--tk-board, #fffdf6);
    background-image: radial-gradient(var(--tk-line, #e7dfca) 1.1px, transparent 1.2px);
    background-size: 22px 22px;
}
.view:active {
    cursor: grabbing;
}
.canvas {
    position: absolute;
    left: 0;
    top: 0;
    display: flex;
    align-items: flex-start;
    gap: 70px;
    padding: 40px 60px 120px;
    transform-origin: 0 0;
    will-change: transform;
}
.canvas.glide {
    transition: transform 0.7s cubic-bezier(0.22, 0.8, 0.3, 1);
}
.col {
    flex: 0 0 auto;
    width: 440px;
    display: grid;
    gap: 14px;
}
.col-title {
    margin: 0 0 4px;
    font-family: var(--talk-font);
    font-size: 22px;
    font-weight: 700;
    color: var(--tk-ink, #2b2b2b);
    background: linear-gradient(transparent 70%, var(--tk-blue-a18, rgba(47, 111, 214, 0.18)) 70%) no-repeat left bottom / 100% 100%;
    justify-self: start;
    padding: 0 4px;
    animation: fade 0.6s ease-out;
}
.step {
    display: grid;
    gap: 10px;
    justify-items: start;
    padding: 10px 12px;
    border-radius: 12px;
    transition: background 0.4s;
}
.step.cur {
    background: var(--tk-hi-soft, rgba(255, 224, 140, 0.22));
    box-shadow: inset 3px 0 0 var(--tk-accent-a55, rgba(240, 160, 40, 0.55));
}
.step.jumpable {
    cursor: pointer;
}
.step.jumpable:hover {
    background: rgba(0, 0, 0, 0.025);
}
.el {
    max-width: 100%;
}
.page-link {
    padding: 2px 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--tk-muted, #8a8270);
    font-size: 12px;
    cursor: pointer;
}
.page-link:hover {
    background: rgba(0, 0, 0, 0.05);
    color: var(--tk-ink-2, #4a4436);
}
@keyframes fade {
    from {
        opacity: 0;
    }
}

/* 提问卡 */
.ask {
    display: grid;
    gap: 8px;
    width: 100%;
    padding: 12px 14px;
    border: 2px solid var(--tk-accent-line, #f0c674);
    border-radius: 14px;
    background: var(--tk-accent-soft, #fffbea);
    cursor: default;
    animation: fade 0.4s ease-out;
}
.ask-q {
    font-family: var(--talk-font);
    font-size: 18px;
    color: var(--tk-ink, #2b2b2b);
}
.opts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.opt {
    padding: 6px 14px;
    border: 2px solid var(--tk-line, #e2d6b4);
    border-radius: 10px;
    background: var(--tk-paper, #fff);
    font-family: var(--talk-font);
    font-size: 17px;
    cursor: pointer;
}
.opt:not(:disabled):hover {
    border-color: var(--tk-accent, #f0a028);
}
.opt.right {
    border-color: var(--tk-green, #2a9d6f);
    background: var(--tk-green-soft, #e8f7ef);
    color: var(--tk-green-strong, #1d7a55);
}
.opt.wrong {
    border-color: var(--tk-red, #e0533d);
    background: var(--tk-red-soft, #fdeceb);
    color: var(--tk-red-strong, #b4402f);
    text-decoration: line-through;
}
.opt:disabled {
    cursor: default;
}
.fill,
.say {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}
.fill input,
.say input {
    flex: 1 1 140px;
    min-width: 0;
    padding: 6px 10px;
    border: 2px solid var(--tk-line, #e2d6b4);
    border-radius: 10px;
    background: var(--tk-paper, #fff);
    font-family: var(--talk-font);
    font-size: 17px;
}
.mic {
    padding: 6px 12px;
    border: 2px solid var(--tk-blue-line, #9bb8e6);
    border-radius: 999px;
    background: var(--tk-paper, #fff);
    color: var(--tk-blue, #2f6fd6);
    font-size: 14px;
    cursor: pointer;
}
.mic.on {
    background: var(--tk-blue, #2f6fd6);
    color: var(--tk-on-accent, #fff);
    animation: pulse 1.2s infinite;
}
@keyframes pulse {
    50% {
        box-shadow: 0 0 0 6px var(--tk-blue-a18, rgba(47, 111, 214, 0.18));
    }
}
.think {
    font-family: var(--talk-font);
    color: var(--tk-accent-strong, #b07a10);
    animation: pulse-t 1.2s infinite;
}
@keyframes pulse-t {
    50% {
        opacity: 0.4;
    }
}
.think .count {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    margin-left: 4px;
    border-radius: 50%;
    background: var(--tk-accent, #f0a028);
    color: var(--tk-on-accent, #fff);
    font-size: 15px;
}
.check {
    display: grid;
    gap: 8px;
    width: 100%;
    padding: 12px 14px;
    border: 2px dashed var(--tk-blue-line, #9bb8e6);
    border-radius: 14px;
    background: var(--tk-blue-soft, #f3f7ff);
    font-family: var(--talk-font);
    font-size: 17px;
    cursor: default;
}
.check-btns {
    display: flex;
    gap: 8px;
    align-items: center;
}
.turn-hint {
    display: inline-block;
    margin-right: 8px;
    padding: 1px 10px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: var(--tk-on-accent, #fff);
    background: var(--tk-blue, #2f6fd6);
}
.turn-hint.lecture {
    background: var(--tk-accent, #f0a028);
}
.res {
    display: grid;
    gap: 2px;
    font-size: 14px;
    color: var(--tk-ink-2, #4a4436);
}
.res b {
    font-size: 15px;
}
.res.right b,
.res.said b {
    color: var(--tk-green-strong, #1d7a55);
}
.res.wrong {
    color: var(--tk-red-strong, #b4402f);
}
.sample {
    color: var(--tk-blue, #2f6fd6);
}
.match {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 2px 0;
    font-family: 'Segoe Print', 'Comic Sans MS', var(--talk-font);
    font-size: 15px;
}
.match span {
    padding: 0 4px;
    border-radius: 4px;
    color: var(--tk-muted, #9a8f74);
    background: var(--tk-paper-2, #f3efe4);
}
.match span.ok {
    color: var(--tk-green-strong, #1d7a55);
    background: var(--tk-green-soft, #e8f7ef);
}
.go {
    justify-self: start;
    padding: 7px 18px;
    border: 0;
    border-radius: 999px;
    background: var(--tk-accent, var(--sb-primary, #f08c2e));
    color: var(--tk-on-accent, #fff);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
}
.go.small {
    padding: 6px 14px;
}
.go:disabled {
    opacity: 0.5;
    cursor: default;
}
.skip {
    justify-self: start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--tk-muted, #8a8270);
    font-size: 12px;
    text-decoration: underline;
    cursor: pointer;
}
.hand-note {
    width: 100%;
    padding: 10px 12px;
    border-radius: 4px 14px 14px 14px;
    background: var(--tk-blue-soft, #eaf2ff);
    transform: rotate(-0.6deg);
    cursor: default;
}
.hq {
    font-size: 13px;
    color: var(--tk-ink-2, #4a5a7a);
}
.ha {
    margin-top: 4px;
    font-family: var(--talk-font);
    font-size: 16px;
    color: var(--tk-blue-strong, #1f3f8a);
}

/* 讲完了 */
.end {
    width: 380px;
}
.end-points {
    display: grid;
    gap: 8px;
    margin: 0;
    padding-left: 20px;
    font-family: var(--talk-font);
    font-size: 16px;
}
.end-points li span {
    display: block;
    color: var(--tk-muted, #666);
    font-size: 14px;
}
.end-btns {
    display: flex;
    gap: 10px;
    margin-top: 8px;
}

/* 封面 */
.cover {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--tk-board-glass, rgba(255, 253, 246, 0.6));
    cursor: default;
}
.cover-card {
    display: grid;
    justify-items: center;
    gap: 10px;
    max-width: 440px;
    padding: 28px 32px;
    border: 1px solid var(--tk-paper-2, #efe5cc);
    border-radius: 20px;
    background: var(--tk-paper, #fff);
    text-align: center;
    box-shadow: 0 10px 30px var(--tk-shade, rgba(120, 90, 30, 0.08));
}
.cover-icon {
    font-size: 40px;
}
.cover-card h2 {
    margin: 0;
    font-family: var(--talk-font);
    font-size: 26px;
}
.cover-card p {
    margin: 0;
    line-height: 1.7;
}
.mode-tip {
    font-size: 13px;
}
.err {
    color: var(--tk-red-strong, #b4402f);
    font-size: 13px;
}
.start {
    padding: 10px 30px;
    border: 0;
    border-radius: 999px;
    background: var(--tk-accent, var(--sb-primary, #f08c2e));
    color: var(--tk-on-accent, #fff);
    font-size: 17px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 4px 12px var(--tk-accent-a30, rgba(240, 140, 46, 0.3));
}
.follow {
    position: absolute;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    padding: 6px 14px;
    border: 1px solid var(--tk-line, #e6dcc4);
    border-radius: 999px;
    background: var(--tk-paper, #fff);
    font-size: 13px;
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}
.zoom {
    position: absolute;
    left: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--tk-line, #e6dcc4);
    border-radius: 999px;
    background: var(--tk-paper, #fff);
    font-size: 12px;
    color: var(--tk-ink-2, #6b6352);
}
.zoom button {
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: 50%;
    background: none;
    font-size: 15px;
    cursor: pointer;
}
.zoom span {
    min-width: 40px;
    text-align: center;
}

/* 要点 */
.kb {
    position: absolute;
    top: 10px;
    right: 10px;
    bottom: 10px;
    width: min(320px, calc(100% - 20px));
    overflow: auto;
    padding: 14px 16px;
    border: 1px solid var(--tk-paper-2, #efe5cc);
    border-radius: 14px;
    background: var(--tk-paper, #fff);
    box-shadow: -6px 0 20px var(--tk-shade, rgba(120, 90, 30, 0.08));
    cursor: default;
}
.kb-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
}
.x {
    border: 0;
    background: none;
    cursor: pointer;
    color: var(--tk-muted, #8a8270);
}
.kb-list {
    display: grid;
    gap: 10px;
    margin: 0;
    padding-left: 20px;
    font-size: 14px;
}
.kb-list li span {
    display: block;
    color: var(--tk-muted, #666);
    font-size: 13px;
    line-height: 1.6;
}
.kb-list.warn {
    color: var(--tk-accent-strong, #8a4b12);
}
.kb-sub {
    margin: 14px 0 6px;
    font-weight: 600;
    font-size: 14px;
}
.side-enter-active,
.side-leave-active {
    transition:
        transform 0.25s ease,
        opacity 0.25s ease;
}
.side-enter-from,
.side-leave-to {
    transform: translateX(30px);
    opacity: 0;
}

/* 举手 */
.hand-panel {
    position: absolute;
    right: 14px;
    bottom: 14px;
    width: min(380px, calc(100% - 28px));
    display: grid;
    gap: 10px;
    padding: 14px;
    border: 1px solid var(--tk-blue-line, #d6e2f5);
    border-radius: 16px;
    background: var(--tk-paper, #fff);
    box-shadow: 0 8px 28px rgba(30, 60, 120, 0.14);
    cursor: default;
}
.hand-head {
    font-weight: 600;
}
.hand-input {
    display: flex;
    gap: 8px;
    align-items: flex-start;
}
.hand-input textarea {
    flex: 1;
    resize: none;
    padding: 8px 10px;
    border: 2px solid var(--tk-blue-line, #d6e2f5);
    border-radius: 10px;
    font: inherit;
    font-size: 15px;
}
.hand-a {
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--tk-blue-soft, #eaf2ff);
    font-family: var(--talk-font);
    font-size: 16px;
    color: var(--tk-blue-strong, #1f3f8a);
    line-height: 1.6;
}
.hand-btns {
    display: flex;
    gap: 8px;
    align-items: center;
}

/* 字幕 + 控制 */
.ctrl {
    display: grid;
    gap: 6px;
    padding: 8px 12px 10px;
    border-top: 1px solid var(--tk-paper-2, #efe8d6);
    background: var(--tk-board, #fffaf0);
}
.caption {
    min-height: 22px;
    text-align: center;
    font-size: 14px;
    color: var(--tk-ink-2, #4a4436);
    line-height: 1.6;
}
.ctrl-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}
.prog {
    min-width: 90px;
    padding-right: 70px;
    text-align: right;
    font-size: 12px;
    color: var(--tk-muted, #8a8270);
    font-variant-numeric: tabular-nums;
}
.ctrl-mid {
    display: flex;
    align-items: center;
    gap: 10px;
}
.round {
    width: 36px;
    height: 36px;
    border: 1px solid var(--tk-line, #e6dcc4);
    border-radius: 50%;
    background: var(--tk-paper, #fff);
    font-size: 14px;
    cursor: pointer;
}
.round.big {
    width: 46px;
    height: 46px;
    border: 0;
    background: var(--tk-accent, var(--sb-primary, #f08c2e));
    color: var(--tk-on-accent, #fff);
    font-size: 18px;
}
.round:disabled {
    opacity: 0.45;
    cursor: default;
}
.hand-btn {
    padding: 7px 14px;
    border: 1px solid var(--tk-blue-line, #d6e2f5);
    border-radius: 999px;
    background: var(--tk-paper, #fff);
    color: var(--tk-blue, #2f6fd6);
    font-size: 14px;
    cursor: pointer;
}
.hand-btn:disabled {
    opacity: 0.5;
    cursor: default;
}
@media (max-width: 640px) {
    .bar-title {
        flex-basis: 100%;
    }
    .col {
        width: 360px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .canvas.glide {
        transition: none;
    }
}
</style>
