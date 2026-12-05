<template>
    <div v-if="print.t === 'title'" class="p-title">
        <h2>{{ print.text }}</h2>
        <p v-if="print.sub">{{ print.sub }}</p>
    </div>
    <p v-else-if="print.t === 'text'" class="p-text" :class="print.size ?? 'normal'">{{ print.text }}</p>
    <div v-else-if="print.t === 'tip'" class="p-tip">💡 {{ print.text }}</div>
    <div v-else-if="print.t === 'kicker'" class="p-kicker" :style="{ color: print.color }">{{ print.text }}</div>
    <div v-else-if="print.t === 'cards'" class="p-cards">
        <div v-for="(c, i) in print.items" :key="i" class="p-card" :style="{ transform: `rotate(${(i % 2 ? 0.8 : -0.7)}deg)` }">
            <b>{{ c.term }}</b><small v-if="c.en">{{ c.en }}</small>
            <p>{{ c.def }}</p>
        </div>
    </div>
    <div v-else-if="print.t === 'note'" class="p-note" :style="{ background: print.color }">
        <div class="p-note-head"><span v-if="print.icon">{{ print.icon }}</span>{{ print.title }}</div>
        <p>{{ print.text }}</p>
    </div>
    <ul v-else-if="print.t === 'list'" class="p-list">
        <li v-for="(x, i) in print.items" :key="i">{{ x }}</li>
    </ul>
    <figure v-else-if="print.t === 'img'" class="p-img">
        <div :style="{ width: `${print.w}px`, height: `${print.w / (assetCache[print.asset]?.ratio || 1)}px` }">
            <PaperImg :asset="print.asset" />
        </div>
        <figcaption v-if="print.label">{{ print.label }}</figcaption>
    </figure>
    <figure v-else-if="print.t === 'views'" class="p-views" :class="{ compact }">
        <ViewsGrid :cubes="print.cubes" :dir="print.dir" :cell="print.cell ?? (compact ? 24 : 30)" :color="print.color" />
        <figcaption v-if="print.label">{{ print.label }}</figcaption>
    </figure>
</template>

<script setup lang="ts">
import PaperImg from '../items/PaperImg.vue';
import ViewsGrid from './ViewsGrid.vue';
import { assetCache } from '../assets';
import type { Print } from '../types';

/** 印在纸上的一块内容 */
defineProps<{ print: Print; compact?: boolean }>();
</script>

<style scoped>
.p-title h2 {
    margin: 0;
    font-size: 40px;
    font-weight: 900;
    letter-spacing: 2px;
    color: var(--ink);
}
.p-title p {
    margin: 8px 0 0;
    font-size: 19px;
    color: var(--ink-2);
}
.p-text {
    margin: 0;
    line-height: 1.7;
    color: var(--ink);
}
.p-text.big {
    font-size: 28px;
    font-weight: 800;
}
.p-text.normal {
    font-size: 22px;
}
.p-text.small {
    font-size: 17px;
    color: var(--ink-2);
}
.p-tip {
    padding: 12px 16px;
    border-radius: 12px;
    background: #fff4c9;
    font-size: 19px;
    line-height: 1.6;
    box-shadow: 0 2px 0 #eedc9a;
    transform: rotate(-0.6deg);
}
.p-kicker {
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: var(--ink-2);
    border-bottom: 2px solid currentColor;
    padding-bottom: 4px;
    align-self: flex-start;
}
.p-cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
}
.p-card {
    padding: 10px 12px;
    border-radius: 6px;
    background: #fffdf6;
    box-shadow: 0 2px 0 #e6dcc4, 0 0 0 1px #eadfc6 inset;
}
.p-card b {
    font-size: 19px;
    margin-right: 6px;
}
.p-card small {
    font-size: 11px;
    letter-spacing: 1.5px;
    color: var(--ink-2);
    text-transform: uppercase;
}
.p-card p {
    margin: 4px 0 0;
    font-size: 15px;
    line-height: 1.5;
    color: var(--ink-2);
}
.p-note {
    padding: 12px 16px;
    border-radius: 10px;
    background: #e9f2fb;
    box-shadow: 0 2px 0 rgba(0, 0, 0, 0.08);
}
.p-note-head {
    font-size: 17px;
    font-weight: 900;
    display: flex;
    gap: 6px;
    align-items: center;
}
.p-note p {
    margin: 6px 0 0;
    font-size: 17px;
    line-height: 1.6;
}
.p-list {
    margin: 0;
    padding-left: 1.3em;
    font-size: 21px;
    line-height: 1.8;
}
.p-img,
.p-views {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}
figcaption {
    font-size: 18px;
    font-weight: 700;
    color: var(--ink-2);
}
.compact figcaption {
    font-size: 15px;
}
</style>
