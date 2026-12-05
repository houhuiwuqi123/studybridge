<template>
    <svg class="views-grid" :width="w" :height="h" :viewBox="`-3 -3 ${w + 6} ${h + 6}`" role="img" :aria-label="label">
        <template v-for="(row, r) in grid" :key="r">
            <rect v-for="(on, c) in row" v-show="on" :key="c" :x="c * cell" :y="r * cell" :width="cell" :height="cell" :fill="color" :stroke="edge" stroke-width="2" rx="2" />
        </template>
    </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { projectCubes } from '../views';
import { shade } from '../faces';
import type { Dir } from '../types';

/** 小正方体从某个方向看到的形状（平面方格图） */
const props = withDefaults(defineProps<{ cubes: number[][]; dir: Dir; cell?: number; color?: string; label?: string }>(), { cell: 30, color: '#7fb4ea', label: '' });
const grid = computed(() => projectCubes(props.cubes, props.dir));
const w = computed(() => (grid.value[0]?.length ?? 0) * props.cell);
const h = computed(() => grid.value.length * props.cell);
const edge = computed(() => shade(props.color, -0.45));
</script>

<style scoped>
.views-grid {
    display: block;
    overflow: visible;
}
</style>
