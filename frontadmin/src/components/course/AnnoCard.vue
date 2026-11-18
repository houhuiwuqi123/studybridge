<template>
    <div class="anno-card" role="region" :aria-label="`${term} 的批注`">
        <div class="ac-head">
            <b>{{ term }}</b>
            <button v-if="reading" type="button" class="ac-read" :aria-label="`读一读：${reading}`" @click="emit('read')">🔊 读一读</button>
            <button type="button" class="ac-close" aria-label="收起" @click="emit('close')">✕</button>
        </div>

        <section v-if="translation" class="ac-sec">
            <h4><i class="dot note" />这句话的意思</h4>
            <p>{{ translation }}</p>
        </section>

        <section v-if="notes.length" class="ac-sec">
            <h4><i class="dot note" />注释</h4>
            <p v-for="n in notes" :key="n">{{ n }}</p>
        </section>

        <section v-if="points.length" class="ac-sec">
            <h4><i class="dot point" />知识总结</h4>
            <div v-for="p in points" :key="p.id" class="ac-point">
                <div class="ac-ptitle">
                    <b>{{ p.title }}</b>
                    <span class="ac-kind" :style="{ color: POINT_KINDS[p.kind].color, borderColor: POINT_KINDS[p.kind].color }">{{ POINT_KINDS[p.kind].label }}</span>
                    <span v-if="p.level === 2" class="ac-key">重点</span>
                </div>
                <p>{{ p.detail }}</p>
                <div v-if="itemsOf(p).length" class="ac-items">
                    <button v-for="(it, k) in itemsOf(p)" :key="k" type="button" class="ac-item" :class="{ en: english }" :aria-label="`听：${it}`" @click="emit('say', it)">{{ it }}</button>
                </div>
            </div>
        </section>

        <section v-if="tips.length" class="ac-sec">
            <h4><i class="dot tip" />注意事项</h4>
            <ul>
                <li v-for="t in tips" :key="t">{{ t }}</li>
            </ul>
        </section>

        <section v-if="links.length" class="ac-sec">
            <h4><i class="dot link" />知识关联</h4>
            <button v-for="l in links" :key="l.point_id" type="button" class="ac-link" @click="emit('link', l)">
                <span class="ac-rel">{{ l.relation === 'before' ? '前面学过' : '后面会学' }}</span>
                <span>{{ l.title }}</span>
                <span class="ac-where">{{ l.where }} ›</span>
            </button>
        </section>
    </div>
</template>

<script setup lang="ts">
import type { CoursePoint, PointLink } from '@/api/course';
import { POINT_KINDS } from '@/utils/course';

/** 点了正文里的下划线以后展开的框：注释、知识总结、注意事项、知识关联（只显示有内容的部分） */
defineProps<{ term: string; notes: string[]; points: CoursePoint[]; tips: string[]; links: PointLink[]; english?: boolean; translation?: string; reading?: string }>();
const emit = defineEmits<{ close: []; say: [string]; read: []; link: [PointLink] }>();
/** 条目给孩子看的样子：单词“apple|苹果|🍎”显示“apple 苹果”，算式只显示题目 */
const itemsOf = (p: CoursePoint) =>
    p.items
        .filter((x) => x.trim())
        .slice(0, 12)
        .map((x) => (p.kind === 'calc' ? x.split('=')[0].trim() : x.split('|').slice(0, 2).join(' ').trim()));
</script>

<style scoped>
.anno-card {
    --hei: -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
    padding: 16px 18px 18px;
    font-family: var(--hei);
    font-size: 15px;
    line-height: 1.75;
    color: var(--sb-text);
    text-indent: 0;
    letter-spacing: 0;
}
.ac-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 4px;
}
.ac-head b {
    font-size: 17px;
}
.ac-read {
    margin-left: auto;
    border: 1px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text-2);
    border-radius: 999px;
    padding: 1px 10px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.ac-read + .ac-close {
    margin-left: 0;
}
.ac-close {
    margin-left: auto;
    font-size: 16px !important;
    border: none;
    background: none;
    color: var(--sb-text-3);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.ac-sec {
    padding-top: 10px;
    margin-top: 10px;
    border-top: 1px dashed var(--sb-border-strong);
}
.ac-sec h4 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--sb-text-3);
}
.dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
}
.dot.note {
    background: #4dabf7;
}
.dot.point {
    background: #fab005;
}
.dot.tip {
    background: #ff8787;
}
.dot.link {
    background: #69db7c;
}
.ac-sec p {
    margin: 0 0 6px;
}
.ac-point + .ac-point {
    margin-top: 10px;
}
.ac-ptitle {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    margin-bottom: 2px;
}
.ac-kind,
.ac-key {
    font-size: 12px;
    line-height: 18px;
    padding: 0 6px;
    border: 1px solid;
    border-radius: 4px;
}
.ac-key {
    color: #e8590c;
    border-color: #ffc078;
    background: #fff4e6;
}
.ac-point p {
    color: var(--sb-text-2);
}
.ac-items {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.ac-item {
    border: 1px solid var(--sb-border-strong);
    background: var(--sb-paper);
    color: var(--sb-text);
    border-radius: 6px;
    padding: 1px 10px;
    font-family: 'KaiTi', 'STKaiti', 'Kaiti SC', '楷体', serif;
    font-size: 17px;
    cursor: pointer;
}
.ac-item.en {
    font-family: var(--sb-font-en);
    font-size: 15px;
}
.ac-item:hover {
    border-color: var(--sb-primary);
}
.ac-sec ul {
    margin: 0;
    padding-left: 18px;
}
.ac-link {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    padding: 6px 10px;
    margin-bottom: 4px;
    border: none;
    border-radius: 8px;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.ac-link:hover {
    background: var(--sb-primary-soft);
}
.ac-rel {
    flex: none;
    font-size: 12px;
    color: var(--sb-primary-strong);
}
.ac-where {
    margin-left: auto;
    flex: none;
    font-size: 13px;
    color: var(--sb-text-3);
}
</style>
