<template>
    <div class="words-page">
        <div v-if="!family.currentId" class="card empty">请先在顶部选择一个孩子</div>
        <template v-else>
            <div class="hero">
                <div>
                    <span class="eyebrow">SMALL WORDS, BIG PROGRESS</span>
                    <h1>今天的生词，明天的老朋友。</h1>
                    <div class="muted">每一次标记，都是发现可以进步的地方。答对一轮隔几天再见，五轮都过就记牢了。</div>
                </div>
                <n-button type="primary" size="large" round :disabled="!stats.due" @click="startReview">↻ 开始复习 <span class="due-badge">{{ stats.due }}</span></n-button>
            </div>

            <div class="card stats">
                <div class="stat">
                    <span class="muted">已积累单词</span>
                    <b>{{ stats.total }}<small>个</small></b>
                </div>
                <div class="stat">
                    <span class="muted">今天待复习</span>
                    <b>{{ stats.due }}<small>个</small></b>
                </div>
                <div class="stat">
                    <span class="muted">已完成五轮巩固</span>
                    <b>{{ stats.mastered }}<small>个</small></b>
                </div>
            </div>

            <!-- 词库：采集的常用词表，一组一组加进来 -->
            <div class="card bank">
                <button type="button" class="bank-head" :aria-expanded="bankOpen" @click="toggleBank">
                    <b>📚 词库</b>
                    <span class="muted">英语里最常用的 300 多个词（Dolch 高频词表），一次加几个进来慢慢复习</span>
                    <span class="spacer" />
                    <span class="muted">{{ bankOpen ? '收起 ▲' : '展开 ▼' }}</span>
                </button>
                <n-spin v-if="bankOpen" :show="bankLoading">
                    <div v-for="l in bank" :key="l.key" class="bank-list">
                        <div class="bank-title">
                            <b>{{ l.title }}</b>
                            <span class="muted">已加入 {{ l.added }} / {{ l.total }}</span>
                            <span class="spacer" />
                            <n-button v-if="l.added < l.total" size="small" round type="primary" secondary :loading="adding === l.key" @click="addWords(l.key)">＋ 加 {{ Math.min(10, l.total - l.added) }} 个</n-button>
                            <span v-else class="muted">全部加入了 🎉</span>
                        </div>
                        <div class="chips">
                            <button v-for="w in l.words" :key="w.word" type="button" class="chip en" :class="{ in: w.added }" :title="[w.phonetic, w.zh].filter(Boolean).join(' ')" @click="say(w.word)">{{ w.word }}</button>
                        </div>
                    </div>
                </n-spin>
            </div>

            <div class="bar">
                <div class="filters" role="tablist">
                    <button v-for="f in FILTERS" :key="f.value" type="button" role="tab" class="filter" :class="{ on: filter === f.value }" :aria-selected="filter === f.value" @click="setFilter(f.value)">{{ f.label }}</button>
                </div>
                <n-input v-model:value="keyword" clearable placeholder="搜一搜单词或笔记" style="width: 220px" @update:value="load" />
            </div>

            <n-spin :show="loading">
                <div class="grid">
                    <div v-for="w in list" :key="w.id" class="word-card" :class="{ due: isDue(w), done: w.stage >= REVIEW_ROUNDS }">
                        <div class="wc-top">
                            <span class="mark-tag" :class="w.stage >= REVIEW_ROUNDS ? 'mastered' : w.mark">{{ w.stage >= REVIEW_ROUNDS ? '已巩固' : WORD_MARKS[w.mark].label }}</span>
                            <span v-if="isDue(w)" class="due-tag">今天复习</span>
                            <span class="spacer" />
                            <button type="button" class="icon" aria-label="听发音" @click="say(w.word)">🔊</button>
                            <button type="button" class="icon del" aria-label="移出我的单词" @click="remove(w)">✕</button>
                        </div>
                        <div class="wc-word en">{{ w.word }}</div>
                        <div class="muted">{{ w.phonetic }}</div>
                        <div class="wc-zh">{{ w.zh }}</div>
                        <div v-if="w.sentence" class="wc-sentence en">{{ w.sentence }}</div>
                        <div class="rounds" :title="`已完成 ${w.stage} / ${REVIEW_ROUNDS} 轮`">
                            <i v-for="n in REVIEW_ROUNDS" :key="n" :class="{ lit: n <= w.stage }" />
                            <span class="muted">{{ w.stage >= REVIEW_ROUNDS ? '五轮都过啦' : isDue(w) ? `第 ${w.stage + 1} 轮` : `${md(w.next_review)} 复习` }}</span>
                        </div>
                        <div class="note">
                            <n-input v-if="editing === w.id" v-model:value="noteText" size="small" :maxlength="100" placeholder="自己的记忆小提示" autofocus @blur="saveNote(w)" @keydown.enter="saveNote(w)" />
                            <button v-else type="button" class="note-btn" @click="editNote(w)">✏️ {{ w.note || '添加一个自己的记忆小提示' }}</button>
                        </div>
                    </div>
                </div>
                <n-empty v-if="!list.length && !loading" :description="filter === 'all' && !keyword ? '还没有生词。去「英语精读」里，把不会的词标记一下吧' : '没有符合条件的单词'" style="padding: 40px 0">
                    <template v-if="filter === 'all' && !keyword" #extra>
                        <n-button round @click="router.push('/english/read')">去精读</n-button>
                    </template>
                </n-empty>
            </n-spin>
        </template>

        <!-- 复习 -->
        <n-modal v-model:show="reviewShow" :mask-closable="false" :close-on-esc="false">
            <div class="review">
                <div class="rv-top">
                    <b>↻ 复习生词</b>
                    <span class="muted">{{ finished ? '复习完成' : `${idx + 1} / ${queue.length}` }}</span>
                    <span class="spacer" />
                    <n-button quaternary circle aria-label="退出复习" @click="closeReview">✕</n-button>
                </div>
                <n-progress type="line" :percentage="Math.round((answers.length / Math.max(1, queue.length)) * 100)" :show-indicator="false" :height="6" color="var(--sb-primary)" rail-color="var(--sb-primary-soft)" />

                <template v-if="!finished && cur">
                    <div class="rv-card">
                        <span class="mark-tag" :class="cur.mark">{{ WORD_MARKS[cur.mark].label }} · 第 {{ cur.stage + 1 }} 轮</span>
                        <div class="rv-word en">{{ cur.word }}</div>
                        <div class="muted">{{ cur.phonetic }}</div>
                        <button type="button" class="big-say" aria-label="听发音" @click="say(cur.word)">🔊</button>

                        <!-- 读音：跟读打分 -->
                        <div v-if="cur.mark !== 'meaning'" class="rv-read">
                            <n-button round :type="listening ? 'error' : 'primary'" :disabled="leading" @click="toggleListen">{{ listening ? '⏹ 读完了' : leading ? '🔊 听我读…' : tapToListen && readyFor === cur.word ? '🎙 开始读' : '🎙 跟我读' }}</n-button>
                            <span v-if="readScore !== null" class="read-score" :class="{ good: readScore >= 70 }">{{ readScore >= 70 ? `👍 读得很好（${readScore}）` : `💪 再试一次（${readScore}）` }}</span>
                            <span v-else-if="!canRecognize" class="muted">浏览器不支持语音识别，可以读给爸爸妈妈听</span>
                        </div>

                        <!-- 意思：先想再看 -->
                        <div v-if="!shown" class="rv-think">
                            <span class="muted">{{ cur.mark === 'sound' ? '读完了吗？看看意思和例句' : '先想一想它是什么意思' }}</span>
                            <n-button round @click="shown = true">看答案</n-button>
                        </div>
                        <div v-else class="rv-answer">
                            <div class="rv-zh">{{ cur.zh }}</div>
                            <div v-if="cur.sentence" class="wc-sentence en">{{ cur.sentence }}</div>
                            <div v-if="cur.note" class="muted">✏️ {{ cur.note }}</div>
                        </div>
                    </div>
                    <div class="rv-btns">
                        <n-button size="large" round :disabled="!shown" @click="answer(false)">😅 还不熟</n-button>
                        <n-button size="large" round type="primary" :disabled="!shown" @click="answer(true)">😄 记住了</n-button>
                    </div>
                </template>

                <div v-else class="rv-done">
                    <span class="done-emoji">🎉</span>
                    <b>复习完成！</b>
                    <span>记住了 {{ answers.filter((a) => a.ok).length }} 个，还不熟的 {{ answers.filter((a) => !a.ok).length }} 个明天再见</span>
                    <span v-if="result?.mastered" class="muted">有 {{ result.mastered }} 个单词完成了五轮巩固 🏅</span>
                    <span v-if="result?.points" class="points">+{{ result.points }} ⭐</span>
                    <n-button type="primary" round @click="closeReview">好的</n-button>
                </div>
            </div>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDialog, useMessage } from 'naive-ui';
