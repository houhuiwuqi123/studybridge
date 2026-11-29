<template>
    <!-- 板书文字：荧光笔划重点、红笔圈词 -->
    <div v-if="el.t === 'text'" class="t-text ink" :class="`size-${el.size || 'normal'}`">
        <template v-for="(s, i) in segs" :key="i">
            <span v-if="s.cls" :class="s.cls" :style="{ animationDelay: `${0.7 + i * 0.15}s` }">{{ s.text }}</span>
            <template v-else>{{ s.text }}</template>
        </template>
    </div>

    <!-- 算式：一步一行 -->
    <div v-else-if="el.t === 'calc'" class="t-calc">
        <MathText v-for="(l, i) in el.lines" :key="i" tag="div" class="ink calc-line" :text="l" :style="{ animationDelay: `${i * 0.45}s` }" />
    </div>

    <TalkFigure v-else-if="FIGURES.includes(el.t)" :el="el" />

    <!-- 生字：田字格 + 拼音 + 笔顺 -->
    <TalkChars v-else-if="el.t === 'chars' && el.chars?.length" :items="el.chars" @say="(t: string) => $emit('say-zh', t)" />

    <!-- 英语单词卡 -->
    <div v-else-if="el.t === 'words'" class="t-words">
        <button v-for="(w, i) in el.words" :key="i" type="button" class="wcard ink" :style="{ animationDelay: `${i * 0.25}s` }" :aria-label="`听：${w.en}`" @click="$emit('say-en', w.en)">
            <span v-if="w.emoji" class="w-emoji" aria-hidden="true">{{ w.emoji }}</span>
            <b class="w-en">{{ w.en }}</b>
            <span v-if="w.ipa" class="w-ipa">{{ w.ipa }}</span>
            <span v-if="w.zh" class="w-zh">{{ w.zh }}</span>
        </button>
    </div>

    <!-- 自然拼读：字母组合标红 -->
    <div v-else-if="el.t === 'phonics'" class="t-phonics">
        <div class="ph-head ink">
            <b class="ph-letters">{{ el.letters }}</b>
            <span v-if="el.sound" class="ph-sound">{{ el.sound }}</span>
        </div>
        <div class="ph-words">
            <button v-for="(w, i) in el.items" :key="i" type="button" class="ph-word ink" :style="{ animationDelay: `${0.3 + i * 0.25}s` }" :aria-label="`听：${w}`" @click="$emit('say-en', w)">
                <span v-for="(s, j) in letterParts(w, el.letters ?? '')" :key="j" :class="{ hit: s.hit }">{{ s.t }}</span>
            </button>
        </div>
    </div>

    <!-- 摆实物 -->
    <figure v-else-if="el.t === 'objects'" class="t-objects">
        <div class="groups">
            <span v-for="(g, i) in el.groups" :key="i" class="group ink" :style="{ animationDelay: `${i * 0.3}s` }">
                <span v-for="k in g.count" :key="k" class="obj">{{ g.emoji }}</span>
            </span>
        </div>
        <figcaption v-if="el.text" class="ink" :style="{ animationDelay: `${(el.groups?.length ?? 0) * 0.3}s` }">{{ el.text }}</figcaption>
    </figure>

    <!-- 表格 -->
    <table v-else-if="el.t === 'table'" class="t-table ink">
        <thead v-if="el.head?.length">
            <tr>
                <th v-for="(h, i) in el.head" :key="i">{{ h }}</th>
            </tr>
        </thead>
        <tbody>
            <tr v-for="(r, i) in el.rows" :key="i">
                <td v-for="(c, j) in r" :key="j"><MathText :text="c" /></td>
            </tr>
        </tbody>
    </table>

    <!-- 方框 + 箭头 -->
    <figure v-else-if="el.t === 'flow'" class="t-flow">
        <div class="flow-row">
            <template v-for="(it, i) in el.items" :key="i">
                <span v-if="i" class="arrow ink" :style="{ animationDelay: `${i * 0.35 - 0.15}s` }" aria-hidden="true">→</span>
                <span class="box ink" :style="{ animationDelay: `${i * 0.35}s`, '--pen': PENS[i % PENS.length] }">{{ it }}</span>
            </template>
        </div>
        <figcaption v-if="el.text">{{ el.text }}</figcaption>
    </figure>

    <!-- 古诗 -->
    <div v-else-if="el.t === 'poem'" class="t-poem">
        <div v-if="el.title" class="p-title ink">{{ el.title }}</div>
        <div v-if="el.author" class="p-author ink">{{ el.author }}</div>
        <div v-for="(l, i) in el.lines" :key="i" class="p-line ink" :style="{ animationDelay: `${0.3 + i * 0.4}s` }">{{ l }}</div>
    </div>

    <!-- 英语对话：点一句听一句 -->
    <div v-else-if="el.t === 'en'" class="t-en">
        <button v-for="(l, i) in el.dialog" :key="i" type="button" class="en-line ink" :style="{ animationDelay: `${i * 0.35}s` }" :aria-label="`听：${l.en}`" @click="$emit('say-en', l.en)">
            <span class="en">
                <b v-if="l.speaker">{{ l.speaker }}:</b>
                {{ l.en }}
            </span>
            <span v-if="l.zh" class="zh">{{ l.zh }}</span>
        </button>
    </div>

    <!-- 情境图：画好了显示图；正在画显示占位 -->
    <figure v-else-if="el.t === 'image' && (el.url || el.status === 'pending')" class="t-image ink">
        <img v-if="el.url" :src="mediaUrl(el.url)" :alt="el.alt || '情境图'" loading="lazy" />
        <div v-else class="img-wait">🎨 正在画图…</div>
        <figcaption v-if="el.alt">{{ el.alt }}</figcaption>
    </figure>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import type { TalkEl } from '@/api/course';
