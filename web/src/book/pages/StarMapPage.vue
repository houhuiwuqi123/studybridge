<template>
    <div class="map">
        <svg viewBox="0 0 600 800" class="lines" aria-hidden="true">
            <!-- 星图的框和刻度：像一张折起来的天文图版 -->
            <rect x="28" y="28" width="544" height="744" rx="10" fill="none" :stroke="color" stroke-width="2" opacity=".35" />
            <rect x="38" y="38" width="524" height="724" rx="6" fill="none" :stroke="color" stroke-width="1" opacity=".25" stroke-dasharray="2 6" />
            <circle v-for="d in dots" :key="d[0] + '-' + d[1]" :cx="d[0]" :cy="d[1]" :r="d[2]" fill="#fff8dc" opacity=".7" />
            <line
                v-for="(l, i) in links"
                :key="i"
                :x1="l.a[0]"
                :y1="l.a[1]"
                :x2="l.b[0]"
                :y2="l.b[1]"
                :stroke="l.lit ? '#f5c542' : '#9aa7c2'"
                :stroke-width="l.lit ? 5 : 3"
                :stroke-dasharray="l.lit ? undefined : '8 8'"
                stroke-linecap="round"
            />
            <text x="300" y="70" text-anchor="middle" class="plate" :fill="color">{{ plate }}</text>
            <text x="300" y="752" text-anchor="middle" class="legend">★ 金色 = 点亮了　☆ 白色 = 可以学　🔒 灰色 = 先点亮连着它的星</text>
        </svg>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/**
 * 星图页（平铺在右页上）：知识星之间的连线、图版框、小字图例；星星本身是立起来的纸片（在跨页的 items 里）。
 * nodes 的坐标是这一页里的坐标（600 × 800）
 */
const props = defineProps<{ nodes: { id: string; x: number; y: number; needs: string[]; lit: boolean }[]; color: string; plate: string; side?: string; flat?: boolean }>();

const links = computed(() => {
    const at = new Map(props.nodes.map((n) => [n.id, n]));
    const out: { a: [number, number]; b: [number, number]; lit: boolean }[] = [];
    for (const n of props.nodes)
        for (const id of n.needs) {
            const m = at.get(id);
            if (m) out.push({ a: [m.x, m.y], b: [n.x, n.y], lit: m.lit && n.lit });
        }
    return out;
});
// 背景里的小星点（固定的，不随机，翻页时不跳）
const dots = Array.from({ length: 46 }, (_, i) => [50 + ((i * 137) % 500), 90 + ((i * 89) % 620), 1 + (i % 3) * 0.8] as [number, number, number]);
</script>

<style scoped>
.map {
    position: absolute;
    inset: 0;
    pointer-events: none;
}
.lines {
    width: 100%;
    height: 100%;
}
.plate {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 4px;
}
.legend {
    font-size: 13px;
    fill: #c9cfe0;
}
</style>
