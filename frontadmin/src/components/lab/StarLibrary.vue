<template>
    <section ref="libEl" class="lib" tabindex="-1" role="dialog" aria-modal="true" :aria-label="`${course.name}知识库`" @keydown="onKey">
        <!-- 顶栏：标题、搜索、目录 / 词典、已读进度 -->
        <header class="bar">
            <button type="button" class="menu" :aria-expanded="navOpen" aria-label="目录" @click="navOpen = !navOpen">☰</button>
            <div class="ttl">
                <small v-if="!kid">{{ course.code }} · KNOWLEDGE BASE</small>
                <!-- 孩子端标题前放这门课的星球小样（slot icon，设计总监 12-29：和首页对得上，不用写实 emoji） -->
                <b><span aria-hidden="true" class="ttl-icon"><slot name="icon">{{ course.icon }}</slot></span> {{ course.name }} · 知识库</b>
            </div>
            <div class="tabs" role="tablist">
                <button type="button" role="tab" :aria-selected="tab === 'toc'" :class="{ on: tab === 'toc' }" @click="tab = 'toc'">📚 目录</button>
                <button type="button" role="tab" :aria-selected="tab === 'words'" :class="{ on: tab === 'words' }" @click="tab = 'words'">{{ kid ? '📖' : '🔤' }} 词典 {{ words.length }}</button>
            </div>
            <label class="search">
                <span aria-hidden="true">⌕</span>
                <input ref="searchEl" v-model="query" type="search" placeholder="搜索：循环、反馈、三角形…" aria-label="搜索知识库" />
            </label>
            <div class="read" :title="`已读 ${readCount} / ${all.length} 条`">
                <div class="ring" :style="{ '--p': readCount / all.length }"><i>{{ Math.round((readCount / all.length) * 100) }}%</i></div>
                <span>已读 {{ readCount }}/{{ all.length }}</span>
            </div>
            <button type="button" class="x" aria-label="关闭知识库" @click="emit('close')">✕</button>
        </header>

        <div class="body">
            <!-- 左：章节航线 -->
            <nav class="nav" :class="{ open: navOpen }" aria-label="章节">
                <button type="button" class="n-home" :class="{ on: view === 'home' && tab === 'toc' && !query }" @click="goHome">
                    <span aria-hidden="true">🧭</span> 学科总览
                </button>
                <div v-for="(ch, ci) in lib.chapters" :key="ch.id" class="n-ch">
                    <div class="n-ch-head">
                        <em>{{ String(ci + 1).padStart(2, '0') }}</em>
                        <span>{{ ch.title }}</span>
                        <small>{{ chapterRead(ci) }}/{{ ch.entries.length }}</small>
                    </div>
                    <button
                        v-for="e in ch.entries"
                        :key="e.id"
                        type="button"
                        class="n-entry"
                        :class="{ on: cur?.id === e.id && view === 'entry' && tab === 'toc' && !query, done: read.includes(e.id) }"
                        @click="open(e.id)"
                    >
                        <i aria-hidden="true">{{ read.includes(e.id) ? '✓' : '' }}</i>
                        <span>{{ e.title }}</span>
                    </button>
                </div>
            </nav>

            <main ref="mainEl" class="main" :class="{ dim: navOpen }" @click="navOpen = false">
                <!-- 搜索结果 -->
                <template v-if="query.trim()">
                    <p class="crumb">搜索「{{ query.trim() }}」· {{ hits.length + wordHits.length }} 条结果</p>
                    <div v-if="!hits.length && !wordHits.length" class="empty">没找到。换个词试试，比如“{{ sampleWord }}”。</div>
                    <button v-for="h in hits" :key="h.e.id" type="button" class="hit" @click="open(h.e.id)">
                        <small>第 {{ h.e.ci + 1 }} 章 · {{ h.e.chapter.title }}</small>
                        <b>{{ h.e.title }}</b>
                        <span v-html="h.snippet" />
                    </button>
                    <div v-if="wordHits.length" class="words compact">
                        <div v-for="w in wordHits" :key="w.term" class="word-row">
                            <b>{{ termOf(w.term) }}</b> <small v-if="!kid">{{ w.en }}</small>
                            <p>{{ w.def }}</p>
                        </div>
                    </div>
                </template>

                <!-- 词典 -->
                <template v-else-if="tab === 'words'">
                    <h2 class="h-page">🔤 {{ course.name }}词典</h2>
                    <p class="crumb">这门课里出现的关键词，点卡片翻过来看解释</p>
                    <div class="words">
                        <button v-for="w in words" :key="w.term" type="button" class="flip" :class="{ on: flipped.has(w.term) }" @click="toggleFlip(w.term)">
                            <span class="face front">
                                <b>{{ termOf(w.term) }}</b>
                                <small v-if="!kid">{{ w.en }}</small>
                                <i v-if="kid" class="tap-hint">↻ 点一下翻面</i>
                            </span>
                            <span class="face back" :class="{ long: kid && w.def.length > 26 }" @scroll="onBackScroll">
                                <span>{{ w.def }}</span>
                                <small v-if="w.from" class="from" role="link" tabindex="0" :title="kid ? `出自《${w.from.title}》` : undefined" @click.stop="open(w.from.id)" @keydown.enter.stop="open(w.from.id)">{{ kid ? '📖 去看这一课' : `出自《${w.from.title}》→` }}</small>
                            </span>
                        </button>
                    </div>
                </template>

                <!-- 学科总览 -->
                <template v-else-if="view === 'home'">
                    <div class="home">
                        <h2 class="h-page">这门课在研究什么</h2>
                        <p class="intro">{{ lib.intro }}</p>
                        <ul class="goals">
                            <li v-for="g in lib.goals" :key="g"><span aria-hidden="true">✦</span>{{ g }}</li>
                        </ul>
                        <button v-if="nextUnread" type="button" class="continue" @click="open(nextUnread.id)">
                            <small>{{ readCount ? '接着读' : '从这里开始' }}</small>
                            <b>{{ nextUnread.title }} →</b>
                        </button>
                        <p v-else class="all-done">🎉 这门课的知识库都读完了！可以去词典里考考自己。</p>

                        <div class="chapters">
                            <article v-for="(ch, ci) in lib.chapters" :key="ch.id" class="ch-card" :style="{ '--d': `${ci * 70}ms` }">
                                <header>
                                    <em>{{ String(ci + 1).padStart(2, '0') }}</em>
                                    <div>
                                        <small v-if="!kid">{{ ch.en }}</small>
                                        <b>{{ ch.title }}</b>
                                    </div>
                                    <span class="mini" :style="{ '--p': chapterRead(ci) / ch.entries.length }" :title="`已读 ${chapterRead(ci)}/${ch.entries.length}`" />
                                </header>
                                <p>{{ ch.about }}</p>
                                <div class="chips">
                                    <button v-for="e in ch.entries" :key="e.id" type="button" :class="{ done: read.includes(e.id) }" @click="open(e.id)">
                                        {{ read.includes(e.id) ? '✓ ' : '' }}{{ e.title }}
                                    </button>
                                </div>
                            </article>
                        </div>
                    </div>
                </template>

                <!-- 条目 -->
                <Transition v-else :name="dir" mode="out-in">
                    <article v-if="cur" :key="cur.id" class="entry">
                        <p class="crumb">
                            <button type="button" class="link" @click="goHome">知识库</button> / 第 {{ cur.ci + 1 }} 章 · {{ cur.chapter.title }} / {{ cur.ei + 1 }}
                        </p>
                        <small v-if="!kid" class="en">{{ cur.en }}</small>
                        <h2>{{ cur.title }}</h2>
                        <p class="meta">约 {{ readMinutes(cur) }} 分钟 · 关联 {{ cur.stars.length }} 颗知识星<template v-if="read.includes(cur.id)"> · <b class="ok">已读 ✓</b></template></p>
                        <p class="lead">{{ cur.lead }}</p>

                        <section v-for="(s, i) in cur.sections" :key="i" class="sec">
                            <h3><i>{{ i + 1 }}</i>{{ s.h }}</h3>
                            <p>{{ s.p }}</p>
                        </section>

                        <aside v-if="cur.example" class="case">
                            <small>🛰️ 真实发生过 · {{ cur.example.tag }}</small>
                            <b>{{ cur.example.title }}</b>
                            <p>{{ cur.example.text }}</p>
                        </aside>

                        <div v-if="cur.terms?.length" class="terms">
                            <b class="t-head">关键词 <small>点一下翻面</small></b>
                            <div class="words">
                                <button v-for="w in cur.terms" :key="w.term" type="button" class="flip" :class="{ on: flipped.has(w.term) }" @click="toggleFlip(w.term)">
                                    <span class="face front">
                                        <b>{{ termOf(w.term) }}</b>
                                        <small v-if="!kid">{{ w.en }}</small>
                                        <i v-if="kid" class="tap-hint">↻ 点一下翻面</i>
                                    </span>
                                    <span class="face back" :class="{ long: kid && w.def.length > 26 }" @scroll="onBackScroll"><span>{{ w.def }}</span></span>
                                </button>
                            </div>
                        </div>

                        <div v-if="cur.tryit" class="callout try">
                            <b>🔧 动手试试</b>
                            <p>{{ cur.tryit }}</p>
                        </div>
                        <div v-if="cur.think" class="callout think">
                            <b>💭 想一想</b>
                            <p>{{ cur.think }}</p>
                        </div>

                        <div class="stars">
                            <b>✦ 去星图里探索</b>
                            <div class="star-chips">
                                <button v-for="s in starsOf(cur)" :key="s.id" type="button" :class="s.state" :title="s.state === 'locked' ? '还暗着：先点亮和它相连的星' : '回到星图，打开这颗星'" @click="emit('star', s.id)">
                                    <i aria-hidden="true">{{ s.state === 'lit' ? '●' : s.state === 'open' ? '◎' : '·' }}</i>{{ s.name }}
                                    <small>{{ STATE[s.state] }}</small>
                                </button>
                            </div>
                        </div>

                        <footer class="foot">
                            <button type="button" class="nav-btn" :disabled="!prev" @click="prev && open(prev.id, 'back')">
                                <small>← 上一条</small>
                                <span>{{ prev?.title ?? '已经是第一条' }}</span>
                            </button>
                            <button v-if="!read.includes(cur.id)" type="button" class="got" @click="markRead">✓ 我读懂了</button>
                            <span v-else class="got done">已读 ✓</span>
                            <button type="button" class="nav-btn r" :disabled="!next" @click="next && open(next.id, 'fwd')">
                                <small>下一条 →</small>
                                <span>{{ next?.title ?? '已经是最后一条' }}</span>
                            </button>
                        </footer>
                    </article>
                </Transition>
            </main>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { Course } from '@/utils/academy';
