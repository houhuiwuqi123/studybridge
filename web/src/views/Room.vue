<template>
    <div class="room-page" :class="layout.light">
        <div ref="host" class="stage" />

        <!-- 这台设备不支持 3D：一排大按钮代替房间里的家具 -->
        <div v-if="no3d" class="flat-room">
            <p>这台设备打不开 3D 书屋，先用这些按钮吧</p>
            <div class="flat-grid">
                <button v-for="s in flatEntries" :key="s.id" @click="onPick(s)">
                    <span>{{ s.emoji }}</span>
                    <b>{{ s.label }}</b>
                </button>
            </div>
        </div>

        <!-- 顶上：我是谁、积分；右边装扮 / 设置 -->
        <div v-if="!decorating" class="hud">
            <div class="me">
                <span class="av">{{ kid.child?.avatar || '🏠' }}</span>
                <div>
                    <b>{{ title }}</b>
                    <small v-if="kid.bound">⭐ {{ kid.points }} 积分</small>
                    <small v-else>还没有设置这台设备</small>
                </div>
            </div>
            <div class="actions">
                <button v-if="!no3d" class="pill primary" @click="startDecor">🎨 装扮书屋</button>
                <button class="pill" title="设置这台设备" @click="router.push('/setup')">{{ kid.bound ? '⚙️' : '🔑 请爸爸妈妈设置' }}</button>
            </div>
        </div>

        <!-- 助手头顶的气泡：每帧跟着它在院子里的位置 -->
        <div v-show="!decorating && !no3d" ref="anchor" class="anchor">
            <transition name="bubble">
                <div v-if="h.bubble.value" class="bubble" @click="h.menu.value || h.openMenu()">
                    <span v-if="h.prop.value" class="prop">{{ h.prop.value }}</span>{{ h.bubble.value }}
                </div>
            </transition>
            <span v-for="n in heartList" :key="n" class="heart">💗</span>
        </div>

        <!-- 没有 3D 时助手只剩气泡和菜单入口 -->
        <button v-if="no3d && !decorating" class="pill helper-btn" @click="h.openMenu()">🐾 {{ h.tutor.config.name }}</button>
        <div v-if="no3d && h.bubble.value" class="bubble flat-bubble">{{ h.bubble.value }}</div>

        <div v-if="!decorating" class="menu-dock">
            <HelperMenu :h="h" />
        </div>

        <transition name="pop">
            <div v-if="chatMade" v-show="h.chat.value" class="chat-dock">
                <HelperChat ref="chatRef" closable @close="h.chat.value = false" />
            </div>
        </transition>

        <DecorPanel v-if="decorating" :layout="layout" :selected="selected" :points="kid.points" @style="setStyle" @change="setTheme" @done="endDecor" @reset="resetLayout" />

        <!-- 荣誉墙 / 作品架点开的卡片 -->
        <transition name="pop">
            <div v-if="card" class="mask" @click.self="card = null">
                <div class="card">
                    <button class="x" @click="card = null">✕</button>
                    <h2>{{ card.title }}</h2>
                    <div v-if="card.rows.length" class="rows">
                        <div v-for="(r, i) in card.rows" :key="i" class="row">
                            <span class="ic">{{ r.icon }}</span>
                            <div>
                                <b>{{ r.name }}</b>
                                <small>{{ r.sub }}</small>
                            </div>
                        </div>
                    </div>
                    <p v-else class="empty">{{ card.empty }}</p>
                </div>
            </div>
        </transition>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, toRaw, watch } from 'vue';
import { useRouter } from 'vue-router';
import DecorPanel from '@/room/DecorPanel.vue';
import HelperMenu from '@/helper/HelperMenu.vue';
import HelperChat from '@/helper/HelperChat.vue';
import { useHelper } from '@/helper/useHelper';
import { RoomScene, type Pick } from '@/room/RoomScene';
import { SLOTS, type Slot } from '@/room/catalog';
import { defaultLayout, loadLocal, normalize, saveLocal, type Layout } from '@/room/layout';
import { roomLayout, saveRoomLayout } from '@/api/kid';
import { childBadges } from '@/api/study';
import { listLabAttempts } from '@/api/lab';
import { useKidStore } from '@/store/kid';

/**
 * 首页：我的小书屋（3D，铺满全屏）。打开就是，不用登录。
 *   左边是剖开的房子：点书桌 → 课本，书架 → 故事馆（纸艺立体书），望远镜 → 星辰学院，荣誉墙 / 作品架 → 勋章、作品
 *   右边是院子和学习助手的小屋：助手只在院子和小屋里活动，互动（喂食、玩、摸头、装扮、猜拳、猜谜、聊天……）从 frontadmin 搬来
 *   「装扮书屋」：只换款式——每件家具、墙纸、地板、房子外观、院子、灯光；学习积分攒够了解锁新款式
 */