import MathText from '@/components/course/MathText.vue';
import TalkFigure from './TalkFigure.vue';

/** 生字卡要用拼音库和笔顺库，用到时才加载 */
const TalkChars = defineAsyncComponent(() => import('./TalkChars.vue'));

/** 板书上的一个元素 */
const props = defineProps<{ el: TalkEl }>();
defineEmits<{ (e: 'say-en', text: string): void; (e: 'say-zh', text: string): void }>();
/** 由程序画的图 */
const FIGURES: TalkEl['t'][] = ['vertical', 'bars', 'numberline', 'shape', 'fraction', 'grid', 'chart', 'clock', 'money'];

/** 单词按字母组合切开，组合部分标出来 */
const letterParts = (word: string, letters: string) => {
    const out: { t: string; hit: boolean }[] = [];
    const lw = word.toLowerCase();
    let i = 0;
    while (letters && i < word.length) {
        const j = lw.indexOf(letters, i);
        if (j < 0) break;
        if (j > i) out.push({ t: word.slice(i, j), hit: false });
        out.push({ t: word.slice(j, j + letters.length), hit: true });
        i = j + letters.length;
    }
    if (i < word.length) out.push({ t: word.slice(i), hit: false });
    return out;
};
const PENS = ['var(--tk-pen-0, #2f6fd6)', 'var(--tk-pen-1, #e0533d)', 'var(--tk-pen-2, #2a9d6f)', 'var(--tk-pen-3, #8a5cd0)', 'var(--tk-pen-4, #d98a00)', 'var(--tk-pen-5, #2b2b2b)'];

/** 后端给的 /media/... 要接上接口地址（开发时网页和后端不在一个端口） */
const mediaUrl = (u: string) => (/^https?:/.test(u) ? u : import.meta.env.VITE_API_BASE.replace(/\/$/, '') + u);