import { GRAPHS, nodeState, type NodeState } from '@/utils/academy';
import { LIBRARIES, libEntries, readMinutes, type LibEntryAt } from '@/utils/academyLibrary';
import { lessonOf } from '@/utils/academyLessons';

/**
 * 星辰学院的知识库：一门课按章节排好的全部知识，随时可以翻（不受“点亮一颗才亮下一颗”限制）
 *   左边章节目录，中间读条目；有学科总览、搜索、词典（关键词翻面卡）；读完点“我读懂了”记进度
 *   每个条目底下列出相关的知识星，点了回到星图打开那颗星
 *   键盘：← → 上一条 / 下一条，/ 搜索，Esc 关闭
 */
// kid：孩子端学院里用，不出英文小标题 / 英文副名（设计总监 12-29：开关默认打开前）
const props = defineProps<{ course: Course; lit: string[]; read: string[]; start?: string; kid?: boolean }>();
const emit = defineEmits<{ close: []; read: [id: string]; star: [id: string] }>();

// 孩子端英文词只留 AI、Bug 两个，Bug 后面紧跟中文（产品 12-29）
const KID_GLOSS: Record<string, string> = { Bug: '程序里的小错误' };
const termOf = (t: string) => (props.kid && KID_GLOSS[t] ? `${t}（${KID_GLOSS[t]}）` : t);
const STATE: Record<NodeState, string> = { lit: '已点亮', open: '可以探索', locked: '还暗着' };
const lib = computed(() => LIBRARIES[props.course.key]);
const all = computed(() => libEntries(props.course.key));
const readCount = computed(() => all.value.filter((e) => props.read.includes(e.id)).length);
const chapterRead = (ci: number) => lib.value.chapters[ci].entries.filter((e) => props.read.includes(e.id)).length;
const nextUnread = computed(() => all.value.find((e) => !props.read.includes(e.id)));

