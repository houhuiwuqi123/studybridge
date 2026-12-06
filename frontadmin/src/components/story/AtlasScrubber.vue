<template>
    <div class="scrub">
        <div class="ctrl">
            <button type="button" class="play" :aria-label="playing ? '暂停' : '播放历史'" @click="togglePlay">{{ playing ? '⏸' : '▶' }}</button>
            <!-- 播放速度：播放中也能换，马上生效 -->
            <n-popselect :value="speed" :options="SPEED_OPTIONS" trigger="click" placement="top" @update:value="setSpeed">
                <button type="button" class="speed" :title="`播放速度 ${speed}×（点一下换）`" aria-label="播放速度">{{ speed }}×</button>
            </n-popselect>
        </div>

        <div ref="track" class="track" @pointerdown="onDown" @pointermove="onDrag" @pointerup="onUp" @pointercancel="onUp">
            <div class="myth" :style="{ width: pct(MYTH) }"><span>神话</span></div>
            <div v-for="(b, i) in cnBands" :key="'c' + i" class="band cn" :class="{ alt: i % 2, on: b.on }" :style="{ left: pct(b.x0), width: pct(b.x1 - b.x0) }" :title="b.name">
                <span v-if="b.fits">{{ b.name }}</span>
            </div>
            <div v-for="(b, i) in worldBands" :key="'w' + i" class="band world" :class="{ alt: i % 2, on: b.on }" :style="{ left: pct(b.x0), width: pct(b.x1 - b.x0) }" :title="b.name">
                <span v-if="b.fits">{{ b.name }}</span>
            </div>
            <!-- 每件大事 / 每个故事一根小刻线 -->
            <i v-for="m in marks" :key="m.key" class="mark" :class="[m.region, { story: m.story }]" :style="{ left: pct(m.x) }" />
            <div class="ticks">
                <span v-for="t in ticks" :key="t.y" :style="{ left: pct(t.x) }">{{ t.text }}</span>
            </div>
            <div class="handle" :style="{ left: pct(xOfYear(year)) }">
                <span class="h-label" :class="{ left: xOfYear(year) > 0.82, right: xOfYear(year) < 0.12 }">{{ year <= MYTH_YEAR ? '神话时代 · 盘古女娲 / 希腊北欧神话' : `${yearLabelOf(year)} · ${periodAt(CN_PERIODS, year)} / ${periodAt(WORLD_PERIODS, year)}` }}</span>
            </div>
        </div>

        <div class="year-box">
            <button type="button" aria-label="上一件大事" @click="step(-1)">‹</button>
            <input :value="year <= MYTH_YEAR ? '神话' : year" aria-label="年份（公元前填负数）" @change="onInput" @keydown.enter="($event.target as HTMLInputElement).blur()" />
            <span>年</span>
            <button type="button" aria-label="下一件大事" @click="step(1)">›</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { StoryRegion } from '@/api/story';
import { CN_PERIODS, MYTH_YEAR, WORLD_PERIODS, YEAR_TICKS, periodAt, tickText, yearLabelOf, yearPos, type Period } from '@/utils/story';

const props = defineProps<{ year: number; marks: { key: string; year: number | null; region: StoryRegion; story: boolean }[] }>();
const emit = defineEmits<{ 'update:year': [y: number] }>();

const MYTH = 0.05;
const pct = (v: number) => v * 100 + '%';
const xOfYear = (y: number) => (y <= MYTH_YEAR ? MYTH / 2 : MYTH + (1 - MYTH) * yearPos(y));
const yearOfX = (x: number) => {
    if (x < MYTH) return MYTH_YEAR;
    const p = (x - MYTH) / (1 - MYTH);
    let lo = -3000;
    let hi = 2026;
    for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (yearPos(mid) < p) lo = mid;
        else hi = mid;
    }
    return Math.round(lo);
};

const width = ref(900);
const track = ref<HTMLElement>();
let ro: ResizeObserver | null = null;
onMounted(() => {
    ro = new ResizeObserver(() => (width.value = track.value?.clientWidth ?? 900));
    if (track.value) ro.observe(track.value);
});