import { addFromWordList, listWordLists, listWords, removeWord, reviewWords, saveWordNote, type WordItem, type WordListItem, type WordStats } from '@/api/english';
import { useCurrentChild } from '@/utils/child';
import { md, ymd } from '@/utils/study';
import { REVIEW_ROUNDS, WORD_MARKS } from '@/utils/english';
import { canRecognize, createRecognizer, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { compareRead } from '@/utils/practice';
import { celebrate } from '@/utils/celebrate';

const route = useRoute();
const router = useRouter();
const message = useMessage();
const dialog = useDialog();
// 别的朗读（大喇叭、换词自动读）会打断“跟我读”：打断就等于取消跟读，不能读完接着开麦
const say = (w: string) => {
    cancelLead();
    speak(w, { lang: 'en-US', rate: 0.85 });
};

const FILTERS = [
    { label: '全部', value: 'all' },
    { label: '待复习', value: 'due' },
    { label: '不懂意思', value: 'meaning' },
    { label: '不会读', value: 'sound' },
    { label: '都不会', value: 'both' },
    { label: '已巩固', value: 'mastered' },
];
const filter = ref('all');
const keyword = ref('');
const list = ref<WordItem[]>([]);
const stats = ref<WordStats>({ total: 0, due: 0, mastered: 0 });
const loading = ref(false);
const today = ymd();
const isDue = (w: WordItem) => w.stage < REVIEW_ROUNDS && !!w.next_review && w.next_review <= today;

const load = async () => {
    if (!family.currentId) return;
    loading.value = true;
    try {
        const r = await listWords({ child_id: family.currentId, filter: filter.value, keyword: keyword.value.trim() || undefined });
        list.value = r.list;
        stats.value = r.stats;
    } finally {
        loading.value = false;
    }
};
// 词库
const bank = ref<WordListItem[]>([]);
const bankOpen = ref(false);
const bankLoading = ref(false);
const adding = ref('');
const loadBank = async () => {
    if (!family.currentId) return;
    bankLoading.value = true;
    try {
        bank.value = await listWordLists(family.currentId);
    } finally {
        bankLoading.value = false;
    }
};
const toggleBank = () => {
    bankOpen.value = !bankOpen.value;
    if (bankOpen.value) loadBank();
};
const addWords = async (key: string) => {
    adding.value = key;
    try {
        const r = await addFromWordList({ child_id: family.currentId, key, count: 10 });
        message.success(`加了 ${r.added} 个新单词，今天就可以复习`);
        await Promise.all([loadBank(), load()]);
    } finally {
        adding.value = '';
    }
};
const setFilter = (v: string) => {
    filter.value = v;
    load();
};
const { family } = useCurrentChild(async () => {
    await load();
    // 从学习空间点“复习生词”进来时直接开始
    if (route.query.review && stats.value.due) startReview();
});

const editing = ref(0);
const noteText = ref('');
const editNote = (w: WordItem) => {
    editing.value = w.id;
    noteText.value = w.note;
};
const saveNote = async (w: WordItem) => {
    if (editing.value !== w.id) return;
    editing.value = 0;
    if (noteText.value.trim() === w.note) return;
    await saveWordNote(w.id, noteText.value.trim());
    w.note = noteText.value.trim();
};
const remove = (w: WordItem) =>
    dialog.warning({
        title: '移出我的单词',
        content: `「${w.word}」已经会了吗？移出后不再提醒复习。`,
        positiveText: '移出',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeWord(w.id);
            load();
        },
    });