/** 文字切成片：要划重点、要圈的词单独成片 */
const segs = computed(() => {
    const text = props.el.text ?? '';
    const marks = [...(props.el.mark ?? []).map((w) => ({ w, cls: 'hl' })), ...(props.el.circle ?? []).map((w) => ({ w, cls: 'circle' }))];
    const out: { text: string; cls: string }[] = [];
    let rest = text;
    while (rest) {
        let best: { i: number; w: string; cls: string } | null = null;
        for (const m of marks) {
            const i = rest.indexOf(m.w);
            if (m.w && i >= 0 && (!best || i < best.i)) best = { i, ...m };
        }
        if (!best) {
            out.push({ text: rest, cls: '' });
            break;
        }
        if (best.i) out.push({ text: rest.slice(0, best.i), cls: '' });
        out.push({ text: best.w, cls: best.cls });
        rest = rest.slice(best.i + best.w.length);
    }
    return out;
});
</script>

<style scoped>
.ink {
    opacity: 0;
    animation: ink 0.7s ease-out forwards;
}
@keyframes ink {
    from {
        opacity: 0;
        clip-path: inset(0 100% 0 0);
    }
    to {
        opacity: 1;
        clip-path: inset(0 0 0 0);
    }
}
.t-text {
    font-family: var(--talk-font);
    color: var(--tk-ink, #2b2b2b);
    line-height: 1.6;
    white-space: pre-wrap;
}
.size-title {
    font-size: 26px;
    font-weight: 700;
}
.size-big {
    font-size: 22px;
}
.size-normal {
    font-size: 18px;
}
.size-small {
    font-size: 15px;
    color: var(--tk-ink-2, #555);
}
/* 荧光笔：从左往右涂上去 */
.hl {
    background: linear-gradient(transparent 45%, var(--tk-hi, rgba(255, 213, 0, 0.55)) 45%, var(--tk-hi, rgba(255, 213, 0, 0.55)) 92%, transparent 92%) no-repeat;
    background-size: 0 100%;
    animation: hl 0.6s ease-out forwards;
}
@keyframes hl {
    to {
        background-size: 100% 100%;
    }
}
/* 红笔圈词 */
.circle {
    position: relative;
    display: inline-block;
}
.circle::after {
    content: '';
    position: absolute;
    inset: -3px -7px;
    border: 2px solid var(--tk-red, #e0533d);
    border-radius: 50%;
    transform: rotate(-3deg) scale(0.4);
    opacity: 0;
    animation: circle 0.45s ease-out forwards;
    animation-delay: inherit;
}
@keyframes circle {
    to {
        transform: rotate(-3deg) scale(1);
        opacity: 1;
    }
}
.t-calc {
    font-size: 22px;
    line-height: 1.7;
    color: var(--tk-ink, #2b2b2b);
}
.t-objects {
    margin: 0;
}
.groups {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}
.group {
    display: inline-flex;
    flex-wrap: wrap;
    max-width: 150px;
    gap: 2px;
    padding: 6px 8px;
    border: 2px dashed var(--tk-blue-line, #9bb8e6);
    border-radius: 14px;
    font-size: 22px;
    line-height: 1.2;
}
.t-objects figcaption,
.t-flow figcaption,
.t-image figcaption {
    margin-top: 6px;
    font-family: var(--talk-font);
    font-size: 15px;
    color: var(--tk-ink-2, #555);
}
.t-table {
    border-collapse: collapse;
    font-family: var(--talk-font);
    font-size: 16px;
}
.t-table th,
.t-table td {
    border: 1.5px solid var(--tk-ink-2, #555);
    padding: 4px 12px;
    text-align: center;
}
.t-table th {
    background: var(--tk-blue-a08, rgba(47, 111, 214, 0.08));
}
.flow-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.box {
    padding: 6px 12px;
    border: 2px solid var(--pen);
    border-radius: 6px;
    font-family: var(--talk-font);
    font-size: 17px;
    color: var(--tk-ink, #2b2b2b);
    background: var(--tk-paper, #fff);
}
.arrow {
    font-size: 20px;
    color: var(--tk-ink-2, #555);
}
.t-poem {
    font-family: var(--talk-font);
    text-align: center;
    color: var(--tk-ink, #2b2b2b);
}
.p-title {
    font-size: 24px;
    font-weight: 700;
}
.p-author {
    font-size: 15px;
    color: var(--tk-muted, #666);
    margin-bottom: 4px;
}
.p-line {
    font-size: 21px;
    line-height: 1.8;
    letter-spacing: 0.08em;
}
.t-en {
    display: grid;
    gap: 6px;
}
.en-line {
    display: grid;
    gap: 2px;
    padding: 4px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    text-align: left;
    cursor: pointer;
    font: inherit;
}
.en-line:hover {
    background: var(--tk-blue-a08, rgba(47, 111, 214, 0.07));
}
.en-line .en {
    font-family: 'Segoe Print', 'Comic Sans MS', 'Chalkboard SE', var(--talk-font);
    font-size: 18px;
    color: var(--tk-blue-strong, #1f3f8a);
}
.en-line .en b {
    color: var(--tk-red, #e0533d);
    font-weight: 600;
}
.en-line .zh {
    font-family: var(--talk-font);
    font-size: 14px;
    color: var(--tk-muted, #777);
}
.t-words {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}
.wcard {
    display: grid;
    justify-items: center;
    gap: 2px;
    min-width: 92px;
    padding: 8px 12px;
    border: 2px solid var(--tk-blue-line, #d6e2f5);
    border-radius: 14px;
    background: var(--tk-paper, #fff);
    cursor: pointer;
    font: inherit;
}
.wcard:hover {
    border-color: var(--tk-blue, #2f6fd6);
}
.w-emoji {
    font-size: 30px;
    line-height: 1.1;
}
.w-en {
    font-family: 'Segoe Print', 'Comic Sans MS', 'Chalkboard SE', var(--talk-font);
    font-size: 19px;
    color: var(--tk-blue-strong, #1f3f8a);
}
.w-ipa {
    font-family: 'Segoe UI', 'Lucida Sans Unicode', sans-serif;
    font-size: 13px;
    color: var(--tk-muted, #777);
}
.w-zh {
    font-family: var(--talk-font);
    font-size: 14px;
    color: var(--tk-ink-2, #555);
}
.t-phonics {
    display: grid;
    gap: 8px;
}
.ph-head {
    display: flex;
    align-items: baseline;
    gap: 12px;
}
.ph-letters {
    font-family: 'Segoe Print', 'Comic Sans MS', var(--talk-font);
    font-size: 34px;
    color: var(--tk-red, #e0533d);
}
.ph-sound {
    font-family: 'Segoe UI', 'Lucida Sans Unicode', sans-serif;
    font-size: 20px;
    color: var(--tk-blue, #2f6fd6);
}
.ph-words {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.ph-word {
    padding: 4px 12px;
    border: 2px solid var(--tk-line, #e6dcc4);
    border-radius: 10px;
    background: var(--tk-paper, #fff);
    font-family: 'Segoe Print', 'Comic Sans MS', var(--talk-font);
    font-size: 20px;
    color: var(--tk-ink, #2b2b2b);
    cursor: pointer;
}
.ph-word .hit {
    color: var(--tk-red, #e0533d);
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 4px;
}
.t-image {
    margin: 0;
}
.t-image img {
    display: block;
    width: 100%;
    max-width: 380px;
    border-radius: 10px;
    mix-blend-mode: multiply;
}
.img-wait {
    display: grid;
    place-items: center;
    width: 100%;
    max-width: 380px;
    aspect-ratio: 3 / 2;
    border: 2px dashed var(--tk-line, #d8cfb8);
    border-radius: 10px;
    color: var(--tk-muted, #9a8f74);
    font-size: 15px;
}
@media (prefers-reduced-motion: reduce) {
    .ink,
    .hl,
    .circle::after {
        animation: none;
        opacity: 1;
        background-size: 100% 100%;
        transform: rotate(-3deg);
    }
}
</style>
