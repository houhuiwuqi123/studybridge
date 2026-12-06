<template>
    <router-view />
    <!-- 只用横屏：平板竖着拿时盖一层提示（网页在 Safari 里锁不了屏幕方向；能锁的环境顺手锁上） -->
    <div class="turn-tip" aria-live="polite">
        <div class="turn-ipad">📱</div>
        <b>把平板横过来吧</b>
        <span>小书房横着用，看得更清楚</span>
    </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';

onMounted(() => {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    o?.lock?.('landscape').catch(() => undefined);
});
</script>

<style scoped>
.turn-tip {
    display: none;
}
/* 触屏设备竖着拿（电脑把窗口拉窄不算） */
@media (orientation: portrait) and (pointer: coarse) {
    .turn-tip {
        position: fixed;
        inset: 0;
        z-index: 10000;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        background: #f3e6cf;
        color: #3a2c1c;
        text-align: center;
    }
    .turn-tip b {
        font-size: 30px;
        letter-spacing: 2px;
    }
    .turn-tip span {
        font-size: 18px;
        color: #7a6650;
    }
    .turn-ipad {
        font-size: 96px;
        animation: turn 2.4s ease-in-out infinite;
    }
}
@keyframes turn {
    0%,
    25% {
        transform: rotate(0deg);
    }
    55%,
    100% {
        transform: rotate(-90deg);
    }
}
@media (prefers-reduced-motion: reduce) {
    .turn-ipad {
        animation: none;
        transform: rotate(-90deg);
    }
}
</style>
