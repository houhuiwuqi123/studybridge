<template>
    <div class="room-page" :class="sky.light">
        <div ref="host" class="stage" />

        <!-- 这台设备不支持 3D：一排大按钮代替房间里的家具 -->
        <div v-if="no3d" class="flat-room">
            <p>这台设备打不开 3D 书屋，先用这些按钮吧</p>
            <div class="flat-grid">
                <button v-for="s in flatEntries" :key="s.id" @click="onPick(s)">
                    <span>{{ s.emoji }}</span>
                    <b>{{ s.label }}</b>
                </button>
                <button @click="openTasks">
                    <span>📝</span>
                    <b>今日任务</b>
                </button>
            </div>
        </div>

        <!-- 顶上只留右边的登录 / 设置（左上角什么都不放；换款式点家具、墙、地板，长按房子换外观） -->
        <div class="hud">
            <div class="actions">
                <!-- 换装扮的锁：默认锁着（点摆设只会晃一晃、皮球能踢），打开了才弹款式、能长按挪家具；出门自动锁上 -->
                <button v-if="!no3d" :class="['pill', 'lock', { open: editable }]" :aria-label="editable ? '锁上装扮' : '打开装扮'" :aria-pressed="editable" @click="toggleEdit">{{ editable ? '🔓🎨' : '🔒' }}</button>
                <!-- 体验账号也显示“登录”：请家长登录，把这台设备设置给自己的孩子 -->
                <button class="pill" :title="kid.token && !kid.guest ? '这台设备' : '登录'" @click="router.push('/setup')">{{ kid.token && !kid.guest ? '⚙️' : '🔑 登录' }}</button>
            </div>
        </div>

        <!-- 助手头顶（爱心从这里冒）：每帧跟着它 -->
        <div v-show="!no3d" ref="anchor" class="anchor">
            <span v-for="n in heartList" :key="n" class="heart">💗</span>
        </div>
        <!-- 助手的气泡：每帧按设计总监的顺序找位置（头顶 → 抬高 → 头侧 → 停靠在屏幕边，见 room/placeBox.ts） -->
        <div v-show="!no3d" ref="bubbleBox" class="bubble-box" :class="{ docked: bubbleDocked }">
            <transition name="bubble">
                <div v-if="h.bubble.value" ref="bubbleEl" class="bubble" :class="{ lined: !!bubbleLines, asking: !!h.ask.value }" @click="onBubbleTap">
                    <span v-if="bubbleDocked && petArtOn" class="bubble-face" :style="{ backgroundImage: `url(${base}room/helper/${h.tutor.config.avatar || 'owl'}.A.webp)` }" />
                    <b v-else-if="bubbleDocked" class="bubble-name">{{ h.tutor.config.name || '小智' }}：</b>
                    <span v-if="h.prop.value" class="prop">{{ h.prop.value }}</span>
                    <template v-if="bubbleLines"><template v-for="(ln, i) in bubbleLines" :key="i"><br v-if="i" />{{ ln }}</template></template>
                    <template v-else>{{ h.bubble.value }}</template>
                    <!-- “想学哪一个？”：两张一样重的选项卡（书桌 / 望远镜的插画小样 + 名字）、下面靠右一个轻的“等会儿”（产品 helper-talk-1231 B，设计总监 STYLE 15.7） -->
                    <div v-if="h.ask.value" class="ask" @click.stop>
                        <div class="ask-cards">
                            <button v-for="(o, i) in h.ask.value" :key="o.kind" type="button" class="ask-card" @click.stop="onAsk(i)">
                                <span class="ask-ico" :style="{ backgroundImage: `url(${askIcon(o.kind)})` }" />
                                <b>{{ o.name }}</b>
                            </button>
                        </div>
                        <button type="button" class="ask-later" @click.stop="h.askLater()">等会儿</button>
                    </div>
                    <!-- 尖角放在气泡里面：跟着气泡一起淡入淡出（测试 12-22 第 2 轮：尖角先出来）；下面一层往下 3 px 是纸边（设计总监 第 3 轮） -->
                    <svg v-if="!bubbleDocked" class="box-tail" width="1" height="1"><polygon ref="bubbleTailEdge" class="tail-edge" transform="translate(0 3)" /><polygon ref="bubbleTail" /></svg>
                </div>
            </transition>
        </div>

        <!-- 点了“想学哪一个？”的一个去处：那件家具奶油色外发光闪 2 下（0.8 s，不用金色，免得像奖励；设计总监 15.7） -->
        <div v-if="askGlow" class="ask-glow" :style="{ left: `${askGlow.l}px`, top: `${askGlow.t}px`, width: `${askGlow.w}px`, height: `${askGlow.h}px` }" />

        <!-- 没有 3D 时助手只剩气泡和菜单入口 -->
        <button v-if="no3d" class="pill helper-btn" @click="h.openMenu()">🐾 {{ h.tutor.config.name }}</button>
        <div v-if="no3d && h.bubble.value" class="bubble flat-bubble">{{ h.bubble.value }}</div>

        <div class="menu-dock">
            <HelperMenu :h="h" />
        </div>

        <transition name="pop">
            <div v-if="chatMade" v-show="h.chat.value" class="chat-dock">
                <HelperChat ref="chatRef" closable @close="h.chat.value = false" />
            </div>
        </transition>

        <StylePicker v-if="picker" :key="pickerKey" :pick="picker.pick" :at="picker.at" :layout="layout" :points="kid.points" @style="setStyle" @change="setTheme" @unmove="unmove" @reset="resetLayout" @close="closePicker" />

        <!-- 点了书桌上的便签：一张任务条，几秒后进今天的任务（点它马上进） -->
        <transition name="strip">
            <div v-if="strip" ref="stripEl" class="task-strip" :class="{ anchored: stripAt !== null }" :style="stripStyle" role="button" @click="goTasks">
                <div v-if="stripAt === null" class="strip-pin">📌</div>
                <svg v-else-if="stripAt.points" class="box-tail" width="1" height="1"><polygon :points="stripAt.points" /></svg>
                <b>今日任务</b>
                <p v-if="strip.loading">正在看今天有什么任务……</p>
                <template v-else-if="strip.items.length">
                    <p class="strip-count">完成 {{ strip.done }} / {{ strip.items.length }}</p>
                    <ul>
                        <li v-for="(t, i) in strip.items.slice(0, 4)" :key="i" :class="{ ok: t.done }">{{ t.done ? '✅' : '⬜' }} {{ t.title }}</li>
                    </ul>
                </template>
                <p v-else>今天还没有任务，去看看吧</p>
            </div>
        </transition>

        <!-- 荣誉墙 / 作品架点开的卡片 -->
        <transition name="pop">
            <div v-if="card" class="mask" @click.self="closeCard()">
                <div class="card">
                    <button class="x" @click="closeCard()">✕</button>
                    <h2>{{ card.title }}</h2>
                    <p v-if="card.note" class="note">{{ card.note }}</p>
                    <div v-if="card.say" class="card-say">
                        <span v-if="petArtOn" class="say-face bubble-face" :style="{ backgroundImage: `url(${base}room/helper/${h.tutor.config.avatar || 'owl'}.A.webp)` }" />
                        <img v-else-if="cardFace.img" class="say-face" :src="cardFace.img" alt="" />
                        <span v-else class="say-face">{{ cardFace.emoji }}</span>
                        <p>{{ card.say }}</p>
                    </div>
                    <div v-if="card.rows.length" class="rows">
                        <template v-for="(r, i) in card.rows" :key="i">
                        <h3 v-if="r.group" class="group">{{ r.group }}</h3>
                        <div class="row">
                            <StoryBadgeIcon v-if="r.kind === 'story'" class="ic-story" :emoji="r.icon" :size="44" />
                            <span v-else-if="r.kind === 'task'" class="ic-task"><i />{{ r.icon }}</span>
                            <span v-else class="ic">{{ r.icon }}</span>
                            <div>
                                <b>{{ r.name }}</b>
                                <small>{{ r.sub }}</small>
                            </div>
                        </div>
                        </template>
                    </div>
                    <template v-else>
                        <span v-if="card.emptyRing" class="empty-ring" aria-hidden="true" />
                        <p class="empty">{{ card.empty }}</p>
                    </template>
                    <button v-if="card.go" class="go" @click="router.push(card.go.to)">{{ card.go.label }}</button>
                </div>
            </div>
        </transition>
    </div>
