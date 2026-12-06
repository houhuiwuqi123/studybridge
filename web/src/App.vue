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
import { onBeforeUnmount, onMounted } from 'vue';

/**
 * 部署了新版本就换上：iPad（尤其是添加到主屏幕的）会把旧的 index.html 缓存很久。
 * 打开时、从后台切回来时取一下 version.json（不走缓存），和代码里的版本号不一样就带上新版本号重新打开（换了地址，缓存就不算了）；
 * 同一个新版本只重开一次，免得服务器上的文件没换全时来回刷新
 */
const TRIED = 'sb-reload-for';
async function checkVersion() {
    if (__BUILD_ID__ === 'dev') return;
    try {
        const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        const { id } = (await r.json()) as { id?: string };
        if (!id || id === __BUILD_ID__ || sessionStorage.getItem(TRIED) === id) return;
        sessionStorage.setItem(TRIED, id);
        // 只换 v，地址上别的参数（比如试镜头角度的 ?pitch=）留着
        const q = new URLSearchParams(location.search);
        q.set('v', id);
        location.replace(`${location.pathname}?${q}${location.hash}`);
    } catch {
        /* 断网时就用现在的 */
    }
}
const onVisible = () => document.visibilityState === 'visible' && void checkVersion();

onMounted(() => {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    o?.lock?.('landscape').catch(() => undefined);
    void checkVersion();
    document.addEventListener('visibilitychange', onVisible);
});
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));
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
