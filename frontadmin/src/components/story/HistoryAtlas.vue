<template>
    <div class="atlas">
        <div class="main">
            <!-- 地图 -->
            <div ref="box" class="map" @wheel.prevent="onWheel" @pointerdown="onPanStart" @pointermove="onPan" @pointerup="onPanEnd" @pointercancel="onPanEnd">
                <svg v-if="land" :viewBox="`${vb.x} ${vb.y} ${vb.w} ${vb.h}`" preserveAspectRatio="xMidYMid meet" role="img" :aria-label="`${eraInfo.cn.name}与${eraInfo.world.name}时期的地图`">
                    <path :d="spherePath" class="ocean" />
                    <path :d="gratPath" class="grat" />
                    <path :d="land" class="land" />
                    <!-- 地形晕渲：海拔越高颜色越深，山脊有明暗；水面透明 -->
                    <image v-if="layers.relief && reliefUrl" :href="reliefUrl" x="0" y="0" :width="W" :height="H" preserveAspectRatio="none" class="relief" />
                    <path :d="land" class="coast" />
                    <path :d="spherePath" class="rim" />

                    <!-- 山川：湖泊、河流（放大后显示更多支流）、今日省界（虚线） -->
                    <template v-if="layers.water">
                        <path v-for="(d, i) in lakePaths.slice(0, detail + 1)" :key="'lk' + i" :d="d" class="lake" />
                        <path v-for="(d, i) in riverPaths.slice(0, detail + 1)" :key="'rv' + i" :d="d" class="river" :class="'r' + i" />
                    </template>
                    <path v-if="layers.provinces && k >= 1.6" :d="provincePath" class="province" />

                    <g v-if="layers.water" class="water-label">
                        <g v-for="l in visibleLabels.seas" :key="l.name" :transform="l.t" class="sea"><text text-anchor="middle">{{ l.name }}</text></g>
                        <g v-for="l in visibleLabels.rivers" :key="l.name" :transform="l.t"><text text-anchor="middle">{{ l.name }}</text></g>
                    </g>
                    <g v-if="layers.relief" class="terrain">
                        <g v-for="l in visibleLabels.terrain" :key="l.name" :transform="l.t"><text text-anchor="middle">{{ l.name }}</text></g>
                    </g>
                    <g v-if="layers.mountains" class="mountain">
                        <g v-for="l in visibleLabels.mountains" :key="l.name" :transform="l.t">
                            <path d="M-14 -9 l4 -7 l4 7 M-4 -9 l5 -9 l5 9 M7 -9 l4 -7 l4 7" />
                            <text text-anchor="middle" y="4">{{ l.name }}</text>
                        </g>
                        <g v-for="l in visibleLabels.peaks" :key="l.name" :transform="l.t" class="peak">
                            <path d="M0 -6 l5 9 h-10 z" />
                            <text x="7" y="3">{{ l.name }}</text>
                        </g>
                    </g>

                    <!-- 时期地名 -->
                    <g v-for="p in layers.places ? places : []" :key="p.name" :transform="`translate(${p.x},${p.y}) scale(${1 / k})`" class="place" :class="p.region">
                        <text text-anchor="middle" dominant-baseline="middle">{{ p.name }}</text>
                    </g>

                    <!-- 路线 -->
                    <path v-for="r in layers.routes ? routes : []" :key="r.key" :d="r.d" class="route" :class="[r.region, { on: r.key === selectedKey, future: r.future }]" />

                    <!-- 大事和故事 -->
                    <g
                        v-for="m in markers"
                        :key="m.key"
                        :transform="`translate(${m.x},${m.y}) scale(${1 / k})`"
                        class="marker"
                        :class="[m.region, { story: m.story, future: m.future, on: m.key === selectedKey }]"
                        tabindex="0"
                        role="button"
                        :aria-label="`${m.year_label} ${m.title}`"
                        @click.stop="select(m.key, false)"
                        @keydown.enter="select(m.key, false)"
                        @pointerdown.stop
                        @mouseenter="hoverKey = m.key"
                        @mouseleave="hoverKey = ''"
                    >
                        <circle v-if="m.key === selectedKey" r="17" class="pulse" />
                        <template v-if="m.story">
                            <circle r="12" class="badge" />
                            <text text-anchor="middle" dominant-baseline="central" class="cover">{{ m.emoji }}</text>
                            <circle v-if="m.read" cx="9" cy="-9" r="5" class="read" />
                        </template>
                        <circle v-else r="5.5" class="dot" />
                        <text v-if="m.key === hoverKey && m.key !== selectedKey" :x="m.story ? 16 : 9" y="4" class="m-label">{{ m.title }}</text>
                    </g>
                </svg>
                <div v-else class="map-loading">地图加载中…</div>

                <!-- 弹出卡片 -->
                <div v-if="popup" class="popup" :style="popup.style" @pointerdown.stop @wheel.stop>
                    <div class="pp-head">
                        <span class="pp-year">{{ popup.item.year_label }}</span>
                        <span v-if="popup.item.place" class="pp-place">📍 {{ popup.item.place }}</span>
                        <button type="button" class="pp-close" aria-label="关闭" @click="selectedKey = ''">×</button>
                    </div>
                    <b>{{ popup.item.story ? '📖 ' : '' }}{{ popup.item.title }}</b>
                    <p>{{ popup.item.desc }}</p>
                    <n-button v-if="popup.item.story" size="small" type="primary" round @click="emit('open', popup.item.story.id)">{{ popup.item.story.read ? '再读一遍' : '读这个故事' }}</n-button>
                </div>

                <div class="map-tools" @pointerdown.stop>
                    <div class="regions" role="group" aria-label="看哪条线">
                        <button v-for="r in regionTabs" :key="r.value" type="button" :class="{ on: region === r.value }" :aria-pressed="region === r.value" @click="region = r.value">{{ r.label }}</button>
                    </div>
                </div>
                <div class="layer-menu" @pointerdown.stop>
                    <button type="button" class="lm-btn" :aria-expanded="layerOpen" @click="layerOpen = !layerOpen">🗂️ 图层</button>
                    <div v-if="layerOpen" class="lm-pop">
                        <label v-for="l in LAYER_DEFS" :key="l.key"><input v-model="layers[l.key]" type="checkbox" /> {{ l.label }}</label>
                        <p>省界只在放大后显示，为今天的省级界线，帮助对照古今地名。</p>
                    </div>
                </div>
                <div class="zoom" @pointerdown.stop>
                    <button type="button" aria-label="放大" @click="zoomBy(1.6)">＋</button>
                    <button type="button" aria-label="缩小" @click="zoomBy(1 / 1.6)">－</button>
                    <button type="button" title="聚焦这个时期" aria-label="聚焦这个时期" @click="focusEra()">◎</button>
                    <button type="button" title="看全世界" aria-label="看全世界" @click="animateTo(full)">🌐</button>
                </div>
                <div v-if="unplaced.length" class="unplaced" @pointerdown.stop>
                    🌫️ 没有确切地点：
                    <button v-for="u in unplaced" :key="u.key" type="button" @click="select(u.key, false)">{{ u.title }}</button>
                </div>
            </div>

            <!-- 右侧：时期介绍 + 重大事件 -->
            <aside class="panel">
                <div class="p-head">
                    <h3>{{ cnPeriod }}</h3>
                    <span class="p-range">{{ cnRange }}</span>
                </div>
                <div class="p-sub">🌍 同时期的世界：<b>{{ worldPeriod }}</b></div>
                <div class="facts">
                    <p v-if="region !== 'world'"><span class="tag cn">🏮 {{ eraInfo.cn.name }}</span>{{ eraInfo.cn.fact }}</p>
                    <p v-if="region !== 'cn'"><span class="tag world">🌍 {{ eraInfo.world.name }}</span>{{ eraInfo.world.fact }}</p>
                </div>
                <div class="p-title">重大事件<span>{{ eraItems.length }} 件 · 故事 {{ eraItems.filter((x) => x.story).length }} 个</span></div>
                <div ref="listBox" class="list">
                    <button
                        v-for="it in eraItems"
                        :key="it.key"
                        type="button"
                        class="li"
                        :class="[it.region, { on: it.key === selectedKey, future: it.year !== null && it.year > year, story: it.story }]"
                        :data-key="it.key"
                        @click="select(it.key, true)"
                    >
                        <span class="li-year">{{ shortYear(it.year) }}</span>
                        <span class="li-body">
                            <b>{{ it.story ? it.emoji + ' ' : '' }}{{ it.title }}</b>
                            <span>{{ it.region === 'cn' ? '🏮' : '🌍' }} {{ it.place || it.year_label }}</span>
                        </span>
                        <span v-if="it.story" class="li-story" :class="{ read: it.story.read }">{{ it.story.read ? '✓' : '📖' }}</span>
                    </button>
                </div>
            </aside>
        </div>

        <AtlasScrubber v-model:year="year" :marks="marks" />
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import AtlasScrubber from './AtlasScrubber.vue';
import type { HistoryEvent, StoryEra, StoryItem, StoryRegion } from '@/api/story';
import { CN_PERIODS, ERA_MAP, ERA_PLACES, MYTH_YEAR, WORLD_PERIODS, eraOfYear, periodAt, periodRange } from '@/utils/story';
import { MOUNTAINS, PEAKS, RIVERS, SEAS, TERRAIN, type MapLabel } from '@/utils/mapLabels';