</template>

<script setup lang="ts">
import { breakText } from '@/utils/linebreak';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, toRaw, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { petSound } from '@/utils/petSound';
import StylePicker from '@/room/StylePicker.vue';
import HelperMenu from '@/helper/HelperMenu.vue';
import HelperChat from '@/helper/HelperChat.vue';
import { useHelper } from '@/helper/useHelper';
import { RoomScene, type At, type Pick } from '@/room/RoomScene';
import StoryBadgeIcon from '@/book/StoryBadgeIcon.vue';
import { storyBadges } from '@/book/badges';
import { Placer, SLIDES, around, fits, grow, rectOf, tailPoints, type Cand, type Rect } from '@/room/placeBox';
import { SLOTS, type Slot } from '@/room/catalog';
import { defaultLayout, loadLocal, normalize, saveLocal, type Layout } from '@/room/layout';
import { lightAt, seasonAt } from '@/room/clock';
import { roomLayout, saveRoomLayout } from '@/api/kid';
import { childBadges, todayTasks } from '@/api/study';
import { listLabAttempts } from '@/api/lab';
import { useKidStore } from '@/store/kid';

/**
 * 首页：我的小书屋（3D，铺满全屏，镜头不转不缩放）。打开就是，不用登录（没登录用这台设备的体验账号）。
 *   房子：平时看外面，点房子进屋（屋里主要是学习）：书桌 → 课本，书架 → 故事馆，望远镜 → 星辰学院，电视 → 视频库，宝箱 → 单词，荣誉墙 / 作品架 → 勋章、作品；
 *         在屋里点院子 / 侧滑后退 / Esc 出门
 *   院子和学习助手的小屋：在院子里和助手玩（喂食、玩、摸头、装扮、猜拳、猜谜、聊天……从 frontadmin 搬来）；助手可以跟着进出房子
 *   白天黑夜、春夏秋冬跟着设备时间（room/clock.ts）
 *   换款式（没有单独的装扮模式）：屋里点摆设 / 墙 / 地板，有功能的家具长按不挪松手，外面长按房子；学习积分攒够了解锁新款式
 *   挪位置：屋里长按家具拖着走
 */

const kid = useKidStore();
const router = useRouter();
const route = useRoute();
/**
 * 进屋记在地址上（/?in=1）：iPad 上侧滑后退、浏览器后退就是“出门”，前进又进屋。
 * pushedIn：这条“进屋”记录是这次进屋时加的，出门按钮就退回去，不在历史里留一串
 */
let pushedIn = false;
function syncInsideUrl(v: boolean) {
    const has = route.query.in === '1';
    if (v && !has) {
        pushedIn = true;
        void router.push({ query: { ...route.query, in: '1' } });
    } else if (!v && has) {
        if (pushedIn) router.back();
        else {
            const { in: _in, ...rest } = route.query;
            void router.replace({ query: rest });
        }
        pushedIn = false;
    }
}
watch(
    () => route.query.in,
    (q) => {
        // 离开书屋去别的页面时地址也会变，那不是“出门”
        if (route.path !== '/') return;
        const on = q === '1';
        if (on === inside.value) return;
        if (!on) pushedIn = false;
        scene.value?.setInside(on);
    },
);
const host = ref<HTMLElement | null>(null);
const anchor = ref<HTMLElement | null>(null);
const scene = shallowRef<RoomScene | null>(null);
/** 点气泡：气泡盖在皮球上、点的地方正是球就踢球（测试员方案 C 第 8 轮：“球卡住啦”的气泡挡着球，孩子点球开了菜单），不然照旧开菜单 */
// ---------------------------------------------------------------- “想学哪一个？”（试玩开关后面）
const askGlow = ref<{ l: number; t: number; w: number; h: number } | null>(null);
const ASK_ID = { desk: 'desk', star: 'telescope' } as const;
function askIcon(kind: 'desk' | 'star') {
    return scene.value?.artSrcOf(ASK_ID[kind]) ?? `${base}room/${kind === 'desk' ? 'desk.oak' : 'telescope.blue'}.webp`;
}
/** 点了一个去处：助手说“好，走！”，那件家具闪 0.8 s，再跳过去（书桌 → 课本停在那一课；望远镜 → 星图选中那颗星） */
function onAsk(i: number) {
    const o = h.askPick(i);
    if (!o) return;
    const r = scene.value?.cardRect(ASK_ID[o.kind]);
    if (r) askGlow.value = { l: r.l, t: r.t, w: r.r - r.l, h: r.b - r.t };
    window.setTimeout(() => {
        askGlow.value = null;
        void router.push(o.go);
    }, 800);
}
function onBubbleTap(e: MouseEvent) {
    if (scene.value?.tapBallAt(e.clientX, e.clientY)) return;
    if (!h.menu.value) h.openMenu();
}
const layout = reactive<Layout>(defaultLayout());
type CardRow = { icon: string; name: string; sub: string; kind?: 'story' | 'task'; group?: string };
const card = ref<{ title: string; note?: string; empty: string; rows: CardRow[]; go?: { label: string; to: string }; emptyRing?: boolean; say?: string } | null>(null);
/**
 * 打开卡片时助手说一句：显示在卡片里（场景里的气泡在遮罩下面看不见，设计总监 12-23），读出来照旧；
 * 卡片关掉时这句气泡也收掉，不补出来
 */
function cardSay(text: string) {
    if (card.value) card.value.say = text;
    h.say(text, 4000);
}
function closeCard() {
    if (card.value?.say && h.bubble.value === card.value.say) h.bubble.value = '';
    card.value = null;
}
const HELPER_EMOJI: Record<string, string> = { owl: '🦉', robot: '🤖', panda: '🐼', fox: '🦊', cat: '🐱', rabbit: '🐰', dino: '🦖' };
const cardFace = computed(() => {
    const c = h.tutor.config as { avatar?: string; avatar_url?: string };
    return { img: c.avatar === 'custom' ? c.avatar_url || '' : '', emoji: HELPER_EMOJI[c.avatar || 'owl'] ?? '🦉' };
});
const no3d = ref(false);
/** 进屋了（平时在外面看房子，点房子进去） */
const inside = ref(false);
const INSIDE_KEY = 'sb-room-inside';
/** 欢迎的话（进屋时还挂着就收起来） */
let welcomeText = '';
const flatEntries = SLOTS.filter((s) => s.feature);

