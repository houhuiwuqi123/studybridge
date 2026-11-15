<template>
    <div class="wave" :class="{ simulated: !levels }" aria-hidden="true">
        <i v-for="(h, i) in heights" :key="i" :style="{ height: h + '%', animationDelay: `${(i % 6) * 0.09}s` }" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/** levels 为各频段音量（0~1）；为 null 时（没有麦克风权限）播放模拟动画 */
const props = defineProps<{ levels: number[] | null; bars?: number }>();

const count = computed(() => props.bars ?? 24);
const heights = computed(() =>
    props.levels ? props.levels.map((v) => Math.max(8, Math.min(100, v * 160))) : Array.from({ length: count.value }, () => 40),
);
</script>

<style scoped>
.wave {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 48px;
}
.wave i {
    display: block;
    width: 5px;
    border-radius: 3px;
    background: linear-gradient(180deg, var(--sb-primary-light), var(--sb-primary));
    transition: height 0.08s linear;
}
.simulated i {
    animation: wave 0.9s ease-in-out infinite alternate;
}
@keyframes wave {
    from {
        height: 12%;
    }
    to {
        height: 90%;
    }
}
@media (prefers-reduced-motion: reduce) {
    .simulated i {
        animation: none;
    }
}
</style>