const props = defineProps<{ stories: StoryItem[]; events: HistoryEvent[]; startYear?: number }>();
const emit = defineEmits<{ open: [id: number] }>();

// ---------------------------------------------------------------- 投影与底图
const W = 1000;
const projection = geoNaturalEarth1().rotate([-50, 0]);
projection.fitExtent([[2, 2], [W - 2, 520]], { type: 'Sphere' });
const H = 524;
const path = geoPath(projection);
const spherePath = path({ type: 'Sphere' }) ?? '';
const gratPath = path(geoGraticule10()) ?? '';
const land = shallowRef('');
const riverPaths = shallowRef<string[]>([]);
const lakePaths = shallowRef<string[]>([]);
const provincePath = shallowRef('');
const reliefUrl = ref('');
const project = (lon: number, lat: number) => projection([lon, lat]) ?? [0, 0];
/** 按等级分三档：0 = 大河大湖（全图），1 = 中等（放大一些），2 = 支流小湖（放大很多） */
const bucketOf = (rank: number) => (rank <= 2 ? 0 : rank <= 4 ? 1 : 2);
onMounted(async () => {
    // 底图数据只在打开地图时加载（Natural Earth 公有领域数据：陆地、河流、湖泊、省级界线）
    const [topo, rivers, lakes, provinces] = await Promise.all([
        import('world-atlas/land-50m.json').then((m) => m.default as any),
        import('@/assets/geo/rivers.json').then((m) => m.default as unknown as [number, [number, number][]][]),
        import('@/assets/geo/lakes.json').then((m) => m.default as unknown as [number, [number, number][]][]),
        import('@/assets/geo/provinces.json').then((m) => m.default as unknown as [number, number][][]),
    ]);
    land.value = path(feature(topo, topo.objects.land) as any) ?? '';
    const rv: [number, number][][][] = [[], [], []];
    for (const [rank, line] of rivers) rv[bucketOf(rank)].push(line);
    riverPaths.value = rv.map((lines) => path({ type: 'MultiLineString', coordinates: lines }) ?? '');
    // 湖泊直接按投影坐标连线（d3 的球面多边形对环的方向有要求，湖泊小，不需要球面裁剪）
    const lk = ['', '', ''];
    for (const [rank, ring] of lakes) lk[bucketOf(rank)] += 'M' + ring.map(([lon, lat]) => project(lon, lat).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z';
    lakePaths.value = lk;
    provincePath.value = path({ type: 'MultiLineString', coordinates: provinces }) ?? '';
    // 地形图（约 300 KB）最后加载，先让矢量底图出来
    reliefUrl.value = (await import('@/assets/geo/relief.webp')).default;
});

// ---------------------------------------------------------------- 当前年份 / 时期
const year = ref(props.startYear ?? -250);
// 从列表或年表跳到某件事时，用那件事自己的时期（个别事件的年份在时期分界附近）
const forcedEra = ref<{ year: number; era: StoryEra } | null>(null);
const era = computed(() => (forcedEra.value && forcedEra.value.year === year.value ? forcedEra.value.era : eraOfYear(year.value)));
const eraInfo = computed(() => ERA_MAP[era.value]);
const cnPeriod = computed(() => periodAt(CN_PERIODS, year.value));
const worldPeriod = computed(() => periodAt(WORLD_PERIODS, year.value));
const cnRange = computed(() => (year.value <= MYTH_YEAR ? '' : periodRange(CN_PERIODS, year.value)));
const shortYear = (y: number | null) => (y === null ? '神话' : y < 0 ? `前${-y}` : `${y}`);

const region = ref<'all' | StoryRegion>('all');
const regionTabs = [
    { label: '中国 + 世界', value: 'all' as const },
    { label: '🏮 中国', value: 'cn' as const },
    { label: '🌍 世界', value: 'world' as const },
];

// 大事和故事合在一起
interface Item {
    key: string;
    era: string;
    region: StoryRegion;
    year: number | null;
    year_label: string;
    title: string;
    desc: string;
    emoji: string;
    place: string;
    lon: number | null;
    lat: number | null;
    route: [number, number][];
    story?: StoryItem;
}
const items = computed<Item[]>(() => {
    const ev = props.events.map((e) => ({ key: 'e' + e.id, era: e.era, region: e.region, year: e.year, year_label: e.year_label, title: e.title, desc: e.desc, emoji: e.emoji, place: e.place, lon: e.lon, lat: e.lat, route: e.route ?? [] }));
    const st = props.stories.map((s) => ({ key: 's' + s.id, era: s.era, region: s.region, year: s.year, year_label: s.year_label, title: s.title, desc: s.summary, emoji: s.cover, place: s.place, lon: s.lon, lat: s.lat, route: s.route ?? [], story: s }));
    return [...ev, ...st].sort((a, b) => (a.year ?? -99999) - (b.year ?? -99999));
});
const marks = computed(() => items.value.map((it) => ({ key: it.key, year: it.year, region: it.region, story: !!it.story })));
const eraItems = computed(() => items.value.filter((it) => it.era === era.value && (region.value === 'all' || it.region === region.value)));

// ---------------------------------------------------------------- 地图上的元素
const places = computed(() =>
    ERA_PLACES[era.value]
        .filter(([, , , r]) => region.value === 'all' || r === region.value)
        .map(([name, lon, lat, r]) => {
            const [x, y] = project(lon, lat);
            return { name, x, y, region: r };
        }),
);
// 同一地点的多个标记错开一点，避免完全重叠
const markers = computed(() => {
    const used = new Map<string, number>();
    return eraItems.value
        .filter((it) => it.lon !== null && it.lat !== null)
        .map((it) => {
            const [px, py] = project(it.lon!, it.lat!);
            const cell = `${Math.round(px / 2)},${Math.round(py / 2)}`;
            const n = used.get(cell) ?? 0;
            used.set(cell, n + 1);
            const ang = n * 2.4;
            const off = n ? 1.6 + n * 0.5 : 0;
            return { ...it, x: px + Math.cos(ang) * off, y: py + Math.sin(ang) * off, future: it.year !== null && it.year > year.value, read: !!it.story?.read };
        })
        // 故事画在大事上面
        .sort((a, b) => Number(!!a.story) - Number(!!b.story));
});
const routes = computed(() =>
    eraItems.value
        .filter((it) => it.route.length > 1)
        .map((it) => ({ key: it.key, region: it.region, future: it.year !== null && it.year > year.value, d: path({ type: 'LineString', coordinates: it.route }) ?? '' })),
);
const unplaced = computed(() => eraItems.value.filter((it) => it.lon === null));

// ---------------------------------------------------------------- 视野：缩放、平移、聚焦
const full = { x: 0, y: 0, w: W, h: H };
const vb = ref({ ...full });
const k = computed(() => W / vb.value.w);
/** 河流湖泊的细节档位，随缩放增加 */
const detail = computed(() => (k.value < 1.8 ? 0 : k.value < 3.5 ? 1 : 2));

// 图层开关（记住孩子的选择）
type LayerKey = 'relief' | 'water' | 'mountains' | 'provinces' | 'places' | 'routes';
const LAYER_DEFS: { key: LayerKey; label: string }[] = [
    { key: 'relief', label: '🏔️ 地形起伏' },
    { key: 'water', label: '🌊 河流湖泊' },
    { key: 'mountains', label: '⛰️ 山脉' },
    { key: 'provinces', label: '┄ 今日省界' },
    { key: 'places', label: '🏯 古代地名' },
    { key: 'routes', label: '🧭 行程路线' },
];
const LAYER_KEY = 'studybridges_atlas_layers';
const layers = ref<Record<LayerKey, boolean>>({ relief: true, water: true, mountains: true, provinces: true, places: true, routes: true });
try {
    Object.assign(layers.value, JSON.parse(localStorage.getItem(LAYER_KEY) || '{}'));
} catch {
    /* 读不到就用默认 */
}
watch(layers, (v) => {
    try {
        localStorage.setItem(LAYER_KEY, JSON.stringify(v));
    } catch {
        /* 无痕模式等情况下忽略 */
    }
}, { deep: true });
const layerOpen = ref(false);

// 山川名称：等级 2 的放大后才显示，文字大小不随缩放变化
const labelOut = (list: MapLabel[]) =>
    list
        .filter(([, , , , lv]) => lv === 1 || k.value >= 2.2)
        .map(([name, lon, lat, rot]) => {
            const [x, y] = project(lon, lat);
            return { name, t: `translate(${x},${y}) scale(${1 / k.value}) rotate(${rot})` };
        });
const visibleLabels = computed(() => ({ mountains: labelOut(MOUNTAINS), peaks: labelOut(PEAKS), rivers: labelOut(RIVERS), seas: labelOut(SEAS), terrain: labelOut(TERRAIN) }));
const box = ref<HTMLElement>();
const size = ref({ w: 800, h: 520 });
let ro: ResizeObserver | null = null;
onMounted(() => {
    ro = new ResizeObserver(() => box.value && (size.value = { w: box.value.clientWidth, h: box.value.clientHeight }));
    if (box.value) ro.observe(box.value);
});
// viewBox 的宽高比跟随容器，避免留白
const aspect = computed(() => size.value.h / size.value.w);
const clampVb = (v: { x: number; y: number; w: number; h?: number }) => {
    const w = Math.min(W * 1.15, Math.max(W / 14, v.w));
    const h = w * aspect.value;
    const cx = Math.min(W, Math.max(0, v.x + v.w / 2));
    const cy = Math.min(H, Math.max(0, v.y + (v.h ?? v.w * aspect.value) / 2));
    return { x: cx - w / 2, y: cy - h / 2, w, h };
};
watch(aspect, () => (vb.value = clampVb(vb.value)));

let anim = 0;
const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const animateTo = (target: { x: number; y: number; w: number; h?: number }) => {
    const to = clampVb(target);
    cancelAnimationFrame(anim);
    if (reduced) return void (vb.value = to);
    const from = { ...vb.value };
    const t0 = performance.now();
    const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / 650);
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        vb.value = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e };
        if (p < 1) anim = requestAnimationFrame(tick);
    };
    anim = requestAnimationFrame(tick);
};
/** 把这个时期的标记和地名框进视野（路线不算，否则环球航行会把视野拉到全世界） */
const focusEra = () => {
    const pts: [number, number][] = [];
    for (const m of markers.value) pts.push([m.x, m.y]);
    for (const p of places.value) pts.push([p.x, p.y]);
    if (!pts.length) return animateTo(full);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // 右侧留出弹窗的位置，四周留白
    const w = Math.max((x1 - x0) * 1.3, ((y1 - y0) * 1.3) / aspect.value, W / 9);
    animateTo({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - (w * aspect.value) / 2, w });
};
const zoomBy = (f: number, cx?: number, cy?: number) => {
    const v = vb.value;
    const px = cx ?? v.x + v.w / 2;
    const py = cy ?? v.y + v.h / 2;
    const w = v.w / f;
    const h = w * aspect.value;
    vb.value = clampVb({ x: px - ((px - v.x) / v.w) * w, y: py - ((py - v.y) / v.h) * h, w, h });
};
const toSvg = (clientX: number, clientY: number) => {
    const r = box.value!.getBoundingClientRect();
    return [vb.value.x + ((clientX - r.left) / r.width) * vb.value.w, vb.value.y + ((clientY - r.top) / r.height) * vb.value.h];
};
const onWheel = (e: WheelEvent) => {
    cancelAnimationFrame(anim);
    const [x, y] = toSvg(e.clientX, e.clientY);
    zoomBy(e.deltaY < 0 ? 1.25 : 0.8, x, y);
};
let pan: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
const onPanStart = (e: PointerEvent) => {
    cancelAnimationFrame(anim);
    pan = { x: e.clientX, y: e.clientY, vx: vb.value.x, vy: vb.value.y, moved: false };
    box.value!.setPointerCapture(e.pointerId);
};
const onPan = (e: PointerEvent) => {
    if (!pan) return;
    const s = vb.value.w / box.value!.clientWidth;
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
    vb.value = clampVb({ ...vb.value, x: pan.vx - dx * s, y: pan.vy - dy * s });
};
const onPanEnd = () => {
    if (pan && !pan.moved) selectedKey.value = '';
    pan = null;
};
onBeforeUnmount(() => {
    ro?.disconnect();
    cancelAnimationFrame(anim);
});