const tab = ref<'toc' | 'words'>('toc');
const view = ref<'home' | 'entry'>(props.start ? 'entry' : 'home');
const curId = ref(props.start ?? '');
const cur = computed(() => all.value.find((e) => e.id === curId.value));
const idx = computed(() => all.value.findIndex((e) => e.id === curId.value));
const prev = computed(() => (idx.value > 0 ? all.value[idx.value - 1] : undefined));
const next = computed(() => (idx.value >= 0 && idx.value < all.value.length - 1 ? all.value[idx.value + 1] : undefined));
const dir = ref<'fwd' | 'back'>('fwd');
const navOpen = ref(false);
const mainEl = ref<HTMLElement | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);

const top = () => nextTick(() => mainEl.value?.scrollTo({ top: 0 }));
const open = (id: string, d?: 'fwd' | 'back') => {
    dir.value = d ?? (all.value.findIndex((e) => e.id === id) >= idx.value ? 'fwd' : 'back');
    curId.value = id;
    view.value = 'entry';
    tab.value = 'toc';
    query.value = '';
    navOpen.value = false;
    top();
};
const goHome = () => {
    view.value = 'home';
    tab.value = 'toc';
    query.value = '';
    navOpen.value = false;
    top();
};
// 星图里换了颗星再打开：跳到对应条目
watch(
    () => props.start,
    (v) => v && open(v),
);
watch(
    () => props.course.key,
    () => goHome(),
);