// ---------------------------------------------------------------- 复习
const reviewShow = ref(false);
const queue = ref<WordItem[]>([]);
const idx = ref(0);
const shown = ref(false);
const answers = ref<{ id: number; ok: boolean }[]>([]);
const finished = ref(false);
const result = ref<{ advanced: number; mastered: number; points: number } | null>(null);
const cur = computed(() => queue.value[idx.value]);
const readScore = ref<number | null>(null);

const startReview = async () => {
    const r = await listWords({ child_id: family.currentId, filter: 'due' });
    if (!r.list.length) return message.info('今天没有要复习的单词');
    queue.value = r.list;
    idx.value = 0;
    answers.value = [];
    finished.value = false;
    result.value = null;
    reviewShow.value = true;
    prepare();
};
const prepare = () => {
    shown.value = false;
    readScore.value = null;
    stopListen(); // 换词了：上一个词的“跟我读”不再接着听
    // 不会读的词先读给孩子听
    if (cur.value && cur.value.mark !== 'meaning') window.setTimeout(() => cur.value && say(cur.value.word), 300);
};
const answer = async (ok: boolean) => {
    answers.value.push({ id: cur.value.id, ok });
    if (idx.value + 1 < queue.value.length) {
        idx.value++;
        prepare();
        return;
    }
    result.value = await reviewWords(family.currentId, answers.value);
    finished.value = true;
    if (result.value.advanced) celebrate(result.value.mastered ? 'confetti' : 'star');
    load();
};
const closeReview = async () => {
    stopListen();
    stopSpeak();
    // 中途退出：已经答过的也提交
    if (!finished.value && answers.value.length) {
        await reviewWords(family.currentId, answers.value);
        load();
    }
    reviewShow.value = false;
};