// ---------------------------------------------------------------- 选中与弹窗
const selectedKey = ref('');
const hoverKey = ref('');
const listBox = ref<HTMLElement>();
const select = (key: string, jump: boolean) => {
    const it = items.value.find((x) => x.key === key);
    if (!it) return;
    selectedKey.value = key;
    if (jump) {
        year.value = it.year ?? MYTH_YEAR;
        forcedEra.value = { year: year.value, era: it.era as StoryEra };
    }
    const m = markers.value.find((x) => x.key === key);
    // 选中的标记不在视野里时，才把它移到视野中间
    if (m) {
        const v = vb.value;
        const inside = m.x > v.x + v.w * 0.05 && m.x < v.x + v.w * 0.95 && m.y > v.y + v.h * 0.08 && m.y < v.y + v.h * 0.92;
        if (!inside) animateTo({ x: m.x - v.w / 2, y: m.y - v.h / 2, w: v.w, h: v.h });
    }
    nextTick(() => listBox.value?.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }));
};
const popup = computed(() => {
    const it = items.value.find((x) => x.key === selectedKey.value);
    if (!it || it.era !== era.value) return null;
    const m = markers.value.find((x) => x.key === it.key);
    const style: Record<string, string> = {};
    if (m) {
        const px = ((m.x - vb.value.x) / vb.value.w) * size.value.w;
        const py = ((m.y - vb.value.y) / vb.value.h) * size.value.h;
        const right = px > size.value.w - 300;
        style.left = (right ? px - 290 : px + 22) + 'px';
        style.top = Math.min(Math.max(py - 40, 50), size.value.h - 190) + 'px';
    } else {
        style.left = '50%';
        style.top = '30%';
        style.transform = 'translateX(-50%)';
    }
    return { item: it, style };
});

