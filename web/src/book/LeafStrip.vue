<template>
    <!-- 翻动那张纸的一竖条；后面的条挂在前一条上，每条再多弯一点，整张纸就弯成弧形 -->
    <div class="strip" :class="dir === 1 ? 'fwd' : 'bwd'" :style="stripStyle">
        <div class="side front">
            <div class="inner" :style="{ left: `${-frontOff}px` }">
                <PageFace :spec="front.spec" :side="dir === 1 ? 'right' : 'left'" :flat-items="front.items" flat />
            </div>
            <i class="shade" :style="{ opacity: `calc(var(--shade) * ${0.35 + (0.65 * i) / n})` }" />
        </div>
        <div class="side back">
            <div class="inner" :style="{ left: `${-backOff}px` }">
                <PageFace :spec="back.spec" :side="dir === 1 ? 'left' : 'right'" :flat-items="back.items" flat />
            </div>
            <i class="shade back-shade" :style="{ opacity: `calc(var(--shade) * ${1 - (0.6 * i) / n})` }" />
        </div>
        <LeafStrip v-if="i + 1 < n" :i="i + 1" :n="n" :dir="dir" :front="front" :back="back" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PageFace from './pages/PageFace.vue';
import { PAGE_W, type PageSpec, type PopItem } from './types';

defineOptions({ name: 'LeafStrip' });

type Face = { spec: PageSpec; items?: PopItem[] };
const props = defineProps<{ i: number; n: number; dir: 1 | -1; front: Face; back: Face }>();

const w = computed(() => PAGE_W / props.n);
// 第 i 条（从书脊往外数）平放时在页面上的位置：往后翻 front 是右页、back 是新的左页；往前翻反过来
const frontOff = computed(() => (props.dir === 1 ? props.i * w.value : PAGE_W - (props.i + 1) * w.value));
const backOff = computed(() => (props.dir === 1 ? PAGE_W - (props.i + 1) * w.value : props.i * w.value));
const stripStyle = computed(() => {
    const first = props.i === 0;
    const left = props.dir === 1 ? (first ? 0 : w.value) : first ? PAGE_W - w.value : -w.value;
    return { width: `${w.value + 0.6}px`, left: `${left}px`, transform: `rotateY(${first ? 'var(--a0)' : 'var(--bend)'})` };
});
</script>

<style scoped>
.strip {
    position: absolute;
    top: 0;
    height: 800px;
    transform-style: preserve-3d;
}
.strip.fwd {
    transform-origin: 0 50%;
}
.strip.bwd {
    transform-origin: 100% 50%;
}
.side {
    position: absolute;
    inset: 0;
    overflow: hidden;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.side.back {
    transform: rotateY(180deg);
}
.inner {
    position: absolute;
    top: 0;
    width: 600px;
    height: 800px;
}
.shade {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: rgba(60, 40, 20, 0.5);
}
.back-shade {
    background: rgba(255, 255, 255, 0.4);
}
</style>