const bands = (list: Period[]) =>
    list.map(([name, start], i) => {
        const x0 = i === 0 ? MYTH : xOfYear(start);
        const x1 = xOfYear(list[i + 1]?.[1] ?? 2026);
        const end = list[i + 1]?.[1] ?? 99999;
        return { name, x0, x1, fits: (x1 - x0) * width.value > name.length * 12 + 6, on: props.year >= start && props.year < end };
    });
const cnBands = computed(() => bands(CN_PERIODS));
const worldBands = computed(() => bands(WORLD_PERIODS));
const ticks = computed(() => YEAR_TICKS.map((y) => ({ y, x: xOfYear(y), text: tickText(y) })));
const marks = computed(() => props.marks.map((m) => ({ ...m, x: m.year === null ? MYTH * (0.2 + 0.6 * ((m.key.charCodeAt(1) * 7) % 10) / 10) : xOfYear(m.year) })));

// 拖动 / 点击
let dragging = false;
const setFromEvent = (e: PointerEvent) => {
    const r = track.value!.getBoundingClientRect();
    emit('update:year', yearOfX(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))));
};
const onDown = (e: PointerEvent) => {
    dragging = true;
    stop();
    track.value!.setPointerCapture(e.pointerId);
    setFromEvent(e);
};
const onDrag = (e: PointerEvent) => dragging && setFromEvent(e);
const onUp = () => (dragging = false);

// 上一件 / 下一件大事
const years = computed(() => [...new Set(props.marks.map((m) => m.year ?? MYTH_YEAR))].sort((a, b) => a - b));
const step = (dir: 1 | -1) => {
    stop();
    const list = years.value;
    const y = dir > 0 ? list.find((v) => v > props.year) : [...list].reverse().find((v) => v < props.year);
    if (y !== undefined) emit('update:year', y);
};
const onInput = (e: Event) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(v)) emit('update:year', Math.max(-3000, Math.min(2026, Math.round(v))));
};

// 播放：沿着时间轴匀速前进（按位置而不是按年份，否则远古会走很久）
/** 播放速度：0.5 / 0.75 / 1 / 2 倍，记在这台设备上；1× 是正常速度（相当于原来的 0.25×，原来太快） */
const SPEED_KEY = 'studybridges_atlas_speed2';
const SPEEDS = [0.5, 0.75, 1, 2];
/** 1× 时每一步走多远（时间轴全长 = 1） */
const STEP = 0.0025 * 0.25;
const SPEED_OPTIONS = SPEEDS.map((v) => ({ label: `${v}×`, value: v }));
const speed = ref(
    (() => {
        try {
            const v = Number(localStorage.getItem(SPEED_KEY));
            return SPEEDS.includes(v) ? v : 1;
        } catch {
            return 1;
        }
    })(),
);
const setSpeed = (v: number) => {
    speed.value = v;
    try {
        localStorage.setItem(SPEED_KEY, String(v));
    } catch {
        /* 存不了就只管这一次 */
    }
};
const playing = ref(false);
let timer = 0;
const stop = () => {
    playing.value = false;
    clearInterval(timer);
};
const togglePlay = () => {
    if (playing.value) return stop();
    playing.value = true;
    if (props.year >= 2026) emit('update:year', MYTH_YEAR);
    // 自己记着精确的位置（不从取整后的年份倒推），慢速时才真的慢：近代刻度很密，取整会让 0.5× 和 0.75× 一样快
    let cursor = props.year >= 2026 ? 0 : xOfYear(props.year);
    let sent = props.year >= 2026 ? MYTH_YEAR : props.year;
    timer = window.setInterval(() => {
        // 播放中年份被别处改了（比如在地图上点了一件事）：从那里接着走
        if (props.year !== sent) cursor = xOfYear(props.year);
        cursor += STEP * speed.value;
        if (cursor >= 1) {
            emit('update:year', 2026);
            return stop();
        }
        const y = sent <= MYTH_YEAR && cursor >= MYTH ? -3000 : yearOfX(cursor);
        if (y !== sent) emit('update:year', (sent = y));
    }, 80);
};
onBeforeUnmount(() => {
    stop();
    ro?.disconnect();
});
defineExpose({ stop });
</script>