/** 从外部（如中西对照年表）定位到某件大事 / 某个故事：跳到那一年并选中 */
defineExpose({ locate: (key: string) => select(key, true) });

// 时期变化 → 视野飞过去；播放经过某件事 → 自动选中它
watch(era, () => {
    hoverKey.value = '';
    nextTick(focusEra);
});
watch(land, (v) => v && nextTick(focusEra));
watch(year, (y, old) => {
    if (old === undefined || y <= old) return;
    const passed = eraItems.value.filter((it) => it.year !== null && it.year > old && it.year <= y);
    if (passed.length && Math.abs(y - old) < 60) select(passed[passed.length - 1].key, false);
});
watch(region, () => nextTick(focusEra));
</script>

<style scoped>
.atlas {
    border: 1px solid #e9dfc7;
    border-radius: 16px;
    overflow: hidden;
    background: #fbf7ee;
}
.main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 330px;
    height: 560px;
}
.map {
    position: relative;
    min-width: 0;
    overflow: hidden;
    background: #dfe8e6;
    cursor: grab;
    touch-action: none;
    user-select: none;
}
.map:active {
    cursor: grabbing;
}
.map svg {
    display: block;
    width: 100%;
    height: 100%;
}
.map-loading {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #8a7a5a;
}
.ocean {
    fill: #dce7e5;
}
.grat {
    fill: none;
    stroke: #c9d8d5;
    stroke-width: 0.5;
    vector-effect: non-scaling-stroke;
}
.land {
    fill: #f2e9d4;
}
.relief {
    pointer-events: none;
}
.coast {
    fill: none;
    stroke: #a8936a;
    stroke-width: 0.8;
    vector-effect: non-scaling-stroke;
}
.terrain text {
    font-family: 'STKaiti', 'KaiTi', 'Kaiti SC', serif;
    font-size: 14px;
    letter-spacing: 5px;
    fill: #8a6a3e;
    opacity: 0.85;
    paint-order: stroke;
    stroke: rgba(242, 233, 212, 0.8);
    stroke-width: 2.5px;
    pointer-events: none;
}
.rim {
    fill: none;
    stroke: #c2b28d;
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
}
.lake {
    fill: #c9dde0;
    stroke: #9fbfc6;
    stroke-width: 0.5;
    vector-effect: non-scaling-stroke;
}
.river {
    fill: none;
    stroke: #7fb0c4;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
}
.river.r0 {
    stroke-width: 1.4;
}
.river.r1 {
    stroke-width: 0.9;
}
.river.r2 {
    stroke-width: 0.6;
}
.province {
    fill: none;
    stroke: #b49c6c;
    stroke-width: 0.8;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
    opacity: 0.75;
}
.water-label text {
    font-family: 'STKaiti', 'KaiTi', 'Kaiti SC', serif;
    font-size: 12px;
    font-style: italic;
    fill: #4f88a3;
    paint-order: stroke;
    stroke: #f2e9d4;
    stroke-width: 2.5px;
    pointer-events: none;
}
.water-label .sea text {
    font-size: 15px;
    letter-spacing: 6px;
    fill: #7aa7b9;
    stroke: #dce7e5;
}
.mountain path {
    fill: none;
    stroke: #9a7b4f;
    stroke-width: 1.3;
    stroke-linejoin: round;
}
.mountain .peak path {
    fill: #9a7b4f;
    stroke: none;
}
.mountain text {
    font-family: 'STKaiti', 'KaiTi', 'Kaiti SC', serif;
    font-size: 12px;
    fill: #7a5c33;
    paint-order: stroke;
    stroke: #f2e9d4;
    stroke-width: 2.5px;
    pointer-events: none;
}
.layer-menu {
    position: absolute;
    right: 10px;
    top: 10px;
    z-index: 3;
}
.lm-btn {
    border: 1px solid #e3cfa5;
    background: rgba(255, 253, 248, 0.95);
    border-radius: 14px;
    padding: 3px 12px;
    font-size: 12px;
    cursor: pointer;
    color: #5c3c00;
}
.lm-pop {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    width: 200px;
    background: #fffdf8;
    border: 1px solid #e3cfa5;
    border-radius: 10px;
    box-shadow: 0 6px 16px rgba(80, 50, 10, 0.12);
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: #3b2a1a;
}
.lm-pop label {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
}
.lm-pop p {
    margin: 4px 0 0;
    font-size: 11px;
    color: #8a7a5a;
    line-height: 1.5;
}
.place text {
    font-family: 'STKaiti', 'KaiTi', 'Kaiti SC', serif;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 2px;
    paint-order: stroke;
    stroke: #f6efde;
    stroke-width: 3px;
    pointer-events: none;
}
.place.cn text {
    fill: #8c3b2a;
}
.place.world text {
    fill: #35607f;
}
.route {
    fill: none;
    stroke-width: 2;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
    opacity: 0.75;
    animation: dash 1.6s linear infinite;
}
.route.cn {
    stroke: #c92a2a;
}
.route.world {
    stroke: #1971c2;
}
.route.on {
    stroke-width: 3.5;
    opacity: 1;
}
.route.future {
    opacity: 0.3;
}
@keyframes dash {
    to {
        stroke-dashoffset: -20;
    }
}
.marker {
    cursor: pointer;
    outline: none;
}
.marker .dot {
    stroke: #fff;
    stroke-width: 2;
}
.marker.cn .dot {
    fill: #c92a2a;
}
.marker.world .dot {
    fill: #1971c2;
}
.marker .badge {
    fill: #fff;
    stroke-width: 2.5;
}
.marker.cn .badge {
    stroke: #e8590c;
}
.marker.world .badge {
    stroke: #1c7ed6;
}
.marker .cover {
    font-size: 14px;
}
.marker .read {
    fill: #2f9e44;
    stroke: #fff;
    stroke-width: 1.5;
}
.marker.future {
    opacity: 0.38;
}
.marker:hover,
.marker:focus-visible {
    opacity: 1;
}
.marker:focus-visible .badge,
.marker:focus-visible .dot {
    stroke: #212529;
}
.pulse {
    fill: none;
    stroke: #f59f00;
    stroke-width: 3;
    animation: pulse 1.4s ease-out infinite;
}
@keyframes pulse {
    from {
        opacity: 1;
        transform: scale(0.6);
    }
    to {
        opacity: 0;
        transform: scale(1.4);
    }
}
.m-label {
    font-size: 12px;
    font-weight: 700;
    fill: #212529;
    paint-order: stroke;
    stroke: #fff;
    stroke-width: 3px;
    pointer-events: none;
}
.popup {
    position: absolute;
    width: 270px;
    background: #fffdf8;
    border: 1px solid #e3cfa5;
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(80, 50, 10, 0.15);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    cursor: default;
    z-index: 2;
}
.pp-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding-right: 18px;
}
.pp-year {
    font-size: 12px;
    color: #c92a2a;
    font-weight: 600;
}
.pp-place {
    font-size: 11px;
    color: #6c5a3a;
    background: #f6eedc;
    border-radius: 8px;
    padding: 0 6px;
}
.pp-close {
    position: absolute;
    right: 8px;
    top: 6px;
    border: none;
    background: none;
    font-size: 18px;
    cursor: pointer;
    color: #868e96;
}
.popup b {
    font-size: 15px;
}
.popup p {
    margin: 0 0 4px;
    font-size: 13px;
    line-height: 1.6;
    color: #495057;
}
.popup .n-button {
    align-self: flex-start;
}
.map-tools {
    position: absolute;
    left: 10px;
    top: 10px;
}
.regions {
    display: flex;
    background: rgba(255, 253, 248, 0.92);
    border: 1px solid #e3cfa5;
    border-radius: 16px;
    padding: 2px;
}
.regions button {
    border: none;
    background: none;
    border-radius: 14px;
    padding: 3px 10px;
    font-size: 12px;
    cursor: pointer;
    color: #5c3c00;
}
.regions button.on {
    background: #8c3b2a;
    color: #fff;
}
.zoom {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.zoom button {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border: 1px solid #e3cfa5;
    background: rgba(255, 253, 248, 0.95);
    cursor: pointer;
    font-size: 14px;
    color: #5c3c00;
}
.unplaced {
    position: absolute;
    left: 10px;
    bottom: 10px;
    right: 56px;
    font-size: 12px;
    color: #6c5a3a;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}
.unplaced button {
    border: 1px dashed #c9b27f;
    background: rgba(255, 253, 248, 0.92);
    border-radius: 10px;
    padding: 1px 8px;
    font-size: 12px;
    cursor: pointer;
    color: #5c3c00;
}
/* 右侧面板 */
.panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    padding: 14px 14px 0;
    border-left: 1px solid #e9dfc7;
    background: #fffdf8;
}
.p-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    border-bottom: 2px solid #3b2a1a;
    padding-bottom: 4px;
}
.p-head h3 {
    margin: 0;
    font-family: 'STKaiti', 'KaiTi', 'Kaiti SC', serif;
    font-size: 30px;
    letter-spacing: 4px;
    color: #3b2a1a;
}
.p-range {
    font-size: 12px;
    color: #8a7a5a;
    white-space: nowrap;
}
.p-sub {
    font-size: 13px;
    color: #35607f;
    margin: 6px 0;
}
.facts p {
    margin: 0 0 6px;
    font-size: 12.5px;
    line-height: 1.7;
    color: #495057;
}
.tag {
    font-size: 11px;
    border-radius: 6px;
    padding: 0 5px;
    margin-right: 4px;
    font-weight: 600;
}
.tag.cn {
    background: #ffe3e3;
    color: #c92a2a;
}
.tag.world {
    background: #e7f5ff;
    color: #1971c2;
}
.p-title {
    font-weight: 700;
    font-size: 14px;
    color: #3b2a1a;
    margin: 4px 0 6px;
    display: flex;
    justify-content: space-between;
}
.p-title span {
    font-weight: 400;
    font-size: 12px;
    color: #8a7a5a;
}
.list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 12px;
}
.li {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid #eee3c9;
    border-left-width: 3px;
    border-radius: 8px;
    background: #fff;
    padding: 6px 8px;
    text-align: left;
    cursor: pointer;
    color: #212529;
}
.li.cn {
    border-left-color: #c92a2a;
}
.li.world {
    border-left-color: #1971c2;
}
.li.story {
    background: #fff9f0;
}
.li.on {
    border-color: #c92a2a;
    box-shadow: 0 0 0 1px #c92a2a;
}
.li.world.on {
    border-color: #1971c2;
    box-shadow: 0 0 0 1px #1971c2;
}
.li.future {
    opacity: 0.55;
}
.li-year {
    flex: 0 0 46px;
    font-size: 12px;
    color: #c92a2a;
    font-weight: 600;
}
.li.world .li-year {
    color: #1971c2;
}
.li-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.li-body b {
    font-size: 13px;
}
.li-body span {
    font-size: 11px;
    color: #868e96;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.li-story {
    font-size: 13px;
}
.li-story.read {
    color: #2f9e44;
    font-weight: 700;
}
@media (max-width: 900px) {
    /* 手机：地图 → 时间轴 → 事件列表 */
    .atlas {
        display: flex;
        flex-direction: column;
    }
    .main {
        display: contents;
    }
    .map {
        order: 1;
    }
    .atlas > .scrub {
        order: 2;
    }
    .panel {
        order: 3;
    }
    .map {
        height: 380px;
    }
    .panel {
        border-left: none;
        border-top: 1px solid #e9dfc7;
    }
    .list {
        max-height: 360px;
    }
    .popup {
        width: 230px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .route,
    .pulse {
        animation: none;
    }
}
</style>