const markRead = () => {
    if (!cur.value) return;
    emit('read', cur.value.id);
};

// ---------------------------------------------------------------- 知识星
const starsOf = (e: LibEntryAt) =>
    e.stars
        .map((id) => GRAPHS[props.course.key].find((n) => n.id === id))
        .filter((n) => !!n)
        .map((n) => ({ id: n!.id, name: n!.name, state: nodeState(n!, props.lit) }));

// ---------------------------------------------------------------- 词典：条目里的关键词 + 各颗星微课里的关键词卡
interface DictWord {
    term: string;
    en: string;
    def: string;
    from?: { id: string; title: string };
}
const words = computed<DictWord[]>(() => {
    const out = new Map<string, DictWord>();
    for (const e of all.value) for (const w of e.terms ?? []) if (!out.has(w.term)) out.set(w.term, { ...w, from: { id: e.id, title: e.title } });
    for (const n of GRAPHS[props.course.key])
        for (const w of lessonOf(props.course.key, n.id)?.words ?? []) {
            if (out.has(w.term)) continue;
            const e = all.value.find((x) => x.stars.includes(n.id));
            out.set(w.term, { ...w, from: e && { id: e.id, title: e.title } });
        }
    return [...out.values()];
});
const flipped = ref(new Set<string>());
const toggleFlip = (t: string) => {
    const s = new Set(flipped.value);
    if (s.has(t)) s.delete(t);
    else s.add(t);
    flipped.value = s;
};
const sampleWord = computed(() => words.value[0]?.term ?? '数据');

// ---------------------------------------------------------------- 搜索
const query = ref('');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const hits = computed(() => {
    const q = query.value.trim().toLowerCase();
    if (!q) return [];
    return all.value
        .map((e) => {
            const texts = [e.title, e.en, e.lead, ...e.sections.flatMap((s) => [s.h, s.p]), e.example?.text ?? '', e.tryit ?? '', e.think ?? '', ...(e.terms ?? []).map((t) => `${t.term} ${t.def}`)];
            const score = (e.title.toLowerCase().includes(q) ? 10 : 0) + texts.filter((t) => t.toLowerCase().includes(q)).length;
            if (!score) return null;
            const t = texts.find((x, i) => i > 1 && x.toLowerCase().includes(q)) ?? e.lead;
            const at = t.toLowerCase().indexOf(q);
            const from = Math.max(0, at - 24);
            const piece = (from > 0 ? '…' : '') + t.slice(from, Math.max(at, 0) + q.length + 40) + (t.length > at + q.length + 40 ? '…' : '');
            const snippet = at < 0 ? esc(piece) : esc(piece).replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), (m) => `<mark>${m}</mark>`);
            return { e, score, snippet };
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .sort((a, b) => b.score - a.score);
});
const wordHits = computed(() => {
    const q = query.value.trim().toLowerCase();
    return q ? words.value.filter((w) => `${w.term} ${w.en}`.toLowerCase().includes(q)) : [];
});