const kid = useKidStore();
const router = useRouter();
const host = ref<HTMLElement | null>(null);
const anchor = ref<HTMLElement | null>(null);
const scene = shallowRef<RoomScene | null>(null);
const layout = reactive<Layout>(defaultLayout());
const decorating = ref(false);
const selected = ref<Pick | null>(null);
const card = ref<{ title: string; empty: string; rows: { icon: string; name: string; sub: string }[] } | null>(null);
const no3d = ref(false);
const flatEntries = SLOTS.filter((s) => s.feature);
const title = computed(() => (kid.child ? `${kid.child.nickname || kid.child.name}的小书屋` : '我的小书屋'));

// ---------------------------------------------------------------- 学习助手（大脑在 useHelper，身体在场景的院子里）
const h = useHelper(() => scene.value);
/** 摸一下冒一颗爱心（同时最多三颗） */
const heartList = ref<number[]>([]);
watch(h.hearts, (n) => {
    if (h.reduced) return;
    heartList.value = [...heartList.value.slice(-2), n];
    window.setTimeout(() => (heartList.value = heartList.value.filter((x) => x !== n)), 1200);
});
/** 气泡每帧跟着助手的头（直接改 transform，不走响应式）；助手在屏幕边上时气泡往里收，不被裁掉 */
function follow() {
    const el = anchor.value;
    const p = scene.value?.petScreen();
    if (!el || !p) return;
    const w = window.innerWidth;
    const half = Math.min(170, w * 0.42);
    // 菜单开着（在左下角）：气泡左边不进菜单；屏幕太窄放不下就算了（气泡在菜单上面一层）
    const menuRight = h.menu.value && !decorating.value ? Math.min(380, w * 0.92) + 22 : 0;
    const lo = menuRight && menuRight + half * 2 <= w ? menuRight + half : half;
    const x = Math.max(lo, Math.min(w - half, p.x));
    const y = Math.max(140, p.y);
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    el.style.setProperty('--tail', `${Math.round(Math.max(-half + 20, Math.min(half - 20, p.x - x)))}px`);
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
/** Esc：先关聊天，再关菜单（电脑上用） */
function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if (h.chat.value) h.chat.value = false;
    else if (h.menu.value) h.menu.value = false;
}
function setupPet() {
    const c = h.tutor.config;
    // 自定义形象：院子里做成一张纸片立牌（底下还搭着猫头鹰模型，图片加载不了时用它）
    const custom = c.avatar === 'custom' && c.avatar_url ? c.avatar_url : '';
    scene.value?.setPet(c.avatar === 'custom' ? 'owl' : c.avatar || 'owl', c.name || '小智', custom);
    h.attach();
}
watch(() => [h.tutor.config.avatar, h.tutor.config.name, h.tutor.config.avatar_url], setupPet);

const CHAT: Record<string, string> = {
    window: '外面的天气真好！',
    bed: '学累了就躺一会儿，休息好了再继续。',
    seat: '坐端正，眼睛离书本远一点哦。',
    corner: '房间角落也要收拾得整整齐齐。',
    lamp: '晚上看书要开灯，保护眼睛。',
    clock: '滴答滴答，时间过得真快，抓紧学习吧！',
    rug: '在地毯上打个滚吧！',
    toy: '玩一会儿，再去学习吧！',
};

// ---------------------------------------------------------------- 点家具
function needSetup() {
    h.say('这里要先请爸爸妈妈设置一下这台设备哦。点右上角的「请爸爸妈妈设置」。', 6000);
}

function onPick(slot: Slot) {
    switch (slot.feature) {
        case 'textbook':
            if (!kid.bound) return needSetup();
            return router.push('/read/textbook');
        case 'story':
            return router.push('/read/story');
        case 'academy':
            return router.push('/read/academy');
        case 'video':
            return h.say('视频库还在准备，以后在这里看动画、学英语。');
        case 'words':
            return h.say('单词宝箱还没打开，以后每学会一个单词就收进一张卡片。');
        case 'honor':
            return showHonor();
        case 'works':
            return showWorks();
    }
    const line = CHAT[slot.id];
    if (line) h.say(line, 3500);
}

async function showHonor() {
    if (!kid.bound) return needSetup();
    try {
        const res = await childBadges(kid.childId);
        const got = res.list.filter((b) => b.earned_on > 0);
        card.value = {
            title: '🏅 我的勋章',
            empty: '还没有勋章。每天完成学习任务，就会得到勋章，挂在墙上！',
            rows: got.map((b) => ({ icon: b.icon, name: b.name, sub: b.reason || b.description })),
        };
    } catch {
        /* 提示已经弹过 */
    }
}

function showWorks() {
    if (!kid.bound) return needSetup();
    const rows = works.value.map((w) => ({ icon: w.icon, name: w.name, sub: '星辰学院 · 探索工坊' }));
    card.value = { title: '🖼️ 我的作品', empty: '还没有作品。去星辰学院做一件作品，就会摆到这个架子上。', rows };
}

