<template>
    <div class="week-bars">
        <div class="legend">
            <span class="legend-item"><i class="swatch" :style="{ background: C_MAIN }" />主线</span>
            <span class="legend-item"><i class="swatch" :style="{ background: C_SIDE }" />支线</span>
        </div>
        <div class="plot" @mouseleave="hover = -1">
            <div class="grid">
                <div v-for="g in ticks" :key="g" class="grid-line" :style="{ bottom: (g / top) * 100 + '%' }">
                    <span>{{ g }}</span>
                </div>
            </div>
            <div class="cols">
                <div
                    v-for="(d, i) in days"
                    :key="d.date"
                    class="col"
                    tabindex="0"
                    :aria-label="`${weekday(d.date)} 主线 ${d.main_done} 个，支线 ${d.side_done} 个，共安排 ${d.total} 个`"
                    @mouseenter="hover = i"
                    @focus="hover = i"
                    @blur="hover = -1"
                >
                    <div class="stack" :style="{ height: ((d.main_done + d.side_done) / top) * 100 + '%' }">
                        <div v-if="d.side_done" class="seg side" :style="{ flexGrow: d.side_done, background: C_SIDE }" />
                        <div v-if="d.main_done" class="seg main" :style="{ flexGrow: d.main_done, background: C_MAIN }" />
                    </div>
                    <div v-if="hover === i" class="tip" :class="{ left: i > days.length / 2 }">
                        <div class="tip-title">{{ md(d.date) }} {{ weekday(d.date) }}</div>
                        <div class="tip-row"><i class="swatch" :style="{ background: C_MAIN }" />主线<b>{{ d.main_done }}</b></div>
                        <div class="tip-row"><i class="swatch" :style="{ background: C_SIDE }" />支线<b>{{ d.side_done }}</b></div>
                        <div class="tip-row muted">完成 {{ d.main_done + d.side_done }} / {{ d.total }} · {{ d.minutes }} 分钟</div>
                    </div>
                </div>
            </div>
        </div>
        <div class="x-axis">
            <span v-for="d in days" :key="d.date" :class="{ today: d.date === today }">{{ d.date === today ? '今天' : weekday(d.date) }}</span>
        </div>
        <!-- 屏幕阅读器使用的表格视图 -->
        <table class="sr-only">
            <caption>近 7 天完成任务数</caption>
            <tr><th>日期</th><th>主线</th><th>支线</th><th>安排</th></tr>
            <tr v-for="d in days" :key="d.date"><td>{{ d.date }}</td><td>{{ d.main_done }}</td><td>{{ d.side_done }}</td><td>{{ d.total }}</td></tr>
        </table>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { md, weekday, ymd } from '@/utils/study';

const props = defineProps<{ days: { date: string; main_done: number; side_done: number; total: number; minutes: number }[] }>();

// 分类色第 1、2 位（蓝 / 橙），已通过色觉缺陷区分度校验
const C_MAIN = '#2a78d6';
const C_SIDE = '#eb6834';

const today = ymd();
const hover = ref(-1);

/** 取 1 / 2 / 5 × 10^n 的整齐上限 */
const top = computed(() => {
    const m = Math.max(4, ...props.days.map((d) => d.main_done + d.side_done));
    const p = Math.pow(10, Math.floor(Math.log10(m)));
    return ([1, 2, 5, 10].find((k) => k * p >= m) ?? 10) * p;
});
const ticks = computed(() => [0, top.value / 2, top.value]);
</script>

<style scoped>
.legend {
    display: flex;
    gap: 16px;
    font-size: 12px;
    color: var(--sb-text-2);
    margin-bottom: 8px;
}
.legend-item,
.tip-row {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.swatch {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
}
.plot {
    position: relative;
    height: 160px;
    margin-left: 28px;
}
.grid-line {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid #ecebe7;
}
.grid-line span {
    position: absolute;
    left: -28px;
    width: 22px;
    text-align: right;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--sb-text-3);
    font-variant-numeric: tabular-nums;
}
.cols {
    position: absolute;
    inset: 0;
    display: flex;
    gap: 2px;
}
.col {
    flex: 1;
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    outline: none;
    border-radius: 6px;
}
.col:hover,
.col:focus-visible {
    background: rgba(42, 120, 214, 0.06);
}
.stack {
    width: min(28px, 60%);
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: height 0.3s ease;
}
.seg {
    min-height: 3px;
}
.seg:first-child {
    border-radius: 4px 4px 0 0;
}
.tip {
    position: absolute;
    bottom: calc(100% - 20px);
    left: 60%;
    z-index: 2;
    background: var(--sb-surface);
    border: 1px solid #e8e8e4;
    border-radius: 6px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
    padding: 6px 10px;
    font-size: 12px;
    color: var(--sb-text);
    white-space: nowrap;
    display: flex;
    flex-direction: column;
    gap: 2px;
    pointer-events: none;
}
.tip.left {
    left: auto;
    right: 60%;
}
.tip-title {
    color: var(--sb-text-2);
}
.tip-row b {
    margin-left: auto;
    padding-left: 12px;
    font-variant-numeric: tabular-nums;
}
.x-axis {
    display: flex;
    gap: 2px;
    margin-left: 28px;
    margin-top: 6px;
}
.x-axis span {
    flex: 1;
    text-align: center;
    font-size: 12px;
    color: var(--sb-text-3);
}
.x-axis .today {
    color: var(--sb-text);
    font-weight: 600;
}
.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}
</style>