// ---------------------------------------------------------------- 键盘
const onKey = (e: KeyboardEvent) => {
    const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
    if (e.key === 'Escape') {
        e.stopPropagation();
        if (query.value) query.value = '';
        else if (navOpen.value) navOpen.value = false;
        else emit('close');
        return;
    }
    if (typing) return;
    if (e.key === '/') {
        e.preventDefault();
        searchEl.value?.focus();
    } else if (view.value === 'entry' && tab.value === 'toc' && !query.value) {
        if (e.key === 'ArrowRight' && next.value) open(next.value.id, 'fwd');
        else if (e.key === 'ArrowLeft' && prev.value) open(prev.value.id, 'back');
    }
};
const libEl = ref<HTMLElement | null>(null);
// 打开后把焦点放进来，键盘马上能用
onMounted(() => nextTick(() => libEl.value?.focus()));
/** 孩子端词卡背面滚下去以后顶上被切的那行加淡出（设计总监 STYLE 15.5.1）：滚过 2 px 才加 scrolled */
function onBackScroll(e: Event) {
    const el = e.target as HTMLElement;
    el.classList.toggle('scrolled', el.scrollTop > 2);
}
</script>

<style scoped>
.lib {
    position: absolute;
    inset: 0;
    z-index: 25;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    background: rgba(6, 10, 32, 0.9);
    backdrop-filter: blur(14px);
    color: var(--k-text, #e2e8f0);
    animation: lib-in 0.35s ease-out both;
    outline: none;
}
@keyframes lib-in {
    from {
        opacity: 0;
        transform: scale(0.985);
    }
}

/* ---------------------------------------------------------------- 顶栏 */
.bar {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 16px;
    border-bottom: 1px solid color-mix(in srgb, var(--c) 30%, rgba(var(--k-panel-rgb, 248, 250, 252), 0.08));
}
.menu {
    display: none;
}
.ttl {
    display: grid;
    min-width: 0;
}
.ttl small {
    font: 600 10px ui-monospace, Consolas, monospace;
    letter-spacing: 0.18em;
    color: var(--c);
}
.ttl b {
    font-size: 17px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.tabs {
    display: flex;
    padding: 3px;
    border-radius: 999px;
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.06);
}
.tabs button {
    border: none;
    background: none;
    color: var(--k-muted, #94a3b8);
    font: inherit;
    font-size: 13px;
    padding: 5px 12px;
    border-radius: 999px;
    cursor: pointer;
    white-space: nowrap;
}
.tabs button.on {
    background: color-mix(in srgb, var(--c) 28%, transparent);
    color: var(--k-strong, #f8fafc);
}
.search {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 320px;
    margin-left: auto;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.14);
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.04);
    color: var(--k-muted, #94a3b8);
}
.search:focus-within {
    border-color: var(--c);
}
.search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--k-strong, #f8fafc);
    font: inherit;
    font-size: 13px;
}
.read {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--k-soft, #cbd5e1);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.ring {
    --p: 0;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: conic-gradient(var(--c) calc(var(--p) * 360deg), rgba(var(--k-panel-rgb, 248, 250, 252), 0.12) 0);
    transition: background 0.4s;
}
.ring i {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: #0a0e28;
    font-style: normal;
    font-size: 9px;
}
.x,
.menu {
    flex: none;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 10px;
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.08);
    color: var(--k-text, #e2e8f0);
    font-size: 15px;
    cursor: pointer;
}
.x:hover,
.menu:hover {
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.16);
}