// 跟读
const listening = ref(false);
let rec: Recognizer | null = null;
let heard = '';
/** 跟我读：先把单词读给孩子听，读完再开始听孩子读（同时录音和放声音在 iPad 上会互相打断） */
const leading = ref(false);
let leadSeq = 0;
let leadTimer = 0;
/**
 * iPad 上读完以后自己开麦，不在孩子的点击里，Safari 可能不让：那就改成读完让孩子再点一下“🎙 开始读”，
 * 记住以后（这次打开页面里）都这样
 */
const tapToListen = ref(false);
const cancelLead = () => {
    leadSeq++;
    leading.value = false;
    window.clearTimeout(leadTimer);
};
const toggleListen = () => {
    if (listening.value) {
        rec?.stop();
        return;
    }
    const word = cur.value.word;
    // 已经听过一遍、等着孩子点“开始读”：这一下就是开麦
    if (tapToListen.value && readyFor.value === word) return startListen(word, true);
    cancelLead();
    const my = leadSeq;
    leading.value = true;
    const done = () => {
        if (my !== leadSeq) return;
        cancelLead();
        // 不支持语音识别：读给孩子听就够了，让孩子跟着读给爸爸妈妈听
        if (!canRecognize || cur.value?.word !== word) return;
        if (tapToListen.value) readyFor.value = word;
        else startListen(word, false);
    };
    speak(word, { lang: 'en-US', rate: 0.85, onEnd: done });
    // Safari 偶尔不报读完：按单词长短等一会儿就当读完了，按钮别一直灰着
    leadTimer = window.setTimeout(done, Math.max(2500, word.length * 300));
};
/** 听过一遍、等着点“开始读”的那个词 */
const readyFor = ref('');
const startListen = (word: string, tapped: boolean) => {
    readyFor.value = '';
    heard = '';
    const me = createRecognizer(
        {
            onText: (t) => rec === me && (heard = t),
            onEnd: () => {
                // 已经换词 / 停掉了（abort 也会回调这里）：旧词的分数别写到新词上
                if (rec !== me) return;
                rec = null;
                listening.value = false;
                if (heard) readScore.value = compareRead(word, heard, 'en-US').score;
            },
            onError: (msg) => {
                if (rec !== me) return;
                listening.value = false;
                // 自己开麦被拦了：改成孩子点一下再开
                if (!tapped && !tapToListen.value) {
                    tapToListen.value = true;
                    readyFor.value = word;
                    return message.info('听完了，点「🎙 开始读」跟着读一遍');
                }
                message.warning(msg);
            },
        },
        'en-US',
    );
    rec = me;
    if (!me) return;
    listening.value = true;
    me.start();
};
const stopListen = () => {
    cancelLead();
    readyFor.value = '';
    heard = '';
    const r = rec;
    rec = null;
    r?.abort();
    listening.value = false;
};
onBeforeUnmount(() => {
    stopListen();
    stopSpeak();
});
</script>