// ---------------------------------------------------------------- 勋章、作品（荣誉墙和作品架上显示）
const works = ref<{ icon: string; name: string }[]>([]);
async function loadDyn() {
    if (!kid.bound) return;
    const [b, w] = await Promise.allSettled([childBadges(kid.childId), listLabAttempts({ child_id: kid.childId, kind: 'make', page: 1, page_size: 20 })]);
    const badges = b.status === 'fulfilled' ? b.value.list.filter((x) => x.earned_on > 0).map((x) => x.icon) : [];
    if (w.status === 'fulfilled') {
        const seen = new Set<number>();
        works.value = w.value.list.filter((a) => a.status === 'done' && !seen.has(a.challenge_id) && seen.add(a.challenge_id)).map((a) => ({ icon: a.challenge?.emoji || '🛠️', name: a.challenge?.title || '作品' }));
    }
    scene.value?.setDyn({ badges, works: works.value.map((x) => x.name) });
}

// ---------------------------------------------------------------- 布局：本机一份，绑定了同步到后端
let updated = 0;
let saveTimer = 0;
/** 有改动还没存到后端 */
let dirty = false;
function apply() {
    scene.value?.setLayout(toRaw(layout));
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

async function loadLayout() {
    // 本机这个孩子的；没有就用没绑定时布置的
    const local = loadLocal(kid.childId) ?? loadLocal(0);
    if (local) setLayout(local.layout, local.updated);
    else apply();
    if (!kid.bound) return;
    try {
        const remote = await roomLayout(kid.childId);
        if (remote.layout && remote.updated > updated) setLayout(normalize(remote.layout as Layout), remote.updated);
        else if (local && local.updated > remote.updated) void pushRemote();
    } catch {
        /* 用本机的 */
    }
}

// ---------------------------------------------------------------- 装扮：只换款式
function startDecor() {
    decorating.value = true;
    h.menu.value = false;
    h.chat.value = false;
    scene.value?.setDecorating(true);
}
function endDecor() {
    decorating.value = false;
    scene.value?.setDecorating(false);
    selected.value = null;
    h.react({ key: 'jump', prop: '✨' }, '哇，书屋变漂亮了！');
}
function setStyle(slot: string, id: string) {
    layout.styles = { ...layout.styles, [slot]: id };
    changed();
}
function setTheme(kind: 'wall' | 'floor' | 'house' | 'yard' | 'light', id: string) {
    if (kind === 'light') layout.light = id as Layout['light'];
    else layout[kind] = id;
    changed();
}
function resetLayout() {
    scene.value?.select(null);
    Object.assign(layout, defaultLayout());
    changed();
}

let welcomeTimer = 0;
onMounted(async () => {
    window.addEventListener('keydown', onKey);
    try {
        scene.value = new RoomScene(host.value!, {
            onPick,
            onSelect: (p) => (selected.value = p),
            onPet: h.onPet,
            onTapOther: () => (h.menu.value = false),
            onFrame: follow,
        });
    } catch {
        no3d.value = true;
    }
    await kid.load();
    if (kid.bound) await h.tutor.load(kid.childId).catch(() => undefined);
    await loadLayout();
    setupPet();
    void loadDyn();
    const name = kid.child?.nickname || kid.child?.name || '';
    welcomeTimer = window.setTimeout(() => !h.bubble.value && h.react({ key: 'wave', prop: '👋' }, name ? `${name}，欢迎回到小书屋！点一点我，或者点房间里的东西。` : '欢迎来到小书屋！点一点我，或者点房间里的东西。', 5000), 900);
});
onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey);
    clearTimeout(saveTimer);
    clearTimeout(welcomeTimer);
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
    justify-content: space-between;
    align-items: flex-start;
    pointer-events: none;
    z-index: 20;
}
.me,
.actions {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 10px;
}
.me {
    padding: 6px 18px 6px 6px;
    border-radius: 999px;
    background: rgba(255, 250, 240, 0.92);
    box-shadow: 0 6px 18px rgba(70, 45, 20, 0.18);
}
.me .av {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #ffe7a6;
    font-size: 28px;
}
.me b {
    display: block;
    font-size: 18px;
}
.me small {
    color: var(--ink-2);
    font-weight: 700;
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
.bubble {
    position: absolute;
    left: 0;
    bottom: 10px;
    transform: translateX(-50%);
    width: max-content;
    max-width: min(320px, 80vw);
    padding: 12px 16px;
    border-radius: 16px;
    background: #fffaf0;
    font-size: 17px;
    font-weight: 700;
    line-height: 1.5;
    pointer-events: auto;
    cursor: pointer;
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 8px 20px rgba(70, 45, 20, 0.2);
}
.bubble::after {
    content: '';
    position: absolute;
    left: calc(50% + var(--tail, 0px));
    bottom: -8px;
    margin-left: -8px;
    border: 8px solid transparent;
    border-bottom: 0;
    border-top-color: #fffaf0;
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
.bubble-enter-active,
.bubble-leave-active {
    transition:
        opacity 0.25s,
        transform 0.3s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.bubble-enter-from,
.bubble-leave-to {
    opacity: 0;
    transform: translateX(-50%) translateY(10px) scale(0.9);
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
.row .ic {
    font-size: 34px;
}
.row b {
    display: block;
    font-size: 17px;
}
.row small {
    color: var(--ink-2);
}
.empty {
    color: var(--ink-2);
    font-size: 17px;
    line-height: 1.6;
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