/* ---------------------------------------------------------------- 主体 */
.body {
    position: relative;
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    min-height: 0;
}
.nav {
    overflow-y: auto;
    padding: 14px 10px 24px;
    border-right: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.06);
    display: grid;
    align-content: start;
    gap: 14px;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.3) transparent;
}
.n-home,
.n-entry {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    border: none;
    background: none;
    color: var(--k-soft, #cbd5e1);
    font: inherit;
    font-size: 13px;
    text-align: left;
    padding: 7px 10px;
    border-radius: 10px;
    cursor: pointer;
}
.n-home:hover,
.n-entry:hover {
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.06);
}
.n-home.on,
.n-entry.on {
    background: color-mix(in srgb, var(--c) 22%, transparent);
    color: var(--k-strong, #f8fafc);
}
.n-ch {
    display: grid;
    gap: 2px;
}
.n-ch-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 0 10px 4px;
    font-size: 12px;
    color: var(--k-strong, #f8fafc);
    font-weight: 600;
}
.n-ch-head em {
    font: 600 11px ui-monospace, Consolas, monospace;
    font-style: normal;
    color: var(--c);
}
.n-ch-head span {
    flex: 1;
}
.n-ch-head small {
    font-weight: 400;
    color: var(--k-faint, #64748b);
    font-variant-numeric: tabular-nums;
}
.n-entry i {
    flex: none;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.25);
    font-style: normal;
    font-size: 9px;
}
.n-entry.done i {
    background: var(--c);
    border-color: var(--c);
    color: #0b1036;
}
.main {
    overflow-y: auto;
    padding: 26px clamp(18px, 4vw, 56px) 40px;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.3) transparent;
}
.crumb {
    margin: 0 0 6px;
    font-size: 12px;
    color: var(--k-muted, #94a3b8);
}
.link {
    border: none;
    background: none;
    padding: 0;
    color: var(--c);
    font: inherit;
    cursor: pointer;
}
.empty {
    padding: 30px 0;
    color: var(--k-muted, #94a3b8);
}
.h-page {
    margin: 0 0 8px;
    font-size: 22px;
}

/* 学科总览 */
.home {
    max-width: 860px;
    display: grid;
    gap: 16px;
}
.intro {
    margin: 0;
    font-size: 16px;
    line-height: 1.9;
    color: var(--k-text, #e2e8f0);
}
.goals {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
}
.goals li {
    display: flex;
    gap: 8px;
    font-size: 14px;
    color: var(--k-soft, #cbd5e1);
}
.goals span {
    color: var(--c);
}
.continue {
    justify-self: start;
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 12px 20px;
    border-radius: 14px;
    border: 1px solid var(--c);
    background: color-mix(in srgb, var(--c) 16%, transparent);
    color: var(--k-strong, #f8fafc);
    font: inherit;
    cursor: pointer;
    box-shadow: 0 0 24px color-mix(in srgb, var(--c) 25%, transparent);
    transition: transform 0.2s;
}
.continue:hover {
    transform: translateX(4px);
}
.continue small {
    font-size: 11px;
    color: var(--c);
}
.continue b {
    font-size: 16px;
}
.all-done {
    margin: 0;
    color: #a7f3d0;
}
.chapters {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 14px;
}
.ch-card {
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 16px;
    border-radius: 16px;
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.04);
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.08);
    animation: rise-in 0.4s var(--d) ease-out both;
}
@keyframes rise-in {
    from {
        opacity: 0;
        transform: translateY(10px);
    }
}
.ch-card header {
    display: flex;
    align-items: center;
    gap: 12px;
}
.ch-card em {
    font: 700 22px ui-monospace, Consolas, monospace;
    font-style: normal;
    color: var(--c);
    text-shadow: 0 0 14px color-mix(in srgb, var(--c) 50%, transparent);
}
.ch-card header div {
    flex: 1;
    display: grid;
}
.ch-card header small {
    font: 10px ui-monospace, Consolas, monospace;
    letter-spacing: 0.16em;
    color: var(--k-faint, #64748b);
}
.ch-card header b {
    font-size: 16px;
}
.mini {
    --p: 0;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: conic-gradient(var(--c) calc(var(--p) * 360deg), rgba(var(--k-panel-rgb, 248, 250, 252), 0.12) 0);
    -webkit-mask: radial-gradient(circle, transparent 6px, #000 7px);
    mask: radial-gradient(circle, transparent 6px, #000 7px);
}
.ch-card p {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--k-muted, #94a3b8);
}
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.chips button {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.14);
    background: none;
    color: var(--k-soft, #cbd5e1);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
}
.chips button:hover {
    border-color: var(--c);
    color: var(--k-strong, #f8fafc);
}
.chips button.done {
    border-color: color-mix(in srgb, var(--c) 50%, transparent);
    color: var(--c);
}

/* 条目 */
.entry {
    max-width: 760px;
    margin: 0 auto;
    display: grid;
    gap: 14px;
}
.en {
    font: 600 11px ui-monospace, Consolas, monospace;
    letter-spacing: 0.2em;
    color: var(--c);
}
.entry h2 {
    margin: -8px 0 0;
    font-size: clamp(24px, 3vw, 32px);
    text-shadow: 0 0 22px color-mix(in srgb, var(--c) 40%, transparent);
}
.meta {
    margin: -6px 0 0;
    font-size: 12px;
    color: var(--k-muted, #94a3b8);
}
.ok {
    color: var(--c);
}
.lead {
    margin: 0;
    padding: 12px 16px;
    border-left: 3px solid var(--c);
    border-radius: 0 12px 12px 0;
    background: color-mix(in srgb, var(--c) 10%, transparent);
    font-size: 17px;
    line-height: 1.8;
    color: var(--k-strong, #f8fafc);
}
.sec h3 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 4px 0 6px;
    font-size: 16px;
}
.sec h3 i {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--c) 25%, transparent);
    color: var(--c);
    font: 700 12px ui-monospace, Consolas, monospace;
    font-style: normal;
}
.sec p {
    margin: 0;
    padding-left: 32px;
    font-size: 15px;
    line-height: 1.95;
    color: var(--k-soft, #cbd5e1);
}
.case {
    display: grid;
    gap: 6px;
    padding: 16px 18px;
    border-radius: 16px;
    background: linear-gradient(135deg, color-mix(in srgb, var(--c) 16%, transparent), rgba(var(--k-panel-rgb, 248, 250, 252), 0.03));
    border: 1px solid color-mix(in srgb, var(--c) 35%, transparent);
}
.case small {
    font-size: 11px;
    color: var(--c);
    letter-spacing: 0.05em;
}
.case b {
    font-size: 16px;
}
.case p {
    margin: 0;
    font-size: 14px;
    line-height: 1.85;
    color: var(--k-soft, #cbd5e1);
}
.t-head {
    display: block;
    margin-bottom: 8px;
    font-size: 14px;
}
.t-head small {
    font-weight: 400;
    color: var(--k-faint, #64748b);
    font-size: 12px;
}
.words {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 10px;
}
.flip {
    position: relative;
    height: 104px;
    border: none;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    perspective: 700px;
}
.face {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 4px;
    padding: 10px 12px;
    border-radius: 14px;
    text-align: center;
    backface-visibility: hidden;
    transition: transform 0.45s;
}
.front {
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.05);
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.12);
}
.front b {
    font-size: 17px;
}
.front small {
    font: 10px ui-monospace, Consolas, monospace;
    letter-spacing: 0.08em;
    color: var(--c);
}
.back {
    transform: rotateY(180deg);
    background: color-mix(in srgb, var(--c) 18%, #0a0e28);
    border: 1px solid var(--c);
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--k-text, #f1f5f9);
}
.flip.on .front {
    transform: rotateY(-180deg);
}
.flip.on .back {
    transform: rotateY(0);
}
.flip:hover .front {
    border-color: var(--c);
}
.from {
    color: var(--c);
    font-size: 11px;
    cursor: pointer;
}
.callout {
    display: grid;
    gap: 4px;
    padding: 12px 16px;
    border-radius: 14px;
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.04);
    border: 1px dashed rgba(var(--k-panel-rgb, 248, 250, 252), 0.18);
}
.callout b {
    font-size: 14px;
}
.callout p {
    margin: 0;
    font-size: 14px;
    line-height: 1.8;
    color: var(--k-soft, #cbd5e1);
}
.callout.think {
    border-style: solid;
    border-color: color-mix(in srgb, var(--c) 30%, transparent);
}
.stars {
    display: grid;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.08);
}
.stars > b {
    font-size: 14px;
}
.star-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.star-chips button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.16);
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.04);
    color: var(--k-text, #e2e8f0);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.star-chips button:hover {
    border-color: var(--c);
}
.star-chips i {
    font-style: normal;
    color: var(--c);
}
.star-chips small {
    font-size: 11px;
    color: var(--k-muted, #94a3b8);
}
.star-chips .lit {
    border-color: color-mix(in srgb, var(--c) 60%, transparent);
    box-shadow: 0 0 12px color-mix(in srgb, var(--c) 25%, transparent);
}
.star-chips .locked {
    opacity: 0.6;
}
.foot {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 12px;
    padding-top: 14px;
}
.nav-btn {
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 8px 12px;
    border-radius: 12px;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.1);
    background: none;
    color: var(--k-text, #e2e8f0);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    min-width: 0;
}
.nav-btn span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.nav-btn.r {
    text-align: right;
}
.nav-btn small {
    font-size: 11px;
    color: var(--k-muted, #94a3b8);
}
.nav-btn:hover:not(:disabled) {
    border-color: var(--c);
}
.nav-btn:disabled {
    opacity: 0.4;
    cursor: default;
}
.got {
    padding: 10px 22px;
    border-radius: 999px;
    border: none;
    background: var(--c);
    color: #0b1036;
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
    box-shadow: 0 0 20px color-mix(in srgb, var(--c) 45%, transparent);
    white-space: nowrap;
}
.got.done {
    background: none;
    color: var(--c);
    box-shadow: none;
    border: 1px solid color-mix(in srgb, var(--c) 50%, transparent);
    cursor: default;
}

/* 搜索结果 */
.hit {
    display: grid;
    gap: 4px;
    width: 100%;
    max-width: 760px;
    margin-bottom: 10px;
    text-align: left;
    padding: 12px 16px;
    border-radius: 14px;
    border: 1px solid rgba(var(--k-panel-rgb, 248, 250, 252), 0.08);
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.03);
    color: var(--k-text, #e2e8f0);
    font: inherit;
    cursor: pointer;
}
.hit:hover {
    border-color: var(--c);
}
.hit small {
    font-size: 11px;
    color: var(--k-faint, #64748b);
}
.hit b {
    font-size: 15px;
}
.hit span {
    font-size: 13px;
    color: var(--k-muted, #94a3b8);
    line-height: 1.7;
}
.hit :deep(mark) {
    background: color-mix(in srgb, var(--c) 40%, transparent);
    color: var(--k-strong, #f8fafc);
    border-radius: 3px;
    padding: 0 2px;
}
.words.compact {
    display: grid;
    grid-template-columns: 1fr;
    max-width: 760px;
    gap: 8px;
}
.word-row {
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(var(--k-panel-rgb, 248, 250, 252), 0.04);
}
.word-row small {
    color: var(--c);
    font-size: 11px;
}
.word-row p {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--k-soft, #cbd5e1);
}

/* 翻条目：往前翻从右边进，往回翻从左边进 */
.fwd-enter-active,
.fwd-leave-active,
.back-enter-active,
.back-leave-active {
    transition:
        opacity 0.22s,
        transform 0.22s;
}
.fwd-enter-from,
.back-leave-to {
    opacity: 0;
    transform: translateX(24px);
}
.fwd-leave-to,
.back-enter-from {
    opacity: 0;
    transform: translateX(-24px);
}

@media (max-width: 860px) {
    .bar {
        flex-wrap: wrap;
        gap: 8px 10px;
    }
    .menu {
        display: block;
    }
    .ttl {
        flex: 1;
    }
    .read span {
        display: none;
    }
    .search {
        order: 9;
        flex-basis: 100%;
        max-width: none;
    }
    .body {
        grid-template-columns: minmax(0, 1fr);
    }
    .nav {
        position: absolute;
        z-index: 2;
        top: 0;
        bottom: 0;
        left: 0;
        width: min(280px, 82%);
        background: #0a0e28;
        transform: translateX(-102%);
        transition: transform 0.25s;
        box-shadow: 10px 0 30px rgba(0, 0, 0, 0.4);
    }
    .nav.open {
        transform: none;
    }
    .main.dim {
        opacity: 0.4;
    }
    .foot {
        grid-template-columns: 1fr 1fr;
    }
    .got {
        grid-column: 1 / -1;
        grid-row: 1;
        justify-self: center;
    }
}
@media (prefers-reduced-motion: reduce) {
    .lib,
    .ch-card {
        animation: none;
    }
    .face {
        transition: none;
    }
}
</style>