// ---------------------------------------------------------------- 学习助手（大脑在 useHelper，身体在场景的院子里）
const h = useHelper(() => scene.value);
/** 摸一下冒一颗爱心（同时最多三颗） */
const heartList = ref<number[]>([]);
watch(h.hearts, (n) => {
    if (h.reduced) return;
    heartList.value = [...heartList.value.slice(-2), n];
    window.setTimeout(() => (heartList.value = heartList.value.filter((x) => x !== n)), 1200);
});
const base = import.meta.env.BASE_URL;
const bubbleBox = ref<HTMLElement | null>(null);
const bubbleEl = ref<HTMLElement | null>(null);
const bubbleTail = ref<SVGPolygonElement | null>(null);
const bubbleTailEdge = ref<SVGPolygonElement | null>(null);
/** 气泡按行显示（断在标点 / 词边界，不拆词）；断不出来时为 null，退回平均宽度 + text-wrap */
const bubbleLines = ref<string[] | null>(null);
/** 气泡停靠在屏幕边（不带尖角，左边一个小头像 / “名字：”） */
const bubbleDocked = ref(false);
/** 助手现在是插画（停靠时的小头像从插画裁） */
const petArtOn = ref(false);
const bubblePlacer = new Placer();
/** 气泡、任务条都要躲开的：名字牌（会飘，外扩 16）、右上按钮、左下菜单（外扩 12） */
function blocksFor(sc: RoomScene): Rect[] {
    const out = sc.tagRects().map((q) => grow(q, 16));
    document.querySelectorAll('.hud .actions > *, .menu-dock > *').forEach((e) => {
        const r = rectOf(e);
        if (r.r - r.l > 1 && r.b - r.t > 1) out.push(grow(r, 12));
    });
    return out;
}
const measure = document.createElement('canvas').getContext('2d');
function bubbleLayout(dock: boolean): { width: number; lines: string[] | null } {
    const el = bubbleEl.value;
    if (!el || !measure) return { width: 0, lines: null };
    const cs = getComputedStyle(el);
    measure.font = `700 18px ${cs.fontFamily}`;
    const width = (s: string) => measure.measureText(s).width;
    const face = dock && petArtOn.value ? 44 : 0;
    const first = (h.prop.value ? 28 : 0) + (dock && !petArtOn.value ? width(`${h.tutor.config.name || '小智'}：`) + 2 : 0);
    const avail = Math.min(340, window.innerWidth * 0.8) - 32 - face;
    const text = h.bubble.value;
    const lines = breakText(text, avail, first, width);
    if (lines) return { width: Math.ceil(Math.max(...lines.map((l, i) => width(l) + (i === 0 ? first : 0))) + face + 32 + 2), lines };
    // 断不出来：平均宽度（不留孤字），交给 text-wrap
    const full = width(text);
    const n = Math.max(1, Math.ceil(full / (avail - first)));
    const inner = n === 1 ? full : Math.ceil(full / n) + 18;
    return { width: Math.ceil(inner + first + face + 32 + 2), lines: null };
}
function bubbleWidth(dock: boolean) {
    return bubbleLayout(dock).width;
}
/**
 * 停靠时的宽度：换字时算一次存起来（架构师 D1：原来 placeBubble 每帧都断一遍行、量几十上百次字宽）；
 * 底部安全区 resize 时才重量
 */
