<template>
    <div class="read-page">
        <div v-if="!family.currentId" class="card empty">请先在顶部选择一个孩子</div>
        <div v-else-if="!loading && !allTexts.length" class="card empty">还没有可以读的英语读物，请爸爸妈妈在「内容管理 → 英语读物」里看看</div>

        <template v-else>
            <!-- 顶部：选课文 + 模式 -->
            <div class="card head">
                <div class="head-left">
                    <span class="eyebrow">LET'S READ · {{ currentItem?.unit_title || shelf?.book_title }}</span>
                    <n-select v-model:value="textId" :options="textOptions" size="small" class="text-select" placeholder="选一篇来读" @update:value="openText" />
                </div>
                <div class="modes" role="tablist">
                    <button v-for="(m, k) in MODES" :key="k" type="button" role="tab" class="mode" :class="{ on: mode === k }" :aria-selected="mode === k" @click="switchMode(k)">
                        <span>{{ m.emoji }}</span> {{ m.label }}
                    </button>
                </div>
            </div>

            <div class="layout">
                <n-spin :show="detailLoading" class="main-spin">
                    <article v-if="detail" class="card text">
                        <div class="text-bar">
                            <span class="muted">· 点一个单词，意思和发音就在身边</span>
                            <span class="spacer" />
                            <template v-if="mode === 'words'">
                                <label class="switch">词义 <n-switch v-model:value="showGloss" size="small" /></label>
                                <label class="switch">句意 <n-switch v-model:value="showZh" size="small" /></label>
                            </template>
                            <n-button size="small" round secondary @click="reading >= 0 ? stopReading() : readFrom(0)">{{ reading >= 0 ? '⏹ 停止' : '🔊 从头朗读' }}</n-button>
                        </div>

                        <h1 class="title en">{{ detail.text.title }}</h1>
                        <div class="muted intro">
                            {{ detail.text.intro }} · {{ detail.text.sentences.length }} 句
                            <n-tag v-if="detail.text.source === 'family'" size="tiny" :bordered="false" type="success">我家导入</n-tag>
                            <n-tag v-else-if="detail.text.source === 'library'" size="tiny" :bordered="false" type="info" :title="detail.text.origin">读物库 · 难度 {{ '★'.repeat(detail.text.level) }}</n-tag>
                            <n-tag v-else size="tiny" :bordered="false">原创演示短文</n-tag>
                        </div>

                        <div v-if="!hasZh" class="no-zh">这一篇还没有整句翻译：点单词看意思，试着自己说说这句话在讲什么。</div>

                        <!-- 逐词精读 -->
                        <template v-if="mode === 'words'">
                            <section v-for="(s, i) in detail.text.sentences" :key="i" class="sentence" :class="{ reading: reading === i }">
                                <div class="s-head">
                                    <span class="s-no">{{ String(i + 1).padStart(2, '0') }}</span>
                                    <b v-if="s.speaker" class="speaker">{{ s.speaker }}</b>
                                    <span class="spacer" />
                                    <button type="button" class="mini" :aria-label="`从第 ${i + 1} 句开始读`" @click="readFrom(i)">▶ 从这里读</button>
                                </div>
                                <p class="tokens en" :class="{ gloss: showGloss }">
                                    <template v-for="(t, j) in tokensOf(i)" :key="j">
                                        <button v-if="t.word" type="button" class="tk" :class="tokenClass(t.key, i)" @click="pick(t.key, i)">
                                            <span class="tk-en">{{ t.text }}</span>
                                            <span v-if="showGloss" class="tk-zh">{{ glossOf(t.key) }}</span>
                                        </button>
                                        <span v-else-if="t.text.trim()" class="punct">{{ t.text }}</span>
                                        <span v-else class="sp"> </span>
                                    </template>
                                </p>
                                <div v-if="showZh && s.zh" class="s-zh">{{ s.zh }}</div>
                            </section>
                        </template>

                        <!-- 句子跟读 -->
                        <template v-else-if="mode === 'follow'">
                            <div v-if="!canRecognize" class="muted notice">当前浏览器不支持语音识别（请用 Chrome / Edge），可以先听示范，再读给爸爸妈妈听</div>
                            <section v-for="(s, i) in detail.text.sentences" :key="i" class="sentence follow" :class="{ reading: reading === i, listening: listeningIdx === i }">
                                <div class="s-head">
                                    <span class="s-no">{{ String(i + 1).padStart(2, '0') }}</span>
                                    <b v-if="s.speaker" class="speaker">{{ s.speaker }}</b>
                                    <span class="spacer" />
                                    <span v-if="scores[i] !== undefined" class="score" :class="{ good: scores[i] >= 70 }">{{ scores[i] >= 90 ? '🌟' : scores[i] >= 70 ? '👍' : '💪' }} {{ scores[i] }}</span>
                                </div>
                                <p class="follow-en en">
                                    <template v-if="results[i]">
                                        <span v-for="(t, j) in results[i]" :key="j" :class="{ miss: !t.skip && !t.ok }">{{ t.text }}</span>
                                    </template>
                                    <template v-else>{{ s.en }}</template>
                                </p>
                                <div v-if="s.zh" class="s-zh">{{ s.zh }}</div>
                                <div class="follow-btns">
                                    <n-button size="small" round @click="sayOne(i)">🔊 听一听</n-button>
                                    <n-button size="small" round :type="listeningIdx === i ? 'error' : 'primary'" :disabled="!canRecognize || (listeningIdx >= 0 && listeningIdx !== i)" @click="toggleListen(i)">
                                        {{ listeningIdx === i ? '⏹ 读完了' : '🎙 跟我读' }}
                                    </n-button>
                                    <span v-if="listeningIdx === i" class="muted">{{ heard || '正在听……' }}</span>
                                </div>
                            </section>
                        </template>

                        <!-- 读懂意思 -->
                        <template v-else>
                            <div class="muted notice">先自己读，读不懂的句子再点一下看翻译。看得越少越厉害！</div>
                            <section
                                v-for="(s, i) in detail.text.sentences"
                                :key="i"
                                class="sentence understand"
                                :class="{ reading: reading === i, open: revealed.has(i) }"
                                tabindex="0"
                                role="button"
                                :aria-expanded="revealed.has(i)"
                                @click="toggleReveal(i)"
                                @keydown.enter.prevent="toggleReveal(i)"
                            >
                                <p class="plain en"><b v-if="s.speaker" class="speaker">{{ s.speaker }}: </b>{{ s.en }}</p>
                                <div v-if="revealed.has(i)" class="s-zh">{{ s.zh || '这一句还没有翻译，切到“逐词精读”点单词看意思' }}</div>
                            </section>
                            <div class="muted">看了 {{ revealed.size }} / {{ detail.text.sentences.length }} 句翻译</div>
                        </template>

                        <div class="finish">
                            <n-button type="primary" round size="large" :loading="finishing" @click="finish">✅ 读完啦</n-button>
                            <span class="muted">{{ finishTip }}</span>
                        </div>
                    </article>
                </n-spin>

                <aside v-if="!isMobile" class="aside">
                    <WordPanel :word="picked?.base ?? ''" :entry="pickedEntry" :sentence="pickedSentence" :mark="pickedMark" :item="pickedItem" :is-key="pickedIsKey" :saving="marking" @mark="mark" />
                    <div class="card helper">
                        <div class="helper-head">✨ 小提示</div>
                        <div class="muted">{{ helperTip }}</div>
                        <router-link to="/english/words" class="helper-link">📒 我的单词：{{ wordStats.total }} 个 · 今天待复习 {{ wordStats.due }} 个 →</router-link>
                    </div>
                </aside>
            </div>
        </template>

        <!-- 手机：点词弹出底部卡片 -->
        <n-drawer v-if="isMobile" :show="!!picked" placement="bottom" height="70vh" :auto-focus="false" @update:show="(v: boolean) => !v && (picked = null)">
            <n-drawer-content closable body-content-style="padding: 12px">
                <WordPanel :word="picked?.base ?? ''" :entry="pickedEntry" :sentence="pickedSentence" :mark="pickedMark" :item="pickedItem" :is-key="pickedIsKey" :saving="marking" @mark="mark" />
            </n-drawer-content>
        </n-drawer>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useMessage } from 'naive-ui';