<style scoped>
.words-page {
    display: grid;
    gap: 16px;
}
.card {
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: var(--sb-radius-lg);
    padding: 18px 20px;
}
.empty {
    text-align: center;
    color: var(--sb-text-3);
}
.en {
    font-family: var(--sb-font-en);
}
.hero {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    flex-wrap: wrap;
    padding: 8px 4px 0;
}
.eyebrow {
    font-size: 11px;
    letter-spacing: 2px;
    color: var(--sb-text-3);
}
.hero h1 {
    margin: 6px 0;
    font-size: 26px;
}
.due-badge {
    margin-left: 6px;
    background: rgba(255, 255, 255, 0.25);
    border-radius: 8px;
    padding: 0 7px;
}
.stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
}
.stat {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 4px 16px;
}
.stat + .stat {
    border-left: 1px solid var(--sb-border);
}
.stat b {
    font-size: 32px;
    font-weight: 500;
    color: var(--sb-accent);
    font-family: var(--sb-font-en);
}
.stat small {
    font-size: 13px;
    margin-left: 2px;
    color: var(--sb-text-3);
}
.bar {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}
.filters {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
.filter {
    border: none;
    background: none;
    border-radius: 10px;
    padding: 6px 12px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text-2);
}
.filter.on {
    background: var(--sb-accent-soft);
    color: var(--sb-accent);
    font-weight: 600;
}
.filter:focus-visible {
    outline: 3px solid var(--sb-primary-border);
}
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 14px;
}
.word-card {
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: var(--sb-radius-lg);
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.word-card.due {
    border-color: var(--sb-primary-border);
}
.word-card.done {
    opacity: 0.8;
}
.wc-top {
    display: flex;
    align-items: center;
    gap: 6px;
}
.spacer {
    flex: 1;
}
.mark-tag {
    font-size: 12px;
    border-radius: 6px;
    padding: 2px 8px;
}
.mark-tag.meaning {
    background: #fff9db;
    color: #a6802b;
}
.mark-tag.sound {
    background: #e7f5ff;
    color: #1864ab;
}
.mark-tag.both {
    background: #fff0f0;
    color: #c92a2a;
}
.mark-tag.mastered {
    background: var(--sb-accent-soft);
    color: var(--sb-accent);
}
.due-tag {
    font-size: 12px;
    color: var(--sb-primary-strong);
}
.icon {
    border: none;
    background: none;
    cursor: pointer;
    color: var(--sb-text-3);
    font-size: 15px;
}
.icon.del {
    font-size: 12px;
}
.wc-word {
    font-size: 26px;
    color: var(--sb-text);
}
.wc-zh {
    font-size: 14px;
}
.wc-sentence {
    font-size: 13px;
    color: var(--sb-text-2);
    border-left: 3px solid var(--sb-border-strong);
    padding-left: 10px;
    line-height: 1.6;
}
.rounds {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
}
.rounds i {
    width: 18px;
    height: 6px;
    border-radius: 3px;
    background: var(--sb-fill);
}
.rounds i.lit {
    background: var(--sb-accent);
}
.rounds .muted {
    margin-left: 6px;
}
.note {
    margin-top: 6px;
    padding-top: 8px;
    border-top: 1px dashed var(--sb-border);
}
.note-btn {
    border: none;
    background: none;
    padding: 0;
    cursor: pointer;
    font: inherit;
    font-size: 12px;
    color: var(--sb-text-3);
    text-align: left;
}
.review {
    width: 460px;
    max-width: calc(100vw - 24px);
    background: var(--sb-paper);
    border-radius: 20px;
    padding: 16px 20px 20px;
    display: grid;
    gap: 12px;
}
.rv-top {
    display: flex;
    align-items: center;
    gap: 10px;
}
.rv-card {
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: 16px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
}
.rv-word {
    font-size: 40px;
    color: var(--sb-text);
}
.big-say {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    border: none;
    background: var(--sb-accent-soft);
    font-size: 22px;
    cursor: pointer;
}
.rv-read {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
}
.read-score {
    font-size: 14px;
    color: var(--sb-primary-strong);
}
.read-score.good {
    color: var(--sb-accent);
}
.rv-think {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
}
.rv-answer {
    display: grid;
    gap: 6px;
    margin-top: 6px;
    width: 100%;
}
.rv-zh {
    font-size: 20px;
    font-weight: 600;
}
.rv-btns {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
}
.rv-done {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 20px 0;
    text-align: center;
}
.done-emoji {
    font-size: 52px;
}
.points {
    font-size: 22px;
    color: var(--sb-primary-strong);
    font-weight: 700;
}
@media (max-width: 640px) {
    .stats {
        grid-template-columns: 1fr;
        gap: 10px;
    }
    .stat + .stat {
        border-left: none;
        border-top: 1px solid var(--sb-border);
        padding-top: 10px;
    }
}
.bank {
    padding: 0;
    overflow: hidden;
}
.bank-head {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 12px 16px;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
    flex-wrap: wrap;
}
.bank-list {
    padding: 10px 16px 12px;
    border-top: 1px solid var(--sb-border);
}
.bank-title {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 8px;
}
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.chip {
    border: 1px solid var(--sb-border);
    background: var(--sb-surface);
    color: var(--sb-text-2);
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 14px;
    cursor: pointer;
}
.chip:hover {
    border-color: var(--sb-primary);
}
.chip.in {
    background: var(--sb-primary-soft);
    border-color: var(--sb-primary-border);
    color: var(--sb-primary-strong);
}
</style>
