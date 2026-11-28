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

    <TalkFigure v-else-if="['vertical', 'bars', 'numberline', 'shape'].includes(el.t)" :el="el" />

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
import { computed } from 'vue';
import type { TalkEl } from '@/api/course';
import MathText from '@/components/course/MathText.vue';
import TalkFigure from './TalkFigure.vue';

/** 板书上的一个元素 */
const props = defineProps<{ el: TalkEl }>();
defineEmits<{ (e: 'say-en', text: string): void }>();
const PENS = ['#2f6fd6', '#e0533d', '#2a9d6f', '#8a5cd0', '#d98a00', '#2b2b2b'];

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
    color: #2b2b2b;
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
    color: #555;
}
/* 荧光笔：从左往右涂上去 */
.hl {
    background: linear-gradient(transparent 45%, rgba(255, 213, 0, 0.55) 45%, rgba(255, 213, 0, 0.55) 92%, transparent 92%) no-repeat;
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
    border: 2px solid #e0533d;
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
    color: #2b2b2b;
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
    border: 2px dashed #9bb8e6;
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
    color: #555;
}
.t-table {
    border-collapse: collapse;
    font-family: var(--talk-font);
    font-size: 16px;
}
.t-table th,
.t-table td {
    border: 1.5px solid #555;
    padding: 4px 12px;
    text-align: center;
}
.t-table th {
    background: rgba(47, 111, 214, 0.08);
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
    color: #2b2b2b;
    background: #fff;
}
.arrow {
    font-size: 20px;
    color: #555;
}
.t-poem {
    font-family: var(--talk-font);
    text-align: center;
    color: #2b2b2b;
}
.p-title {
    font-size: 24px;
    font-weight: 700;
}
.p-author {
    font-size: 15px;
    color: #666;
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
    background: rgba(47, 111, 214, 0.07);
}
.en-line .en {
    font-family: 'Segoe Print', 'Comic Sans MS', 'Chalkboard SE', var(--talk-font);
    font-size: 18px;
    color: #1f3f8a;
}
.en-line .en b {
    color: #e0533d;
    font-weight: 600;
}
.en-line .zh {
    font-family: var(--talk-font);
    font-size: 14px;
    color: #777;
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
    border: 2px dashed #d8cfb8;
    border-radius: 10px;
    color: #9a8f74;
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