let dockWidth = 0;
let safeBottom = -1;
function onBubbleResize() {
    safeBottom = -1;
    dockWidth = 0;
    sizeBubble();
}
function sizeBubble() {
    const el = bubbleEl.value;
    if (!el) return;
    // 问“想学哪一个？”：整个气泡约 330 宽（两张 136～160 的卡 + 间距 12 + 左右内边距）
    if (h.ask.value) {
        const w = Math.min(340, window.innerWidth - 32);
        bubbleLines.value = null;
        dockWidth = w;
        el.style.width = `${w}px`;
        return;
    }
    // 停靠那版只断一次行（架构师基线 8：原来 bubbleWidth 和 bubbleLayout 各断一遍）
    const dl = bubbleLayout(true);
    dockWidth = dl.width;
    const got = bubbleDocked.value ? dl : bubbleLayout(false);
    bubbleLines.value = got.lines;
    el.style.width = `${got.width}px`;
}
watch([() => h.bubble.value, () => h.prop.value, bubbleDocked, petArtOn, () => h.ask.value], async () => {
    await nextTick();
    sizeBubble();
    // 场景不动时不重画、follow 不跑：换字改了宽，马上按新宽重摆一次（测试 12-23：侧放时气泡和尖分开 142）
    await nextTick();
    if (scene.value) placeBubble(scene.value);
});
/** 每帧：爱心跟着头顶；气泡按顺序找位置（直接改 transform，不走响应式） */
function follow() {
    const sc = scene.value;
    if (!sc) return;
    const p = sc.petScreen();
    if (anchor.value && p) anchor.value.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0)`;
    placeBubble(sc);
}
function placeBubble(sc: RoomScene) {
    const box = bubbleBox.value;
    const b = bubbleEl.value;
    // 没有气泡就别量助手的脸（架构师 12-23：每帧投几千个顶点白算）
    const face = box && b && h.bubble.value ? sc.petFace() : null;
    if (!box || !b || !h.bubble.value || !face) {
        bubblePlacer.reset();
        if (bubbleDocked.value) bubbleDocked.value = false;
        return;
    }
    const art = !!sc.pet?.artOn;
    if (art !== petArtOn.value) petArtOn.value = art;
    // 玩皮球时气泡不接点击：气泡常常盖在球上，孩子点球点到气泡开了菜单（测试员皮球第 10 轮）
    const through = sc.balling ? 'none' : '';
    if (b.style.pointerEvents !== through) b.style.pointerEvents = through;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (safeBottom < 0) safeBottom = parseFloat(getComputedStyle(box).paddingBottom) || 0;
    const safe = safeBottom;
    const bw = b.offsetWidth;
    const bh = b.offsetHeight;
    // 停靠时宽度不一样（多了小头像 / 名字），没停靠时按算出来的估
    if (!dockWidth) dockWidth = bubbleWidth(true);
    const dw = bubbleDocked.value ? bw : dockWidth;
    const dh = Math.max(bh, 64);
    const top = face.top ?? face.t;
    const head: Rect = { l: (face.l + face.r) / 2, r: (face.l + face.r) / 2, t: top, b: top };
    const cands: Cand[] = [];
    // ① 头顶正上方 ② 抬高 32、64（尖角拉长）。奶油色的尖离头顶 9，下面 3 px 纸边的尖离头顶 6（设计总监 第 3 轮）
    for (const raise of [0, 32, 64]) cands.push(...around(head, 'above', bw, bh, 9, 10 + raise, SLIDES, `top${raise}`));
    // ③ 头的侧面，先左后右：气泡侧边离头 14，尖角长 8、尖离头 6，尖对着头中心；上下可以滑，尖离圆角 ≥ 20（设计总监 放进书屋第 2 轮）
    const sideSlides = [0, -0.5, 0.5, -1, 1];
    cands.push(...around(face, 'left', bw, bh, 6, 8, sideSlides, 'side-l', 20), ...around(face, 'right', bw, bh, 6, 8, sideSlides, 'side-r', 20));
    // ④ 停靠：下方正中 → 左下 → 右下 → 左上
    const bottom = H - 20 - safe;
    // 停靠也尽量靠近助手：先试下方、气泡中心对准助手的 x（离屏幕边 ≥ 16），放不下再退回正中（设计总监 15.7 c7f2：书架前停正中离助手约 200 px，孩子要找“谁在问”）
    const px = Math.max(16, Math.min(W - 16 - dw, (face.l + face.r) / 2 - dw / 2));
    for (const [key, l, t] of [
        ['dock-bp', px, bottom - dh],
        ['dock-bc', (W - dw) / 2, bottom - dh],
        ['dock-bl', 16, bottom - dh],
        ['dock-br', W - 16 - dw, bottom - dh],
        ['dock-tl', 16, 16],
    ] as const)
        cands.push({ key, rect: { l, t, r: l + dw, b: t + dh }, tail: null });
    // 问“想学哪一个？”时不盖书桌和望远镜本身（离 ≥ 12）：点了以后要看它们闪
    const extra = h.ask.value ? ['desk', 'telescope'].map((id) => sc.cardRect(id)).filter((r): r is Rect => !!r).map((r) => grow(r, 12)) : [];
    const base = [...blocksFor(sc), face];
    const blocks = [...base, ...extra];
    const fitIn = (c: Cand, bs: Rect[]) => fits(c.rect, bs, 16, c.key.startsWith('dock-b') ? safe : 0);
    let ok = (c: Cand) => fitIn(c, blocks);
    if (h.ask.value) {
        // 问句气泡大（约 340 × 185）：再加上方正中 / 右上两个停靠点；哪儿都放不下时，在不压名字牌、不压脸的里面挑盖书桌 / 望远镜最少的
        // （测试员 c7b：减少动态时一个都放不下，退回下方正中，压住望远镜 52 px）
        for (const [key, l] of [
            ['dock-tc', (W - dw) / 2],
            ['dock-tr', W - 16 - dw],
        ] as const)
            cands.push({ key, rect: { l, t: 16, r: l + dw, b: 16 + dh }, tail: null });
        if (!cands.some(ok)) {
            const cover = (c: Cand) => extra.reduce((n, q) => n + Math.max(0, Math.min(c.rect.r, q.r) - Math.max(c.rect.l, q.l)) * Math.max(0, Math.min(c.rect.b, q.b) - Math.max(c.rect.t, q.t)), 0);
            const least = cands.filter((c) => fitIn(c, base)).sort((a, b) => cover(a) - cover(b))[0];
            if (least) ok = (c) => c === least || fitIn(c, blocks);
        }
    }
    const got = bubblePlacer.pick(cands, ok, 'dock-bc');
    if (!got) return;
    const dock = got.cand.tail === null;
    if (dock !== bubbleDocked.value) bubbleDocked.value = dock;
    box.style.transform = `translate3d(${Math.round(got.rect.l)}px, ${Math.round(got.rect.t)}px, 0)`;
    if (got.cand.tail && bubbleTail.value) {
        const pts = tailPoints(got.rect, { ...got.cand.tail, tip: [got.cand.tail.tip[0] + got.rect.l - got.cand.rect.l, got.cand.tail.tip[1] + got.rect.t - got.cand.rect.t] });
        bubbleTail.value.setAttribute('points', pts);
        bubbleTailEdge.value?.setAttribute('points', pts);
    }
}

// ---------------------------------------------------------------- 聊天：第一次打开时创建并朗读开场白
const chatMade = ref(false);
const chatRef = ref<InstanceType<typeof HelperChat> | null>(null);
watch(h.chat, async (on) => {
    if (!on || chatMade.value) return;
    chatMade.value = true;
    await nextTick();
    if (kid.bound) chatRef.value?.greetAloud();
});
// 菜单盖住助手：助手往外走到菜单旁边（设计总监 / 产品 12-23）；菜单展开动画完了再量
watch(h.menu, async (on) => {
    // 菜单关上：按全部停点规则再挪一次（菜单盖着时只顾着离开菜单，设计总监 3D 站位第 1 轮）
    if (!on) {
        window.setTimeout(() => {
            if (!h.menu.value) scene.value?.petSettle();
        }, 400);
        return;
    }
    await nextTick();
    window.setTimeout(() => {
        const el = document.querySelector('.menu-dock .menu');
        if (!h.menu.value || !el) return;
        const r = el.getBoundingClientRect();
        scene.value?.petSettle({ l: r.left - 12, t: r.top - 12, r: r.right + 12, b: r.bottom + 12 });
    }, 320);
});
/** Esc：先关聊天，再关菜单（电脑上用） */
function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if (h.chat.value) h.chat.value = false;
    else if (h.menu.value) h.menu.value = false;
    else if (picker.value) picker.value = null;
    else if (inside.value) scene.value?.setInside(false);
}
function setupPet() {
    const c = h.tutor.config;
    // 自定义形象：院子里做成一张纸片立牌（底下还搭着猫头鹰模型，图片加载不了时用它）
    const custom = c.avatar === 'custom' && c.avatar_url ? c.avatar_url : '';
    scene.value?.setPet(c.avatar === 'custom' ? 'owl' : c.avatar || 'owl', c.name || '小智', custom);
    h.attach();
}
watch(() => [h.tutor.config.avatar, h.tutor.config.name, h.tutor.config.avatar_url], setupPet);


// ---------------------------------------------------------------- 点家具
function needSetup() {
    h.say('现在连不上服务器，等一下再来看吧。也可以请爸爸妈妈点右上角的「登录」。', 5000);
}

function onPick(slot: Slot) {
    switch (slot.feature) {
        case 'textbook':
            return router.push('/course/book');
        case 'story':
            return router.push('/story/hall');
        case 'academy':
            return router.push('/lab/hall');
        case 'video':
            return router.push('/video/hall');
        case 'words':
            return router.push('/english/words');
        case 'honor':
            return showHonor();
        case 'works':
            return showWorks();
    }
}

/**
 * 荣誉墙（产品 12-22 打磨第 9 条）：本机的故事徽章总是有（没连服务器也显示、不弹“连不上”），连上了再合进任务勋章；
 * 两种都有时分两组（故事徽章在前）；什么都没有：没连上 → needSetup，连上了 → 空状态 + “去翻课本”
 */
async function showHonor() {
    const story = storyBadges(kid.childId);
    let task: { icon: string; name: string; sub: string }[] = [];
    if (kid.bound) {
        try {
            const res = await childBadges(kid.childId);
            task = res.list.filter((b) => b.earned_on > 0).map((b) => ({ icon: b.icon, name: b.name, sub: b.reason || b.description }));
        } catch {
            /* 提示已经弹过；故事徽章照样显示 */
        }
    }
    if (!story.length && !task.length && !kid.bound) return needSetup();
    const both = story.length > 0 && task.length > 0;
    const rows: CardRow[] = [
        ...story.map((b, i) => ({ icon: b.emoji, name: b.name, sub: `故事课《${b.title}》`, kind: 'story' as const, group: both && i === 0 ? '故事徽章' : undefined })),
        ...task.map((b, i) => ({ ...b, kind: 'task' as const, group: both && i === 0 ? '任务勋章' : undefined })),
    ];
    const note = [story.length ? `故事徽章 ${story.length} 枚` : '', task.length ? `任务勋章 ${task.length} 枚` : ''].filter(Boolean).join(' · ');
    card.value = rows.length
        ? { title: '🏅 我的荣誉墙', note, empty: '', rows }
        : { title: '🏅 我的荣誉墙', empty: '还没有徽章。听完一个故事课，徽章就会挂到这里！', rows, go: { label: '去翻课本', to: '/course/book' }, emptyRing: true };
    cardSay(story.length ? '这些徽章，都是你听故事学来的！' : '这里还空着呢，听完一个故事，徽章就会挂到这里！');
}

function showWorks() {
    if (!kid.bound) return needSetup();
    // 产品设计师 12-22：名字在这里看（架子上只画 icon）；新的在最上面；助手说一句固定的话；没作品给个去做的按钮
    const rows = works.value.map((w) => ({ icon: w.icon, name: w.name, sub: '星辰学院 · 探索工坊' }));
    const n = rows.length;
    card.value = n
        ? { title: '🖼️ 我的作品', note: `一共 ${n} 件，新做的在最上面`, empty: '', rows }
        : { title: '🖼️ 我的作品', empty: '还没有作品。去星辰学院做一件作品，就会挂到这个架子上。', rows, go: { label: '去星辰学院', to: '/lab/hall' } };
    cardSay(n ? '这些都是你在星辰学院亲手做的！' : '这里还空着呢，去星辰学院做一件，就挂到这里！');
}

// ---------------------------------------------------------------- 勋章、作品（荣誉墙和作品架上显示）
const works = ref<{ icon: string; name: string }[]>([]);
async function loadDyn() {
    // 本机的故事徽章不管连没连服务器都画（新得的在前），连上了再合进任务勋章
    const story = storyBadges(kid.childId).map((x) => ({ icon: x.emoji, kind: 'story' as const, at: x.at }));
    scene.value?.setDyn({ badges: story.map(({ icon, kind }) => ({ icon, kind })) });
    if (!kid.bound) return;
    const [b, w] = await Promise.allSettled([childBadges(kid.childId), listLabAttempts({ child_id: kid.childId, kind: 'make', page: 1, page_size: 20 })]);
    const task = b.status === 'fulfilled' ? b.value.list.filter((x) => x.earned_on > 0).map((x) => ({ icon: x.icon, kind: 'task' as const, at: x.earned_on * 1000 })) : [];
    const badges = [...story, ...task].sort((p, q) => q.at - p.at).map(({ icon, kind }) => ({ icon, kind }));
    if (w.status === 'fulfilled') {
        const seen = new Set<number>();
        works.value = w.value.list.filter((a) => a.status === 'done' && !seen.has(a.challenge_id) && seen.add(a.challenge_id)).map((a) => ({ icon: a.challenge?.emoji || '🛠️', name: a.challenge?.title || '作品' }));
    }
    scene.value?.setDyn({ badges, works: works.value.map((x) => ({ ...x })) });
}

// ---------------------------------------------------------------- 布局：本机一份，绑定了同步到后端
let updated = 0;
let saveTimer = 0;
/** 有改动还没存到后端 */
let dirty = false;
/** 天色和季节跟着设备时间（不存进布局；每分钟看一次，变了就换） */
const sky = reactive({ light: lightAt(), yard: seasonAt() });
let skyTimer = 0;
function tickSky() {
    const light = lightAt();
    const yard = seasonAt();
    if (light === sky.light && yard === sky.yard) return;
    sky.light = light;
    sky.yard = yard;
    apply();
}
function apply() {
    scene.value?.setLayout({ ...toRaw(layout), light: sky.light, yard: sky.yard });
}
function changed() {
    updated = Date.now();
    saveLocal(kid.childId, toRaw(layout), updated);
    apply();
    clearTimeout(saveTimer);
    dirty = true;
    if (kid.bound) saveTimer = window.setTimeout(pushRemote, 1500);
}
async function pushRemote() {
    dirty = false;
    try {
        const res = await saveRoomLayout(kid.childId, toRaw(layout), updated);
        if (!res.applied && res.layout) setLayout(normalize(res.layout as Layout), res.updated);
    } catch {
        /* 下次再存 */
    }
}
function setLayout(l: Layout, at: number) {
    Object.assign(layout, l);
    updated = at;
    saveLocal(kid.childId, l, at);
    apply();
}

/** 本机这个孩子的布局（没有就用没绑定时布置的），马上搭出来，不等网络 */
function applyLocal() {
    const local = loadLocal(kid.childId) ?? loadLocal(0);
    if (local) setLayout(local.layout, local.updated);
    else apply();
    return local;
}
/** 再取后端的，比本机新就换上；reapply：孩子变了（第一次打开没有缓存），先换成这个孩子的本机布局 */
async function loadLayout(reapply: boolean) {
    const local = reapply ? applyLocal() : loadLocal(kid.childId) ?? loadLocal(0);
    if (!kid.bound) return;
    try {
        const remote = await roomLayout(kid.childId);
        if (remote.layout && remote.updated > updated) setLayout(normalize(remote.layout as Layout), remote.updated);
        else if (local && local.updated > remote.updated) void pushRemote();
    } catch {
        /* 用本机的 */
    }
}

// ---------------------------------------------------------------- 换装扮的锁
const editable = ref(false);
function setEditable(on: boolean) {
    editable.value = on;
    scene.value?.setEditable(on);
    if (!on) picker.value = null;
}
function toggleEdit() {
    setEditable(!editable.value);
    if (!h.tutor.muted && h.tutor.config.sfx_enabled) petSound(editable.value ? 'pop' : 'boing', h.tutor.config.sfx_volume, h.tutor.config.avatar);
}
// ---------------------------------------------------------------- 换款式（没有单独的“装扮”模式：点摆设 / 墙 / 地板，长按家具松手，长按房子）
function setStyle(slot: string, id: string) {
    layout.styles = { ...layout.styles, [slot]: id };
    changed();
}
function setTheme(kind: 'wall' | 'floor' | 'house' | 'wallColor' | 'floorColor', id: string) {
    layout[kind] = id;
    changed();
}
/** 挪过的家具放回默认位置 */
function unmove(slot: string) {
    const pos = { ...layout.pos };
    delete pos[slot];
    layout.pos = pos;
    picker.value = null;
    changed();
}
// ---------------------------------------------------------------- 换款式的小弹框（点哪件就在它旁边弹出）
const picker = ref<{ pick: Pick; at: At } | null>(null);
/** 换一件点就重新弹（位置跟着变） */
const pickerKey = ref(0);
function openPicker(p: Pick | null, at?: At) {
    if (!p || !at || !(p.kind === 'slot' || p.kind === 'wall' || p.kind === 'floor' || p.kind === 'house')) {
        picker.value = null;
        return;
    }
    h.menu.value = false;
    pickerKey.value++;
    picker.value = { pick: p, at };
}
function closePicker() {
    picker.value = null;
}

// ---------------------------------------------------------------- 书桌上的便签：今日任务条
const strip = ref<{ loading: boolean; done: number; items: { title: string; done: boolean }[] } | null>(null);
/**
 * 任务条贴着便签放（设计总监 放进书屋第 1 轮）：便签上方 → 下方 → 左侧 → 右侧，尖角指着便签、尖离便签 6 px；
 * 宽按内容（260 ～ 45% 屏宽）；不碰名字牌、右上按钮、屏幕边。在屋外（或没有 3D）时还是屏幕正中那张。
 * null = 屏幕正中；points 为空 = 正在量大小（先按贴着放的样子排一次版、看不见）
 */
const stripEl = ref<HTMLElement | null>(null);
const stripAt = ref<{ l: number; t: number; points: string } | null>(null);
const stripStyle = computed(() => (stripAt.value ? { left: `${stripAt.value.l}px`, top: `${stripAt.value.t}px`, visibility: stripAt.value.points ? undefined : ('hidden' as const) } : undefined));
async function anchorStrip() {
    const sc = scene.value;
    const note = inside.value ? sc?.noteRect() : null;
    if (!sc || !note) return void (stripAt.value = null);
    stripAt.value = { l: 0, t: 0, points: '' };
    await nextTick();
    const el = stripEl.value;
    if (!el) return;
    const w = el.offsetWidth;
    const hh = el.offsetHeight;
    const cands = [...around(note, 'above', w, hh, 6, 12, SLIDES, 'above'), ...around(note, 'below', w, hh, 6, 12, SLIDES, 'below'), ...around(note, 'left', w, hh, 6, 12, [0, -0.5, 0.5, -1, 1], 'left'), ...around(note, 'right', w, hh, 6, 12, [0, -0.5, 0.5, -1, 1], 'right')];
    const blocks = [...blocksFor(sc), note];
    const c = cands.find((x) => fits(x.rect, blocks)) ?? cands[0];
    stripAt.value = { l: c.rect.l, t: c.rect.t, points: c.tail ? tailPoints(c.rect, c.tail) : '' };
}
let stripTimer = 0;
async function openTasks() {
    h.menu.value = false;
    picker.value = null;
    strip.value = { loading: kid.bound, done: 0, items: [] };
    void anchorStrip();
    clearTimeout(stripTimer);
    stripTimer = window.setTimeout(goTasks, 3500);
    if (!kid.bound) return;
    try {
        const r = await todayTasks(kid.childId);
        const all = [...r.main, ...r.side];
        if (strip.value) strip.value = { loading: false, done: all.filter((t) => t.status === 2).length, items: all.map((t) => ({ title: t.title, done: t.status === 2 })) };
        // 内容变了，大小跟着变：重新找位置
        void anchorStrip();
    } catch {
        if (strip.value) strip.value = { loading: false, done: 0, items: [] };
    }
}
function closeStrip() {
    clearTimeout(stripTimer);
    strip.value = null;
}
function goTasks() {
    clearTimeout(stripTimer);
    if (!strip.value && !no3d.value) return;
    strip.value = null;
    void router.push('/study/space');
}

function resetLayout() {
    picker.value = null;
    scene.value?.select(null);
    Object.assign(layout, defaultLayout());
    changed();
}

let welcomeTimer = 0;
/** 页面已经离开（onMounted 里等网络时孩子就点走了：后面的定时器别再建） */
let disposed = false;
onMounted(async () => {
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onBubbleResize);
    skyTimer = window.setInterval(tickSky, 60_000);
    try {
        scene.value = new RoomScene(host.value!, {
            onPick,
            onSelect: (p, at) => openPicker(p, at),
            onStyleTap: (p, at) => openPicker(p, at),
            onNote: openTasks,
            onMoved: (id, pos) => {
                layout.pos = { ...layout.pos, [id]: pos };
                changed();
            },
            onPet: h.onPet,
            onBallAtPet: h.ballAtPet,
            // 小特效：开着菜单 / 聊天 / 挑选卡片时不出（产品 PRODUCT：回来也不补放）
            fxOk: () => !h.menu.value && !h.chat.value && !picker.value,
            onTapOther: () => {
                h.menu.value = false;
                picker.value = null;
                // 任务条弹着时点了别处（包括书桌）：收起来，不再 3.5 秒后跳走（产品 12-22：点错了能取消）
                closeStrip();
            },
            onInside: (v) => {
                inside.value = v;
                // 刚进屋时“点房子进屋”的欢迎话还挂着：收起来，别盖住屋里的家具
                if (v && welcomeText && h.bubble.value === welcomeText) h.bubble.value = '';
                if (!v) picker.value = null; // Esc / 侧滑出门：屋里家具的款式框别留在外景上
                if (!v && editable.value) setEditable(false); // 出门就锁上
                syncInsideUrl(v);
                // 记住在屋里：去书桌、书架这些页面再回来，还在屋里（关掉重开才回到外面）
                try {
                    sessionStorage.setItem(INSIDE_KEY, v ? '1' : '');
                } catch {
                    /* 隐私模式下忽略 */
                }
            },
            onFrame: follow,
        });
        // 只在开发服务器上：给 box 上的测试员用（摆助手位置、读状态），线上包里没有
        if (import.meta.env.DEV) (window as unknown as { __room: RoomScene }).__room = scene.value;
        // 测试用：让助手说一句话（看气泡放哪），__helper.say('……', 毫秒)
        if (import.meta.env.DEV) (window as unknown as { __helper: typeof h }).__helper = h;
        // 计量连跑（ARCH 5.1）：__roomRun(n, {dt, draw, sync, walkTo, pr, shadow})、__roomFace(k)
        if (import.meta.env.DEV) {
            const sc = scene.value;
            void import('@/room/devRun').then(({ roomRun, faceCost, roomPause, roomStep, roomResume }) => {
                const w = window as unknown as Record<string, unknown>;
                w.__roomRun = (n: number, o?: Parameters<typeof roomRun>[2]) => roomRun(sc, n, o);
                w.__roomFace = (k?: number) => faceCost(sc, k);
                // 逐帧拍小片：__roomPause()、__roomStep(n, dt)、__roomResume()；脚的位置 __room.pet.feet()
                w.__roomPause = () => roomPause(sc);
                w.__roomStep = (n?: number, dt?: number) => roomStep(sc, n, dt);
                w.__roomResume = () => roomResume(sc);
            });
        }
    } catch {
        no3d.value = true;
    }
    scene.value?.setPetFollow(h.followHome.value);
    try {
        if (route.query.in === '1' || sessionStorage.getItem(INSIDE_KEY)) scene.value?.setInside(true, true);
    } catch {
        /* 隐私模式下忽略 */
    }
    // 房子先用本机的布局搭出来（服务器慢、连不上也不会只看到天空），再等网络
    const firstId = kid.childId;
    applyLocal();
    await kid.load();
    const tutorReady = kid.bound ? h.tutor.load(kid.childId).catch(() => undefined) : Promise.resolve();
    await loadLayout(kid.childId !== firstId);
    await tutorReady;
    if (disposed) return;
    setupPet();
    // 敲屏幕的门槛：书屋里开着卡片、任务条、款式、装扮锁就不演；裂纹不盖 hud 和名字牌
    h.setUiBusy(() => !!card.value || !!strip.value || !!picker.value || editable.value);
    h.setKnockAvoid(() => (scene.value ? blocksFor(scene.value) : []));
    // 开发地址 ?antic=knock：马上敲一次（测试员拼小片看）
    // 欢迎气泡挂着（talking）会挡住：每 0.5 s 再试一次，最多 15 s（测试员读代码：1.5 s 时欢迎语还在）
    if (import.meta.env.DEV && route.query.antic === 'knock') {
        let tries = 0;
        const go = () => !disposed && !h.knock(true) && ++tries < 30 && window.setTimeout(go, 500);
        window.setTimeout(go, 1500);
    }
    // 开发地址 ?antic=ball：马上自己玩一次皮球（同样每 0.5 s 再试，最多 15 s；离球远照样不玩）
    if (import.meta.env.DEV && route.query.antic === 'ball') {
        let tries = 0;
        const go = () => !disposed && !h.playBall(true) && ++tries < 30 && window.setTimeout(go, 500);
        window.setTimeout(go, 1500);
    }
    // 睡懒觉（试玩开关后面）：当天第一次打开、在院子里，约 1/3 的日子还在睡；开发地址 ?antic=nap 直接睡
    if (!inside.value) h.napOnOpen(import.meta.env.DEV && route.query.antic === 'nap');
    void loadDyn();
    const name = kid.child?.nickname || kid.child?.name || '';
    // 已经在屋里（从别的页面回来）就不说“点房子进屋”（测试 12-22）
    const hi = name ? `${name}，欢迎回到小书屋！` : '欢迎来到小书屋！';
    welcomeTimer = window.setTimeout(() => {
        if (h.bubble.value) return;
        welcomeText = inside.value ? `${hi}点一点家具，就能开始学习。` : `${hi}点房子进屋学习，在院子里可以和我玩。`;
        h.react({ key: 'wave', prop: '👋' }, welcomeText, 5000);
    }, 900);
});
onBeforeUnmount(() => {
    disposed = true;
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onBubbleResize);
    clearTimeout(saveTimer);
    clearTimeout(welcomeTimer);
    clearTimeout(stripTimer);
    clearInterval(skyTimer);
    // 先拆掉场景再补存：补存时服务器上的更新也只写本机，不会去动已经拆掉的场景
    scene.value?.dispose();
    scene.value = null;
    if (kid.bound && dirty) void pushRemote();
});
</script>

<style scoped>
.room-page {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: radial-gradient(ellipse at 50% 35%, #fff6e4 0%, #f3dfbd 60%, #e6c99c 100%);
    transition: background 0.6s;
}
.room-page.dusk {
    background: radial-gradient(ellipse at 50% 35%, #ffe1c2 0%, #f2b98f 60%, #c98a6a 100%);
}
.room-page.night {
    background: radial-gradient(ellipse at 50% 35%, #3a4677 0%, #222b52 60%, #141a36 100%);
}
.stage {
    position: absolute;
    inset: 0;
}
.flat-room {
    position: absolute;
    inset: 90px 20px 200px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 18px;
    color: var(--ink-2);
    font-weight: 700;
}
.flat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, 150px);
    justify-content: center;
    gap: 16px;
    width: min(760px, 100%);
}
.flat-grid button {
    height: 140px;
    border: 0;
    border-radius: 22px;
    background: #fffaf0;
    box-shadow: 0 5px 0 var(--paper-edge), 0 10px 22px rgba(70, 45, 20, 0.15);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 18px;
    cursor: pointer;
}
.flat-grid span {
    font-size: 50px;
}
.hud {
    position: fixed;
    left: 0;
    right: 0;
    top: max(12px, env(safe-area-inset-top));
    padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
    display: flex;
    justify-content: flex-end;
    align-items: flex-start;
    pointer-events: none;
    z-index: 20;
}
.pill.lock {
    min-width: 52px;
    font-size: 20px;
}
.pill.lock.open {
    background: #ffe27a;
    box-shadow: 0 0 0 3px #f5a742;
}
.actions {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 10px;
}
/* 贴在便签上方的任务条：紧凑一点，底下一个尖角指着便签 */
.task-strip.anchored {
    bottom: auto;
    width: fit-content;
    min-width: 260px;
    max-width: 45vw;
    padding: 16px 18px 14px;
    transform: none;
}
.task-strip.anchored.strip-enter-from,
.task-strip.anchored.strip-leave-to {
    transform: translateY(-12px);
}
.task-strip.anchored b {
    font-size: 22px;
    letter-spacing: 2px;
}
/* 便签点开的任务条：像一张贴在屏幕上的纸条 */
.task-strip {
    position: fixed;
    left: 50%;
    top: 22%;
    z-index: 40;
    width: min(420px, 86vw);
    padding: 26px 26px 20px;
    transform: translateX(-50%) rotate(-1.5deg);
    background: #ffe27a;
    color: #4a3410;
    border-radius: 4px;
    box-shadow: 0 18px 40px rgba(70, 45, 20, 0.3);
    cursor: pointer;
}
.task-strip b {
    display: block;
    font-size: 26px;
    letter-spacing: 4px;
    color: #c0392b;
}
.task-strip p {
    margin: 8px 0 0;
    font-size: 18px;
}
.strip-pin {
    position: absolute;
    top: -16px;
    left: 50%;
    font-size: 30px;
    transform: translateX(-50%);
}
.strip-count {
    font-weight: 800;
}
.task-strip ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font-size: 18px;
    line-height: 1.7;
}
.task-strip li.ok {
    color: #8a7340;
    text-decoration: line-through;
}
.strip-enter-active,
.strip-leave-active {
    transition:
        transform 0.3s ease,
        opacity 0.3s ease;
}
.strip-enter-from,
.strip-leave-to {
    opacity: 0;
    transform: translateX(-50%) translateY(-30px) rotate(-6deg);
}
.pill {
    height: 48px;
    padding: 0 20px;
    border: 0;
    border-radius: 999px;
    background: rgba(255, 250, 240, 0.95);
    font-size: 17px;
    font-weight: 800;
    box-shadow: 0 6px 18px rgba(70, 45, 20, 0.18);
    cursor: pointer;
}
.pill.primary {
    background: var(--red);
    color: #fff;
    box-shadow: 0 4px 0 #b8402f, 0 8px 18px rgba(70, 45, 20, 0.2);
}
.anchor {
    position: fixed;
    left: 0;
    top: 0;
    /* 在菜单（25）、聊天框（26）上面：万一挨着，气泡也不会被盖住 */
    z-index: 27;
    width: 0;
    height: 0;
    pointer-events: none;
    will-change: transform;
}
/* 气泡的位置框（左上角 = 气泡左上角），每帧由 placeBubble 挪；底下的内边距只用来读 iPad 底部安全区 */
/* “想学哪一个？”（设计总监 STYLE 15.7）：问句 20 px；两张一样重的卡 136～160 × 96、间距 12；图标 44；名字 17～18 px 最多 2 行；“等会儿”高 44、最小宽 88、不填底、靠右 */
.bubble.asking {
    font-size: 20px;
}
.ask {
    margin-top: 10px;
}
.ask-cards {
    display: flex;
    gap: 12px;
}
.ask-card {
    flex: 1 1 0;
    min-width: 0;
    max-width: 160px;
    height: 96px;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 4px;
    padding: 6px 8px;
    border: 1.5px solid #c9a45c;
    border-radius: 14px;
    background: #fff4dc;
    color: #3b2f2a;
    font: inherit;
    cursor: pointer;
}
.ask-card b {
    font-size: 17px;
    line-height: 1.2;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.ask-ico {
    width: 44px;
    height: 44px;
    background: center / contain no-repeat;
}
.ask-later {
    display: block;
    margin: 6px 0 -4px auto;
    min-width: 88px;
    min-height: 44px;
    border: none;
    background: none;
    color: #7a4a2a;
    font: inherit;
    font-size: 17px;
    cursor: pointer;
}
.ask-glow {
    position: fixed;
    z-index: 26;
    pointer-events: none;
    border-radius: 28px;
    box-shadow: 0 0 26px 14px rgba(255, 246, 222, 0.85);
    opacity: 0;
    animation: ask-glow 0.8s ease-in-out;
}
@keyframes ask-glow {
    0%,
    50%,
    100% {
        opacity: 0;
    }
    25%,
    75% {
        opacity: 1;
    }
}
@media (prefers-reduced-motion: reduce) {
    .ask-glow {
        animation: none;
        opacity: 0.8;
    }
}
.bubble-box {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 27;
    width: 0;
    height: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    pointer-events: none;
    will-change: transform;
}
/* 尖角（气泡、任务条共用）：SVG 多边形，从框边伸到目标 */
.box-tail {
    position: absolute;
    left: 0;
    top: 0;
    overflow: visible;
    pointer-events: none;
}
.box-tail polygon {
    fill: #fffaf0;
}
.task-strip .box-tail polygon {
    fill: #ffe27a;
}
/* 尖角下面的纸边：和气泡底边那条 3 px 同色（不用 filter，iPad Safari 对 SVG 里的元素不认） */
.box-tail .tail-edge {
    fill: var(--paper-edge);
}
/* 停靠时左边的小头像（从插画站姿 A 裁出头） */
.bubble-face {
    float: left;
    width: 40px;
    height: 40px;
    margin: 0 8px 0 -4px;
    border-radius: 50%;
    background-color: #f3e6d2;
    background-repeat: no-repeat;
    background-size: 48.8px 66.1px;
    background-position: -4.4px 2px;
    box-shadow: inset 0 0 0 2px #fffaf0;
}
.bubble-name {
    color: #7a4a2a;
}
.bubble {
    position: absolute;
    left: 0;
    top: 0;
    padding: 12px 16px;
    border-radius: 16px;
    background: #fffaf0;
    font-size: 18px;
    text-wrap: balance;
    font-weight: 700;
    line-height: 1.5;
    pointer-events: auto;
    cursor: pointer;
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 8px 20px rgba(70, 45, 20, 0.2);
}
/* 已经按行断好：不再自动折行 */
.bubble.lined {
    text-wrap: wrap;
    white-space: nowrap;
}
.prop {
    margin-right: 6px;
    font-size: 22px;
    vertical-align: -2px;
}
.heart {
    position: absolute;
    left: -10px;
    top: 0;
    font-size: 26px;
    animation: heart-up 1.2s ease-out forwards;
}
@keyframes heart-up {
    from {
        transform: translateY(20px) scale(0.6);
        opacity: 1;
    }
    to {
        transform: translateY(-60px) scale(1.2);
        opacity: 0;
    }
}
.helper-btn {
    position: fixed;
    left: 16px;
    bottom: max(16px, env(safe-area-inset-bottom));
    z-index: 20;
}
.flat-bubble {
    position: fixed;
    top: auto;
    left: auto;
    right: 16px;
    bottom: 80px;
    transform: none;
    z-index: 20;
}
/* 菜单、聊天放在左边：助手住在右边的院子里，打开菜单也看得到它 */
.menu-dock {
    position: fixed;
    left: max(14px, env(safe-area-inset-left));
    bottom: max(14px, env(safe-area-inset-bottom));
    z-index: 25;
}
.chat-dock {
    position: fixed;
    left: max(14px, env(safe-area-inset-left));
    top: 84px;
    bottom: max(14px, env(safe-area-inset-bottom));
    width: min(420px, calc(100vw - 28px));
    z-index: 26;
    display: flex;
    border-radius: 20px;
    overflow: hidden;
    background: var(--paper);
    box-shadow: 0 16px 40px rgba(40, 28, 16, 0.3);
}
.chat-dock > * {
    flex: 1;
    min-height: 0;
}
.bubble-leave-active {
    /* 正在淡出的气泡不挡点击（测试员皮球第 10 轮） */
    pointer-events: none;
}
.bubble-enter-active,
.bubble-leave-active {
    transition:
        opacity 0.25s,
        transform 0.3s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.bubble-enter-from,
.bubble-leave-to {
    opacity: 0;
    transform: translateY(10px) scale(0.9);
}
.mask {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    background: rgba(40, 28, 16, 0.35);
}
.card {
    position: relative;
    width: min(520px, 92vw);
    max-height: 76vh;
    overflow: auto;
    padding: 26px 24px;
    border-radius: 20px;
    background: var(--paper) var(--grain);
    box-shadow: 0 20px 50px rgba(40, 28, 16, 0.35);
}
.card h2 {
    margin: 0 0 14px;
    font-size: 26px;
}
.x {
    position: absolute;
    right: 14px;
    top: 14px;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: #f3e8d3;
    font-size: 18px;
    cursor: pointer;
}
.rows {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 14px;
    background: #fffdf6;
    box-shadow: 0 2px 0 var(--paper-edge);
}
.row {
    min-height: 64px;
}
.row .ic {
    font-size: 34px;
}
.row b {
    display: block;
    font-size: 18px;
}
.row small {
    color: var(--ink-2);
    font-size: 15px;
}
/* 荣誉墙卡片：故事徽章 / 任务勋章两种图标、分组名、空状态（STYLE 14.6） */
.ic-story {
    flex: none;
}
.ic-task {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    margin-top: 10px;
    border-radius: 50%;
    background: #f5c542;
    font-size: 24px;
}
.ic-task i {
    position: absolute;
    left: 16px;
    top: -12px;
    width: 12px;
    height: 14px;
    background: #d9785a;
    z-index: -1;
}
.group {
    margin: 6px 0 0;
    color: var(--ink-2);
    font-size: 15px;
    font-weight: 800;
}
/* 卡片里助手说的那句（设计总监 12-23） */
.card-say {
    display: flex;
    gap: 12px;
    align-items: center;
    margin: 4px 0 12px;
}
.say-face {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    margin: 0;
    float: none;
    overflow: hidden;
    border-radius: 50%;
    background-color: #f3e8d3;
    box-shadow:
        inset 0 0 0 2px #fffaf0,
        0 2px 0 var(--paper-edge);
    font-size: 24px;
    object-fit: cover;
}
.card-say p {
    position: relative;
    margin: 0;
    padding: 8px 14px;
    border-radius: 14px;
    background: #fff4d6;
    color: #5a4636;
    font-size: 18px;
    font-weight: 600;
    line-height: 1.5;
    box-shadow: 0 2px 0 var(--paper-edge);
    text-wrap: balance;
}
.card-say p::before {
    content: '';
    position: absolute;
    left: -8px;
    top: 50%;
    margin-top: -7px;
    border-style: solid;
    border-width: 7px 8px 7px 0;
    border-color: transparent #fff4d6 transparent transparent;
}
.empty-ring {
    display: block;
    width: 64px;
    height: 64px;
    margin: 4px auto 10px;
    border: 3px dashed #8fb3d9;
    border-radius: 50%;
}
.empty {
    color: var(--ink-2);
    font-size: 17px;
    line-height: 1.6;
}
.note {
    margin: -8px 0 12px;
    color: var(--ink-2);
    font-size: 16px;
}
.go {
    display: block;
    margin: 14px auto 0;
    min-height: 56px;
    padding: 0 28px;
    border: 0;
    border-radius: 28px;
    background: #d9785a;
    color: #fffaf0;
    font-size: 19px;
    font-weight: 700;
    cursor: pointer;
}
.pop-enter-active,
.pop-leave-active {
    transition: opacity 0.25s;
}
.pop-enter-from,
.pop-leave-to {
    opacity: 0;
}
</style>