<style scoped>
.scrub {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 30px 14px 8px;
    background: #fbf7ee;
    border-top: 1px solid #e9dfc7;
}
.ctrl {
    flex: 0 0 auto;
    display: grid;
    justify-items: center;
    gap: 4px;
}
.speed {
    min-width: 40px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid #d8c9a3;
    background: #fff;
    color: #5c3c00;
    font: inherit;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}
.speed:hover,
.play:hover {
    border-color: #b08a3c;
}
.play {
    flex: 0 0 auto;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 1px solid #d8c9a3;
    background: #fff;
    font-size: 15px;
    cursor: pointer;
    color: #5c3c00;
}
.track {
    position: relative;
    flex: 1;
    height: 62px;
    cursor: pointer;
    touch-action: none;
    user-select: none;
}
.myth {
    position: absolute;
    left: 0;
    top: 0;
    height: 46px;
    background: repeating-linear-gradient(135deg, #f3e8fb, #f3e8fb 5px, #fff 5px, #fff 10px);
    border-radius: 6px 0 0 6px;
}
.myth span {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    font-size: 11px;
    color: #9c36b5;
}
.band {
    position: absolute;
    height: 22px;
    font-size: 11px;
    line-height: 22px;
    text-align: center;
    color: #3b2a1a;
    overflow: hidden;
    white-space: nowrap;
    border-right: 1px solid rgba(255, 255, 255, 0.8);
    opacity: 0.75;
}
.band.on {
    opacity: 1;
    font-weight: 700;
}
.band.cn {
    top: 0;
    background: #e7b3a4;
}
.band.cn.alt {
    background: #d9958a;
}
.band.world {
    top: 24px;
    background: #a9c7dc;
}
.band.world.alt {
    background: #8fb3cf;
}
.mark {
    position: absolute;
    top: 18px;
    width: 1px;
    height: 10px;
    background: rgba(255, 255, 255, 0.95);
    pointer-events: none;
}
.mark.story {
    width: 2px;
    top: 15px;
    height: 16px;
    background: #fff;
    box-shadow: 0 0 0 1px rgba(232, 89, 12, 0.6);
}
.ticks span {
    position: absolute;
    top: 49px;
    transform: translateX(-50%);
    font-size: 10px;
    color: #8a7a5a;
    white-space: nowrap;
}
.handle {
    position: absolute;
    top: -6px;
    height: 58px;
    width: 0;
    border-left: 2px solid #3b2a1a;
    pointer-events: none;
}
.handle::after {
    content: '';
    position: absolute;
    left: -7px;
    top: -6px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #3b2a1a;
    border: 2px solid #fff;
}
.h-label {
    position: absolute;
    bottom: calc(100% + 8px);
    transform: translateX(-50%);
    background: #3b2a1a;
    color: #fff;
    font-size: 12px;
    border-radius: 6px;
    padding: 2px 8px;
    white-space: nowrap;
}
.h-label.left {
    transform: translateX(-100%);
}
.h-label.right {
    transform: none;
}
.year-box {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 4px;
    border: 1px solid #d8c9a3;
    border-radius: 18px;
    background: #fff;
    padding: 2px 6px;
    font-size: 13px;
    color: #5c3c00;
}
.year-box button {
    border: none;
    background: none;
    font-size: 18px;
    cursor: pointer;
    color: #5c3c00;
    padding: 0 4px;
}
.year-box input {
    width: 58px;
    border: none;
    text-align: center;
    font-size: 14px;
    color: #212529;
    background: transparent;
}
@media (max-width: 640px) {
    .scrub {
        flex-wrap: wrap;
        padding: 30px 10px 8px;
    }
    .track {
        order: 3;
        flex: 1 0 100%;
    }
    .year-box {
        margin-left: auto;
    }
}
</style>
