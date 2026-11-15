<template>
    <div class="player">
        <!-- 上传的视频：进度准确，只累计真正在播放的时间（拖动进度条不算） -->
        <video
            v-if="mode === 'upload'"
            ref="videoRef"
            class="media"
            :src="video.file_url"
            controls
            controlslist="nodownload noplaybackrate"
            disablepictureinpicture
            playsinline
            preload="metadata"
            @loadedmetadata="onMeta"
            @timeupdate="onTime"
            @play="playing = true"
            @pause="playing = false"
            @ended="playing = false"
        />

        <!-- B 站：官方外链播放器，跨域读不到进度，打开且页面可见时按秒累计 -->
        <iframe
            v-else-if="mode === 'bilibili' && active"
            :key="frameKey"
            class="media"
            :src="bilibiliPlayer(video.bvid, video.page, frameStart)"
            title="B 站视频"
            allow="fullscreen; encrypted-media"
            allowfullscreen
            referrerpolicy="no-referrer-when-downgrade"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        />

        <div v-else class="media placeholder">
            <span class="ph-emoji">{{ video.cover }}</span>
            <template v-if="mode === 'paused'">
                <b>{{ pausedText }}</b>
            </template>
            <template v-else>
                <b>{{ video.source === 'bilibili' ? '这个视频还没有填写 B 站地址' : '这个视频还没有上传文件' }}</b>
                <span class="muted">请爸爸妈妈到「视频管理」里补充{{ video.source === 'bilibili' ? ' B 站链接' : '视频文件' }}</span>
                <n-button v-if="isMock" size="small" round secondary :type="simulating ? 'warning' : 'primary'" @click="toggleSimulate">
                    {{ simulating ? '⏸ 暂停模拟' : '⏩ 演示：20 倍速模拟播放' }}
                </n-button>
                <span v-if="isMock && simulated" class="muted">已模拟播放到 {{ clock(simulated) }} / {{ clock(video.duration) }}</span>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Video } from '@/api/video';
import { bilibiliPlayer, clock } from '@/utils/video';

const props = withDefaults(
    defineProps<{
        video: Video;
        /** 从这里开始播放（秒） */
        start?: number;
        /** false 时暂停（休息提醒、时间用完）：本地视频暂停，B 站播放器卸载 */
        active?: boolean;
        pausedText?: string;
    }>(),
    { start: 0, active: true, pausedText: '先休息一下' },
);
const emit = defineEmits<{
    /** 新增的观看秒数（本地视频为真实播放时间，B 站为打开时长） */
    watch: [seconds: number];
    position: [seconds: number];
    /** 读取到本地视频的真实时长 */
    duration: [seconds: number];
}>();

const isMock = import.meta.env.VITE_MOCK === 'true';
const hasMedia = computed(() => (props.video.source === 'bilibili' ? !!props.video.bvid : !!props.video.file_url));
const mode = computed(() => {
    if (!hasMedia.value) return 'empty';
    if (props.video.source === 'upload') return 'upload';
    return props.active ? 'bilibili' : 'paused';
});

// ---------------------------------------------------------------- 本地视频
const videoRef = ref<HTMLVideoElement | null>(null);
const playing = ref(false);
let lastTime = -1;
const onMeta = () => {
    const v = videoRef.value!;
    if (Number.isFinite(v.duration)) emit('duration', Math.round(v.duration));
    // 上次看到快结尾的从头开始
    if (props.start > 0 && props.start < v.duration - 5) v.currentTime = props.start;
    lastTime = v.currentTime;
};
let carry = 0;
const onTime = () => {
    const v = videoRef.value!;
    const d = v.currentTime - lastTime;
    lastTime = v.currentTime;
    // 正常播放时两次 timeupdate 间隔约 0.25 秒；跳转、倒退不计
    if (!v.paused && d > 0 && d < 1.5) {
        carry += d;
        if (carry >= 1) {
            const n = Math.floor(carry);
            carry -= n;
            emit('watch', n);
        }
    }
    emit('position', Math.floor(v.currentTime));
};

// ---------------------------------------------------------------- B 站：打开且页面可见时按秒累计
let timer = 0;
const opened = ref(0);
const frameStart = ref(props.start);
const frameKey = ref(0);
const tick = () => {
    if (mode.value !== 'bilibili' || document.visibilityState !== 'visible') return;
    opened.value++;
    emit('watch', 1);
    emit('position', frameStart.value + opened.value);
};

// ---------------------------------------------------------------- 演示：没有真实视频时模拟播放
const simulating = ref(false);
const simulated = ref(0);
let simTimer = 0;
const toggleSimulate = () => {
    simulating.value = !simulating.value;
    clearInterval(simTimer);
    if (simulating.value)
        simTimer = window.setInterval(() => {
            if (!props.active) return;
            if (simulated.value >= props.video.duration) {
                simulating.value = false;
                clearInterval(simTimer);
                return;
            }
            simulated.value++;
            emit('watch', 1);
            emit('position', simulated.value);
        }, 50);
};

watch(
    () => props.active,
    (on) => {
        if (!on) {
            videoRef.value?.pause();
            // B 站播放器卸载后，再次打开时从估算的位置继续
            frameStart.value += opened.value;
            opened.value = 0;
        } else frameKey.value++;
    },
);

/** 跳到某个时间：本地视频直接定位，B 站重新加载播放器 */
const seek = (t: number) => {
    if (mode.value === 'upload' && videoRef.value) {
        videoRef.value.currentTime = t;
        lastTime = t;
        videoRef.value.play().catch(() => undefined);
    } else if (mode.value === 'bilibili') {
        frameStart.value = t;
        opened.value = 0;
        frameKey.value++;
    }
};
const pause = () => videoRef.value?.pause();
defineExpose({ seek, pause, canSeek: computed(() => mode.value === 'upload' || mode.value === 'bilibili') });

onMounted(() => {
    timer = window.setInterval(tick, 1000);
});
onBeforeUnmount(() => {
    clearInterval(timer);
    clearInterval(simTimer);
});
</script>

<style scoped>
.player {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #111;
    border-radius: 14px;
    overflow: hidden;
}
.media {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    background: #111;
}
.placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 16px;
    text-align: center;
    color: var(--sb-fill);
    background: linear-gradient(135deg, #343a40, #1c1f23);
}
.placeholder .muted {
    color: var(--sb-text-4);
    font-size: 13px;
}
.ph-emoji {
    font-size: 64px;
    line-height: 1.1;
}
</style>