import WordPanel from '@/components/english/WordPanel.vue';
import { finishRead, listTexts, listWords, markWord, textDetail, type TextDetail, type WordItem, type WordMark, type WordStats } from '@/api/english';
import { useCurrentChild } from '@/utils/child';
import { gradeLabel } from '@/utils/study';
import { lookup, tokenize, WORD_MARKS } from '@/utils/english';
import { canRecognize, createRecognizer, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { compareRead, type ReadToken } from '@/utils/practice';
import { celebrate } from '@/utils/celebrate';

const route = useRoute();
const message = useMessage();
const isMobile = ref(window.innerWidth < 900);
const onResize = () => (isMobile.value = window.innerWidth < 900);
window.addEventListener('resize', onResize);

const MODES = {
    words: { label: '逐词精读', emoji: '🔤' },
    follow: { label: '句子跟读', emoji: '🎙️' },
    understand: { label: '读懂意思', emoji: '💡' },
} as const;
type Mode = keyof typeof MODES;
const mode = ref<Mode>('words');
const showGloss = ref(true);
const showZh = ref(true);

// ---------------------------------------------------------------- 书架与课文
type Shelf = Awaited<ReturnType<typeof listTexts>>;
const shelf = ref<Shelf | null>(null);
const loading = ref(false);
const textId = ref<number | null>(null);
const detail = ref<TextDetail | null>(null);
const detailLoading = ref(false);
const items = ref<Map<string, WordItem>>(new Map());
const wordStats = ref<WordStats>({ total: 0, due: 0, mastered: 0 });

const opt = (t: { id: number; title: string; read_count?: number }) => ({ label: `${t.read_count ? '✅ ' : ''}${t.title}`, value: t.id });
/** 课本单元的课文在前，然后是自己家导入的，最后是读物库（按系列，由易到难） */
const textOptions = computed(() => {
    const sh = shelf.value;
    if (!sh) return [];
    return [
        ...sh.units.filter((u) => u.texts.length).map((u) => ({ type: 'group' as const, label: `课本 · ${[u.no, u.title].filter(Boolean).join(' · ')}`, key: `u${u.id}`, children: u.texts.map(opt) })),
        ...(sh.family.length ? [{ type: 'group' as const, label: '我家的读物', key: 'family', children: sh.family.map(opt) }] : []),
        ...sh.series.filter((x) => x.texts.length).map((x) => ({ type: 'group' as const, label: `读物库 · ${x.title}（${x.texts.filter((t) => t.read_count).length}/${x.texts.length}）`, key: `s${x.key}`, children: x.texts.map(opt) })),
    ];
});
const allTexts = computed(() => {
    const sh = shelf.value;
    return sh ? [...sh.units.flatMap((u) => u.texts.map((t) => ({ ...t, unit: u.id }))), ...sh.family.map((t) => ({ ...t, unit: 0 })), ...sh.series.flatMap((x) => x.texts.map((t) => ({ ...t, unit: 0 })))] : [];
});
const hasZh = computed(() => !detail.value || detail.value.text.sentences.some((x) => x.zh));

const loadWords = async (childId: number) => {
    const r = await listWords({ child_id: childId });
    items.value = new Map(r.list.map((w) => [w.word, w]));
    wordStats.value = r.stats;
};

const { family } = useCurrentChild(async (childId) => {
    loading.value = true;
    try {
        shelf.value = await listTexts(childId);
        loadWords(childId);
        const all = allTexts.value;
        // 打开顺序：地址里指定的课文 → 指定单元的第一篇 → 第一篇没读过的 → 第一篇
        const q = route.query;
        const pickText = all.find((t) => t.id === Number(q.text)) ?? all.find((t) => t.unit === Number(q.unit)) ?? all.find((t) => !t.read_count) ?? all[0];
        if (pickText) await openText(pickText.id);
        else detail.value = null;
    } finally {
        loading.value = false;
    }
});

const openText = async (id: number) => {
    stopReading();
    stopListen();
    textId.value = id;
    picked.value = null;
    results.value = {};
    scores.value = {};
    revealed.value = new Set();
    startedAt = Date.now();
    detailLoading.value = true;
    try {
        detail.value = await textDetail(id, family.currentId);
    } finally {
        detailLoading.value = false;
    }
};
const tokensOf = (i: number) => tokenize(detail.value?.text.sentences[i].en ?? '');
const entryOf = (key: string) => (detail.value ? detail.value.dict[key] ?? lookup(detail.value.dict, key)?.entry ?? null : null);
const glossOf = (key: string) => (entryOf(key)?.zh ?? '').split('；')[0].replace(/（.*?）/g, '') || '·';
const baseOf = (key: string) => (detail.value ? lookup(detail.value.dict, key)?.base ?? key : key);
const markOf = (key: string): WordMark | null => {
    const base = baseOf(key);
    return items.value.get(base)?.mark ?? items.value.get(key)?.mark ?? detail.value?.marks[base] ?? null;
};
const isKey = (key: string) => !!detail.value?.keys.includes(baseOf(key));
const tokenClass = (key: string, i: number) => ({
    key: isKey(key),
    [`m-${markOf(key)}`]: !!markOf(key),
    sel: picked.value?.key === key && picked.value.sentence === i,
});

// ---------------------------------------------------------------- 选词与标记
const picked = ref<{ key: string; base: string; sentence: number } | null>(null);
const pick = (key: string, i: number) => {
    picked.value = { key, base: baseOf(key), sentence: i };
    speak(key, { lang: 'en-US', rate: 0.85 });
};
const pickedEntry = computed(() => (picked.value ? entryOf(picked.value.key) : null));
const pickedSentence = computed(() => (picked.value && detail.value ? detail.value.text.sentences[picked.value.sentence] : null));
const pickedMark = computed(() => (picked.value ? markOf(picked.value.key) : null));
const pickedItem = computed(() => (picked.value ? items.value.get(picked.value.base) ?? null : null));
const pickedIsKey = computed(() => (picked.value ? isKey(picked.value.key) : false));

const marking = ref(false);
const mark = async (m: WordMark) => {
    if (!picked.value || !detail.value) return;
    marking.value = true;
    try {
        const p = picked.value;
        const r = await markWord({
            child_id: family.currentId,
            word: p.base,
            zh: pickedEntry.value?.zh ?? '',
            phonetic: pickedEntry.value?.phonetic ?? '',
            sentence: pickedSentence.value?.en ?? '',
            text_id: detail.value.text.id,
            mark: m,
        });
        const map = new Map(items.value);
        if (r.removed) {
            map.delete(p.base);
            delete detail.value.marks[p.base];
            message.info('已取消标记');
        } else if (r.item) {
            map.set(p.base, r.item);
            detail.value.marks[p.base] = m;
            message.success(`「${p.base}」放进我的单词啦，明天提醒你复习`);
        }
        items.value = map;
        loadWords(family.currentId);
    } finally {
        marking.value = false;
    }
};

// ---------------------------------------------------------------- 朗读
const reading = ref(-1);
const readFrom = (i: number) => {
    const list = detail.value?.text.sentences ?? [];
    if (i >= list.length) {
        reading.value = -1;
        return;
    }
    reading.value = i;
    speak(list[i].en, { lang: 'en-US', rate: 0.85, onEnd: () => reading.value === i && readFrom(i + 1) });
};
const sayOne = (i: number) => {
    reading.value = i;
    speak(detail.value!.text.sentences[i].en, { lang: 'en-US', rate: 0.85, onEnd: () => reading.value === i && (reading.value = -1) });
};
const stopReading = () => {
    reading.value = -1;
    stopSpeak();
};

// ---------------------------------------------------------------- 跟读
const listeningIdx = ref(-1);
const heard = ref('');
const results = ref<Record<number, ReadToken[]>>({});
const scores = ref<Record<number, number>>({});
let rec: Recognizer | null = null;
const toggleListen = (i: number) => {
    if (listeningIdx.value === i) {
        rec?.stop();
        return;
    }
    stopReading();
    heard.value = '';
    const target = detail.value!.text.sentences[i].en;
    rec = createRecognizer(
        {
            onText: (text) => (heard.value = text),
            onEnd: () => {
                if (heard.value) {
                    const r = compareRead(target, heard.value, 'en-US');
                    results.value = { ...results.value, [i]: r.tokens };
                    // 保留最好成绩
                    scores.value = { ...scores.value, [i]: Math.max(scores.value[i] ?? 0, r.score) };
                    if (r.score >= 90) celebrate('star');
                }
                listeningIdx.value = -1;
            },
            onError: (msg) => {
                message.warning(msg);
                listeningIdx.value = -1;
            },
        },
        'en-US',
    );
    if (!rec) return;
    listeningIdx.value = i;
    rec.start();
};
const stopListen = () => {
    rec?.abort();
    listeningIdx.value = -1;
};

// ---------------------------------------------------------------- 读懂意思
const revealed = ref(new Set<number>());
const toggleReveal = (i: number) => {
    const s = new Set(revealed.value);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    revealed.value = s;
};

const switchMode = (m: Mode) => {
    stopReading();
    stopListen();
    mode.value = m;
};

// ---------------------------------------------------------------- 读完
let startedAt = Date.now();
const finishing = ref(false);
const currentItem = computed(() => allTexts.value.find((t) => t.id === textId.value));
const finishTip = computed(() => (currentItem.value?.read_count ? `已经读过 ${currentItem.value.read_count} 遍，再读一遍会更熟练` : '第一次读完 +5 ⭐'));
const finish = async () => {
    if (!detail.value) return;
    finishing.value = true;
    try {
        const r = await finishRead({ child_id: family.currentId, text_id: detail.value.text.id, seconds: Math.round((Date.now() - startedAt) / 1000) });
        if (r.points) {
            celebrate('confetti');
            message.success(`读完啦！+${r.points} ⭐${r.task_done ? '，今天的精读任务已自动打卡' : ''}`);
        } else message.success('又读了一遍，真棒！');
        if (currentItem.value) currentItem.value.read_count = (currentItem.value.read_count ?? 0) + 1;
        startedAt = Date.now();
    } finally {
        finishing.value = false;
    }
};

const helperTip = computed(() => {
    if (mode.value === 'follow') return '先点「听一听」，再点「跟我读」大声读出来。红色的词是没读准的，多读两遍就好啦。';
    if (mode.value === 'understand') return '把词义和翻译都藏起来，试试自己能不能读懂。读不懂的句子点一下就能看到意思。';
    return `不认识、不会读都没关系。先点单词听一听，再把不熟的标记下来：${Object.values(WORD_MARKS)
        .map((m) => m.label)
        .join(' / ')}。`;
});

onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize);
    stopReading();
    stopListen();
});
</script>

<style scoped>
.read-page {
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
.head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
}
.head-left {
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.eyebrow {
    font-size: 11px;
    letter-spacing: 2px;
    color: var(--sb-text-3);
}
.text-select {
    width: 280px;
    max-width: 100%;
}
.modes {
    display: flex;
    gap: 4px;
    background: var(--sb-fill);
    border-radius: 14px;
    padding: 4px;
    flex-wrap: wrap;
}
.mode {
    border: none;
    background: none;
    border-radius: 10px;
    padding: 7px 14px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text-2);
}
.mode.on {
    background: var(--sb-surface);
    color: var(--sb-primary-strong);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}
.mode:focus-visible {
    outline: 3px solid var(--sb-primary-border);
}
.layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: 16px;
    align-items: start;
}
.aside {
    position: sticky;
    top: 0;
    display: grid;
    gap: 12px;
}
.text {
    background: var(--sb-paper);
    padding: 20px 28px 24px;
}
.text-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    border-bottom: 1px dashed var(--sb-border);
}
.spacer {
    flex: 1;
}
.switch {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--sb-text-2);
}
.title {
    font-size: 30px;
    font-weight: 500;
    margin: 20px 0 6px;
    color: var(--sb-text);
}
.intro {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 8px;
}
.notice {
    margin: 10px 0;
}
.sentence {
    padding: 14px 0;
    border-bottom: 1px solid var(--sb-border);
    transition: background 0.2s;
}
.sentence.reading {
    background: var(--sb-primary-soft);
    border-radius: 12px;
    margin: 0 -12px;
    padding: 14px 12px;
}
.s-head {
    display: flex;
    align-items: center;
    gap: 10px;
}
.s-no {
    font-size: 12px;
    color: var(--sb-text-4);
    font-variant-numeric: tabular-nums;
}
.speaker {
    font-size: 13px;
    color: var(--sb-primary-strong);
}
.mini {
    border: none;
    background: none;
    cursor: pointer;
    color: var(--sb-text-3);
    font-size: 12px;
}
.mini:hover {
    color: var(--sb-primary);
}
.tokens {
    margin: 8px 0 4px;
    font-size: 21px;
    line-height: 1.6;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
}
.tokens.gloss {
    row-gap: 6px;
}
.tk {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    border: none;
    background: none;
    padding: 0 3px;
    border-radius: 6px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text);
}
.tk:hover {
    background: var(--sb-fill);
}
.tk:focus-visible {
    outline: 2px solid var(--sb-primary);
}
.tk.key {
    background: var(--sb-highlight);
}
.tk.m-meaning {
    box-shadow: inset 0 -3px 0 #fab005;
}
.tk.m-sound {
    box-shadow: inset 0 -3px 0 #4dabf7;
}
.tk.m-both {
    box-shadow: inset 0 -3px 0 #ff8787;
}
.tk.sel {
    background: var(--sb-primary-soft);
    outline: 2px solid var(--sb-primary-border);
}
.tk-zh {
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
    font-size: 11px;
    color: var(--sb-text-3);
    line-height: 1.3;
    max-width: 6em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.punct {
    padding: 0 1px;
}
.sp {
    width: 2px;
}
.s-zh {
    color: var(--sb-text-2);
    font-size: 14px;
    line-height: 1.7;
}
.follow-en {
    font-size: 21px;
    line-height: 1.6;
    margin: 8px 0 4px;
}
.follow-en .miss {
    color: #e03131;
    text-decoration: underline wavy #ffa8a8;
}
.follow-btns {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    flex-wrap: wrap;
}
.score {
    font-size: 13px;
    color: var(--sb-text-3);
}
.score.good {
    color: var(--sb-accent);
    font-weight: 600;
}
.understand {
    cursor: pointer;
    border-radius: 10px;
}
.understand:hover {
    background: var(--sb-fill-2);
}
.understand:focus-visible {
    outline: 2px solid var(--sb-primary-border);
}
.plain {
    font-size: 20px;
    line-height: 1.7;
    margin: 0;
}
.finish {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 22px;
    flex-wrap: wrap;
}
.helper {
    background: var(--sb-accent-soft);
    border: none;
    display: grid;
    gap: 8px;
}
.helper-head {
    font-weight: 600;
}
.helper-link {
    color: var(--sb-primary-strong);
    font-size: 13px;
    text-decoration: none;
}
@media (max-width: 900px) {
    .layout {
        grid-template-columns: 1fr;
    }
    .text {
        padding: 16px;
    }
    .tokens,
    .follow-en {
        font-size: 19px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .sentence {
        transition: none;
    }
}
.no-zh {
    margin: 4px 0 10px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--sb-fill-2);
    color: var(--sb-text-2);
    font-size: 13px;
}
</style>
