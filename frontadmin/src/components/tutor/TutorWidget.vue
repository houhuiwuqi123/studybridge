<template>
    <div class="assistant">
        <transition name="panel">
            <div v-show="open" class="panel" :style="panelStyle" role="dialog" :aria-label="`${tutor.config.name} 对话`">
                <TutorChat ref="chatRef" closable @close="open = false" />
            </div>
        </transition>

        <div v-show="!open" ref="dockRef" class="dock" :class="[side, { dragging, below, flying, 'has-menu': menu }]" :style="dockStyle">
            <span v-if="bubble" class="bubble" :class="[side, mode]" role="status">{{ bubble }}</span>
            <button
                type="button"
                class="launcher"
                :class="[action ? `act-${action.key}` : '', mode, { landing, flying, flat: !solid }]"
                :aria-label="`${tutor.config.name}（${MOODS[mood].label}），点击互动，双击戳一戳，按住可以拖到任意位置`"
                :aria-expanded="menu"
                @pointerdown="onDown"
                @pointermove="onMove"
                @pointerup="onUp"
                @pointercancel="onUp"
                @keydown.enter.prevent="toggleMenu"
                @keydown.space.prevent="toggleMenu"
            >
                <Pet3D
                    :avatar="tutor.config.avatar"
                    :url="tutor.config.avatar_url"
                    :width="W"
                    :height="H"
                    :mood="face"
                    :look="look"
                    :walking="walking || stepping"
                    :dir="dir"
                    :held="dragging"
                    :flying="flying"
                    :petted="petted"
                    :action="action?.key"
                    :expr="expr"
                    :outfit="pet.outfit"
                    :x="pos.x"
                    :y="pos.y"
                    @ready="(v: boolean) => (solid = v)"
                />
                <span v-if="expr === 'dizzy'" class="stars" aria-hidden="true">💫</span>
                <span v-if="action?.prop" :key="actionSeq" class="prop" :class="`prop-${action.key}`" aria-hidden="true">{{ action.prop }}</span>
                <span v-for="h in hearts" :key="h.id" class="heart" :style="{ left: `${h.x}%` }" aria-hidden="true">💗</span>
            </button>

            <transition name="menu">
                <div v-if="menu" class="menu" role="menu" :aria-label="`和${tutor.config.name}互动`">
                    <template v-if="view === 'main'">
                        <div class="menu-head">
                            <b>{{ tutor.config.name }}</b>
                            <span class="lv">Lv.{{ lv.level }} {{ petTitle(lv.level) }}</span>
                            <span class="mood" :title="`心情：${MOODS[mood].label}`">{{ MOODS[mood].emoji }}</span>
                            <button type="button" class="mute" :aria-pressed="tutor.muted" :title="tutor.muted ? '打开声音' : '静音'" :aria-label="tutor.muted ? '打开声音' : '静音'" @click="toggleMute">{{ tutor.muted ? '🔇' : '🔊' }}</button>
                        </div>
                        <div class="bars">
                            <span>饱食</span>
                            <i class="bar"><i :style="{ width: `${pet.satiety}%`, background: pet.satiety < 30 ? '#fa5252' : '#51cf66' }" /></i>
                            <span>心情</span>
                            <i class="bar"><i :style="{ width: `${pet.joy}%`, background: '#ff922b' }" /></i>
                            <span>成长</span>
                            <i class="bar"><i :style="{ width: `${(lv.cur / lv.need) * 100}%`, background: 'var(--sb-primary)' }" /></i>
                        </div>
                        <div class="acts">
                            <button type="button" role="menuitem" @click="openChat"><span>💬</span>聊天</button>
                            <button type="button" role="menuitem" @click="feed"><span>🍎</span>喂食<em>{{ pet.snacks }}</em></button>
                            <button type="button" role="menuitem" @click="play"><span>🎾</span>玩一会</button>
                            <button type="button" role="menuitem" @click="pat"><span>🫳</span>摸摸头</button>
                            <button type="button" role="menuitem" @click="follow"><span>🐾</span>跟我走</button>
                            <button type="button" role="menuitem" @click="view = 'wardrobe'"><span>🎩</span>装扮</button>
                            <button type="button" role="menuitem" @click="view = 'rps'"><span>✊</span>猜拳</button>
                            <button type="button" role="menuitem" @click="openRiddle"><span>🧩</span>猜谜语</button>
                            <button type="button" role="menuitem" @click="tell"><span>💡</span>小知识</button>
                        </div>
                        <div class="menu-tip">每完成一个任务，就能得到一个零食 · 双击我试试</div>
                    </template>

                    <template v-else-if="view === 'wardrobe'">
                        <div class="menu-head">
                            <button type="button" class="back" aria-label="返回" @click="view = 'main'">‹</button>
                            <b>装扮</b>
                            <span class="lv">Lv.{{ lv.level }}</span>
                        </div>
                        <div v-for="g in OUTFIT_SLOTS" :key="g.slot" class="slot">
                            <span class="slot-name">{{ g.label }}</span>
                            <button
                                v-for="o in outfitsOf(g.slot)"
                                :key="o.key"
                                type="button"
                                class="item"
                                :class="{ on: pet.outfit[g.slot] === o.key, locked: o.level > lv.level }"
                                :aria-pressed="pet.outfit[g.slot] === o.key"
                                :aria-label="o.level > lv.level ? `${o.name}，${o.level} 级解锁` : o.name"
                                :title="o.level > lv.level ? `${o.name}（Lv.${o.level} 解锁）` : o.name"
                                @click="wear(o)"
                            >
                                {{ o.emoji }}<i v-if="o.level > lv.level">Lv{{ o.level }}</i>
                            </button>
                        </div>
                        <div class="menu-tip">完成任务会让我长大，解锁更多装扮；再点一次就是脱下</div>
                    </template>

                    <template v-else-if="view === 'rps'">
                        <div class="menu-head">
                            <button type="button" class="back" aria-label="返回" @click="view = 'main'">‹</button>
                            <b>猜拳</b>
                            <span class="lv">你 {{ rps.win }} : {{ rps.lose }} {{ tutor.config.name }}</span>
                        </div>
                        <div class="versus">
                            <span>{{ rps.me || '❔' }}</span>
                            <i>VS</i>
                            <span>{{ rps.pet || '❔' }}</span>
                        </div>
                        <div class="result" role="status">{{ rps.text || '石头、剪刀、布！你出什么？' }}</div>
                        <div class="picks">
                            <button v-for="r in RPS" :key="r.key" type="button" :aria-label="r.name" @click="throwRps(r.key)">{{ r.emoji }}</button>
                        </div>
                    </template>

                    <template v-else>
                        <div class="menu-head">
                            <button type="button" class="back" aria-label="返回" @click="view = 'main'">‹</button>
                            <b>猜谜语</b>
                        </div>
                        <p class="riddle-q">{{ riddle.q }}</p>
                        <div class="options">
                            <button v-for="o in riddle.options" :key="o" type="button" :class="{ right: riddle.done && o === riddle.a, wrong: riddle.wrong.includes(o) }" :disabled="riddle.done || riddle.wrong.includes(o)" @click="guess(o)">{{ o }}</button>
                        </div>
                        <div class="result" role="status">{{ riddle.done ? '🎉 答对啦！' : riddle.wrong.length ? `提示：${riddle.hint}` : '猜猜这是什么？' }}</div>
                        <button v-if="riddle.done" type="button" class="next" @click="nextRiddle">再来一个</button>
                    </template>
                </div>
            </transition>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import Pet3D from './Pet3D.vue';
import TutorChat from './TutorChat.vue';
import { useTutorStore } from '@/store/tutor';
import { petSound, type PetSound } from '@/utils/petSound';
import { canSpeak, speak, stopSpeak } from '@/utils/speech';
import { useFamilyStore } from '@/store/family';
import { useUserStore } from '@/store/user';
import { todayTasks } from '@/api/study';
import {
    DRAG_LINES,
    FEED_LINES,
    FULL_LINES,
    HUNGRY_LINES,
    LAND_LINES,
    MOODS,
    NO_SNACK_LINES,
    PAT_LINES,
    PLAY_LINES,
    SLEEP_PLAY_LINES,
    TIRED_LINES,
    lineOf,
    moodOf,
    nextGap,
    pickAction,
    type Action,
} from '@/utils/assistant';
import { FOODS, OUTFITS, OUTFIT_SLOTS, TOYS, feedPet, gamePet, flushPets, levelOf, loadPet, patPet, petTitle, playPet, savePet, syncPet, tickPet, unlockedAt, wearPet, type OutfitItem, type OutfitSlot } from '@/utils/pet';
import {
    CATCH_LINES,
    DIZZY_LINES,
    FACTS,
    FLING_LINES,
    FOLLOW_END_LINES,
    FOLLOW_LINES,
    LOCKED_LINES,
    OUTFIT_LINES,
    OUTFIT_OFF_LINES,
    POKE_BELLY_LINES,
    POKE_FOOT_LINES,
    POKE_HEAD_LINES,
    POKE_MUCH_LINES,
    RIDDLE_RIGHT_LINES,
    RIDDLE_WRONG_LINES,
    RPS,
    RPS_DRAW_LINES,
    RPS_LOSE_LINES,
    RPS_WIN_LINES,
    makeRiddle,
    pageLine,
    rpsResult,
    type RpsKey,
} from '@/utils/petFun';

/**
 * 学习助手：页面上的全身卡通伙伴
 *   - 按住可以拖到页面任意位置（位置记在本机），会在放下的地方附近自己走动
 *   - 眼睛跟着鼠标看；鼠标在它身上来回摸会脸红冒爱心；被拎起来会手舞足蹈
 *   - 点一下打开互动菜单：聊天、喂零食、玩一会、摸摸头、跟我走、装扮、猜拳、猜谜语、小知识，并显示饱食 / 心情 / 成长
 *   - 双击戳一戳（头、肚子、脚反应不一样）；拖着甩出去会飞、撞到边会弹、落地转晕；走到不同页面会搭话
 *   - 心情随今天的任务进度、时间段、多久没操作变化；会自己做调皮可爱或严师督促的动作
 */
const tutor = useTutorStore();
const family = useFamilyStore();
const user = useUserStore();
const route = useRoute();
/** 整个形象的宽高，用来算位置 */
const W = 120;
const H = 144;
/** 3D 形象是否已经显示（没显示时用平面形象，整体动作靠 CSS） */
const solid = ref(false);
const POS_KEY = 'STUDYBRIDGES_ASSISTANT_POS';
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// ---------------------------------------------------------------- 声音：小音效 + 互动时把话说出来（设置里可关，菜单里可随时静音）
const sfx = (name: PetSound) => {
    if (tutor.muted || !tutor.config.sfx_enabled) return;
    petSound(name, tutor.config.sfx_volume, tutor.config.avatar);
};
/** 把一句话说出来：去掉表情符号，免得被念出来 */
const voice = (text: string) => {
    const c = tutor.config;
    if (tutor.muted || !canSpeak || !c.tts_enabled || !c.speak_bubbles) return;
    const plain = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}～~]/gu, '').trim();
    if (plain) speak(plain, { voice: c.tts_voice, rate: c.tts_rate, pitch: c.tts_pitch });
};
const toggleMute = () => {
    tutor.muted = !tutor.muted;
    if (tutor.muted) stopSpeak();
    else petSound('pop', tutor.config.sfx_volume, tutor.config.avatar);
};
const rand = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

// ---------------------------------------------------------------- 位置、拖动、走动
const dockRef = ref<HTMLElement | null>(null);
const vw = () => window.innerWidth;
const vh = () => window.innerHeight;
const clamp = (x: number, y: number) => ({ x: Math.min(Math.max(0, x), vw() - W), y: Math.min(Math.max(0, y), vh() - H) });
const readPos = () => {
    try {
        const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
        if (p && typeof p.x === 'number') return clamp(p.x * vw(), p.y * vh());
    } catch {
        /* 忽略 */
    }
    return clamp(vw() - W - 20, vh() - H - 16);
};
/** home 是孩子放下的位置（会保存），pos 是当前位置（走动时在 home 附近变化） */
const home = reactive(readPos());
const pos = reactive({ ...home });
const side = computed(() => (pos.x + W / 2 > vw() / 2 ? 'right' : 'left'));
/** 靠近页面顶部时，气泡和菜单显示在下方 */
const below = computed(() => pos.y < 190);
const savePos = () => {
    try {
        // 按比例保存，换窗口大小也在差不多的位置
        localStorage.setItem(POS_KEY, JSON.stringify({ x: home.x / vw(), y: home.y / vh() }));
    } catch {
        /* 隐私模式下忽略 */
    }
};

const walking = ref(false);
const walkMs = ref(0);
const dir = ref<'left' | 'right'>('left');
let walkTimer = 0;
const dockStyle = computed(() => ({ left: `${pos.x}px`, top: `${pos.y}px`, transition: walking.value ? `left ${walkMs.value}ms linear` : 'none' }));
const stopWalk = () => {
    if (!walking.value) return;
    // 走到一半被打断：停在当前看到的位置
    const rect = dockRef.value?.getBoundingClientRect();
    if (rect) pos.x = rect.left;
    walking.value = false;
    window.clearTimeout(walkTimer);
};
/** 在 home 附近左右走几步 */
const wander = () => {
    if (reduced || !tutor.config.antics || open.value || menu.value || dragging.value || following.value || flying.value || mode.value !== 'playful') return false;
    const target = clamp(home.x + (Math.random() * 2 - 1) * 140, pos.y).x;
    const dist = Math.abs(target - pos.x);
    if (dist < 30) return false;
    dir.value = target > pos.x ? 'right' : 'left';
    walkMs.value = Math.round((dist / 45) * 1000);
    walking.value = true;
    pos.x = target;
    walkTimer = window.setTimeout(() => (walking.value = false), walkMs.value);
    return true;
};

const dragging = ref(false);
const landing = ref(false);
let start: { px: number; py: number; x: number; y: number } | null = null;
/** 拖动时最近几个位置，用来算松手时的速度（甩出去） */
let trail: { t: number; x: number; y: number }[] = [];
const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    stopWalk();
    stopFollow();
    // 飞在半空被接住
    if (flying.value) endFling(0, true);
    trail = [];
    start = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
};
/** 鼠标在身上来回划：摸摸头 */
const stroke = { x: 0, dir: 0, turns: [] as number[] };
const onMove = (e: PointerEvent) => {
    if (!start) {
        if (e.pointerType !== 'mouse') return;
        const dx = e.clientX - stroke.x;
        if (Math.abs(dx) < 4) return;
        stroke.x = e.clientX;
        if (Math.sign(dx) === stroke.dir) return;
        stroke.dir = Math.sign(dx);
        const t = Date.now();
        stroke.turns = stroke.turns.filter((x) => t - x < 1200);
        stroke.turns.push(t);
        if (stroke.turns.length >= 4) {
            stroke.turns = [];
            pat();
        }
        return;
    }
    const dx = e.clientX - start.px;
    const dy = e.clientY - start.py;
    if (!dragging.value && Math.hypot(dx, dy) < 6) return;
    if (!dragging.value) {
        dragging.value = true;
        menu.value = false;
        action.value = null;
        sfx('squeak');
        say(rand(DRAG_LINES), 1500);
    }
    Object.assign(pos, clamp(start.x + dx, start.y + dy));
    trail.push({ t: performance.now(), x: e.clientX, y: e.clientY });
    if (trail.length > 6) trail.shift();
};
let lastTap = 0;
let tapTimer = 0;
const onUp = (e: PointerEvent) => {
    if (!start) return;
    const wasDrag = dragging.value;
    start = null;
    dragging.value = false;
    if (!wasDrag) {
        // 单击开关菜单；很快再点一下是“戳一戳”
        const t = Date.now();
        window.clearTimeout(tapTimer);
        if (t - lastTap < 320) {
            lastTap = 0;
            poke(e);
        } else {
            lastTap = t;
            tapTimer = window.setTimeout(toggleMenu, menu.value ? 0 : 240);
        }
        return;
    }
    // 松手时还在快速移动：甩出去
    const now = performance.now();
    const recent = trail.filter((p) => now - p.t < 120);
    if (!reduced && recent.length >= 2) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const dt = Math.max(16, b.t - a.t);
        const vx = (b.x - a.x) / dt;
        const vy = (b.y - a.y) / dt;
        if (Math.hypot(vx, vy) > 0.9) return fling(vx, vy);
    }
    // 放在哪里就待在哪里
    Object.assign(home, pos);
    savePos();
    landing.value = true;
    window.setTimeout(() => (landing.value = false), 450);
    sfx('boing');
    say(rand(LAND_LINES), 1500);
};

// ---------------------------------------------------------------- 甩出去：带着速度飞，撞到边弹回来，慢慢停下
const flying = ref(false);
let flyFrame = 0;
const fling = (vx: number, vy: number) => {
    // 速度封顶，免得一下子满屏乱窜
    const k = Math.min(1, 3 / Math.hypot(vx, vy));
    vx *= k;
    vy *= k;
    flying.value = true;
    sfx('whee');
    say(rand(FLING_LINES), 1200);
    let last = performance.now();
    let bounces = 0;
    const tick = (t: number) => {
        const dt = Math.min(32, t - last);
        last = t;
        let x = pos.x + vx * dt;
        let y = pos.y + vy * dt;
        const maxX = vw() - W;
        const maxY = vh() - H;
        if (x < 0 || x > maxX) {
            vx = -vx * 0.65;
            x = Math.min(Math.max(0, x), maxX);
            bounces++;
        }
        if (y < 0 || y > maxY) {
            vy = -vy * 0.65;
            y = Math.min(Math.max(0, y), maxY);
            bounces++;
        }
        const f = Math.pow(0.996, dt);
        vx *= f;
        vy *= f;
        pos.x = x;
        pos.y = y;
        if (Math.hypot(vx, vy) < 0.06) return endFling(bounces);
        flyFrame = requestAnimationFrame(tick);
    };
    flyFrame = requestAnimationFrame(tick);
};
const endFling = (bounces: number, caught = false) => {
    cancelAnimationFrame(flyFrame);
    flying.value = false;
    Object.assign(home, pos);
    savePos();
    if (caught) return say(rand(CATCH_LINES), 1500);
    sfx(bounces ? 'dizzy' : 'boing');
    landing.value = true;
    window.setTimeout(() => (landing.value = false), 450);
    if (bounces) {
        showExpr('dizzy', 3200);
        say(rand(DIZZY_LINES), 3200);
    } else say(rand(LAND_LINES), 1500);
};

// ---------------------------------------------------------------- 戳一戳：头、肚子、脚的反应不一样，戳多了会晕
let pokes: number[] = [];
const poke = (e: PointerEvent) => {
    menu.value = false;
    const top = dockRef.value?.getBoundingClientRect().top ?? 0;
    const y = e.clientY - top;
    const t = Date.now();
    pokes = [...pokes.filter((x) => t - x < 8000), t];
    if (pokes.length >= 4) {
        pokes = [];
        sfx('dizzy');
        showExpr('dizzy', 2600);
        return react({ key: 'spin' }, rand(POKE_MUCH_LINES));
    }
    sfx(y < H * 0.86 ? 'giggle' : 'boing');
    if (y < H * 0.56) {
        showExpr('laugh');
        react({ key: 'wiggle' }, rand(POKE_HEAD_LINES));
    } else if (y < H * 0.86) {
        showExpr('laugh', 2200);
        react({ key: 'wiggle' }, rand(POKE_BELLY_LINES));
    } else react({ key: 'jump' }, rand(POKE_FOOT_LINES));
};

// ---------------------------------------------------------------- 跟我走：跟着鼠标（或手指点的地方）走一会儿
const following = ref(false);
const stepping = ref(false);
const pointer = { x: vw() / 2, y: vh() / 2 };
let followFrame = 0;
const FOLLOW_MS = 20000;
const follow = () => {
    if (mood.value === 'sleepy') return say(rand(SLEEP_PLAY_LINES), 3000);
    stopWalk();
    menu.value = false;
    following.value = true;
    say(rand(FOLLOW_LINES), 2500);
    const until = Date.now() + FOLLOW_MS;
    let last = performance.now();
    const tick = (t: number) => {
        const dt = Math.min(32, t - last);
        last = t;
        // 站在指针的右边一点，不挡住正在点的地方
        const target = clamp(pointer.x + 26, pointer.y - H / 2);
        const dx = target.x - pos.x;
        const dy = target.y - pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 10) {
            const step = Math.min(d, 0.17 * dt);
            pos.x += (dx / d) * step;
            pos.y += (dy / d) * step;
            stepping.value = true;
            if (Math.abs(dx) > 3) dir.value = dx > 0 ? 'right' : 'left';
        } else stepping.value = false;
        if (Date.now() > until) return stopFollow(true);
        followFrame = requestAnimationFrame(tick);
    };
    followFrame = requestAnimationFrame(tick);
};
const stopFollow = (speak = false) => {
    if (!following.value) return;
    cancelAnimationFrame(followFrame);
    following.value = false;
    stepping.value = false;
    Object.assign(home, pos);
    savePos();
    if (speak) say(rand(FOLLOW_END_LINES), 2500);
};

const onResize = () => {
    stopWalk();
    Object.assign(home, clamp(home.x, home.y));
    Object.assign(pos, home);
};

// ---------------------------------------------------------------- 眼睛跟着鼠标
const look = reactive({ x: 0, y: 0 });
let lookFrame = 0;
const onPointer = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (e.pointerType !== 'mouse' || lookFrame) return;
    lookFrame = requestAnimationFrame(() => {
        lookFrame = 0;
        const rect = dockRef.value?.getBoundingClientRect();
        if (!rect) return;
        const dx = e.clientX - (rect.left + W / 2);
        const dy = e.clientY - (rect.top + H * 0.36);
        const d = Math.hypot(dx, dy) || 1;
        // 离得越远看得越偏，最多到 1
        const k = Math.min(1, d / 160) / d;
        look.x = dx * k;
        look.y = dy * k;
    });
};

// ---------------------------------------------------------------- 对话面板（靠近助手打开）
const open = ref(false);
const chatRef = ref<InstanceType<typeof TutorChat> | null>(null);
let greeted = false;
const openChat = () => {
    stopWalk();
    menu.value = false;
    open.value = true;
    bubble.value = '';
    if (!greeted) {
        greeted = true;
        chatRef.value?.greetAloud();
    }
};
const panelStyle = computed(() => {
    if (vw() <= 640) return {};
    const top = pos.y < vh() / 2;
    return {
        [side.value]: `${Math.max(12, side.value === 'right' ? vw() - pos.x - W : pos.x)}px`,
        ...(top ? { top: `${Math.max(12, Math.min(pos.y, vh() - 620))}px` } : { bottom: `${Math.max(12, vh() - pos.y - H)}px` }),
        transformOrigin: `${top ? 'top' : 'bottom'} ${side.value}`,
    };
});

// ---------------------------------------------------------------- 心情
const progress = reactive({ done: 0, total: 0 });
const now = ref(new Date());
let lastActive = Date.now();
let celebratedAt = 0;
const markActive = (e: Event) => {
    lastActive = Date.now();
    // 触屏上“跟我走”：点哪儿走到哪儿
    if (e.type === 'pointerdown' && !dockRef.value?.contains(e.target as Node)) {
        pointer.x = (e as PointerEvent).clientX;
        pointer.y = (e as PointerEvent).clientY;
    }
    // 点别处时收起互动菜单
    if (menu.value && e.type === 'pointerdown' && !dockRef.value?.contains(e.target as Node)) menu.value = false;
};
const loadProgress = async () => {
    if (!family.currentId) return;
    try {
        const r = await todayTasks(family.currentId);
        const all = [...r.main, ...r.side];
        progress.total = all.length;
        progress.done = all.filter((t) => t.status === 2).length;
    } catch {
        /* 没有任务权限的账号忽略 */
    }
};
const mood = computed(() =>
    moodOf({
        done: progress.done,
        total: progress.total,
        hour: now.value.getHours() + now.value.getMinutes() / 60,
        idleSec: (now.value.getTime() - lastActive) / 1000,
        sinceCelebrate: celebratedAt ? (now.value.getTime() - celebratedAt) / 1000 : Infinity,
        strictness: tutor.config.strictness ?? 1,
        canScold: user.isChild(),
    }),
);
const mode = computed(() => MOODS[mood.value].mode);
const petted = ref(false);
/** 临时表情：笑眯眯、爱心眼、转晕了（过一会儿自己恢复） */
const exprTemp = ref<'' | 'laugh' | 'love' | 'dizzy'>('');
let exprTimer = 0;
const showExpr = (e: 'laugh' | 'love' | 'dizzy', ms = 1800) => {
    exprTemp.value = e;
    window.clearTimeout(exprTimer);
    exprTimer = window.setTimeout(() => (exprTemp.value = ''), ms);
};
const expr = computed(() => (dragging.value ? '' : exprTemp.value || (petted.value ? 'love' : '')));
/** 脸上的表情：被拎起来时吃惊，被摸、吃东西时开心，其余跟随心情 */
const face = computed(() => (dragging.value ? 'worried' : petted.value || action.value?.key === 'eat' ? 'happy' : mood.value));
const onCelebrate = () => {
    celebratedAt = Date.now();
    now.value = new Date();
    // 完成任务的零食只由孩子端的小书屋发（按今天的完成数，换设备也不重复），这里只庆祝
    sfx('win');
    loadProgress().then(() => act(true));
};

// ---------------------------------------------------------------- 养成：饱食 / 心情 / 成长
const petId = () => family.currentId || 0;
const pet = reactive(loadPet(petId()));
const lv = computed(() => levelOf(pet.exp));
/** 本地的先显示出来，再和服务器对一下（换了设备也能接上）；对的过程中切了孩子就不用这次的结果 */
const syncNow = async () => {
    const id = petId();
    const next = await syncPet(id);
    if (next && id === petId()) Object.assign(pet, next);
};
const onOnline = () => void syncNow();
const onPageHide = () => flushPets();
onMounted(() => {
    void syncNow();
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
});
onBeforeUnmount(() => {
    flushPets();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pagehide', onPageHide);
});
/** 改变状态并保存；升级时庆祝一下 */
const gain = (change: () => void) => {
    const before = lv.value.level;
    change();
    savePet(petId(), pet);
    if (lv.value.level > before) {
        const level = lv.value.level;
        const items = unlockedAt(level).map((o) => o.emoji).join('');
        window.setTimeout(() => react({ key: 'jump', prop: '🎉' }, `我升到 Lv.${level} 啦，现在是「${petTitle(level)}」！${items ? `解锁了新装扮 ${items}` : ''}`, 5000), 1900);
    }
};
const menu = ref(false);
const view = ref<'main' | 'wardrobe' | 'rps' | 'riddle'>('main');
const toggleMenu = () => {
    stopWalk();
    stopFollow();
    menu.value = !menu.value;
    if (menu.value) {
        sfx('pop');
        view.value = 'main';
        bubble.value = '';
        Object.assign(pet, tickPet(pet));
    }
};
const hearts = ref<{ id: number; x: number }[]>([]);
let heartId = 0;
let pettedTimer = 0;
let lastPat = 0;
const pat = () => {
    if (dragging.value || open.value) return;
    petted.value = true;
    window.clearTimeout(pettedTimer);
    pettedTimer = window.setTimeout(() => (petted.value = false), 1600);
    if (!reduced) {
        const id = ++heartId;
        hearts.value = [...hearts.value.slice(-4), { id, x: 20 + Math.random() * 60 }];
        window.setTimeout(() => (hearts.value = hearts.value.filter((h) => h.id !== id)), 1200);
    }
    if (Date.now() - lastPat > 10000) {
        lastPat = Date.now();
        sfx('purr');
        gain(() => patPet(pet));
        say(rand(PAT_LINES), 2500);
    }
};
const feed = () => {
    if (pet.snacks <= 0) {
        sfx('no');
        return say(rand(NO_SNACK_LINES), 4000);
    }
    if (pet.satiety >= 95) return say(rand(FULL_LINES), 3000);
    sfx('munch');
    gain(() => feedPet(pet));
    react({ key: 'eat', prop: rand(FOODS) }, rand(FEED_LINES));
};
let lastPlay = 0;
const play = () => {
    if (mood.value === 'sleepy') return say(rand(SLEEP_PLAY_LINES), 3000);
    if (Date.now() - lastPlay < 20000) return say(rand(TIRED_LINES), 2500);
    lastPlay = Date.now();
    sfx('boing');
    gain(() => playPet(pet));
    react({ key: 'play', prop: rand(TOYS) }, rand(PLAY_LINES));
};

// ---------------------------------------------------------------- 装扮
const outfitsOf = (slot: OutfitSlot) => OUTFITS.filter((o) => o.slot === slot);
const wear = (o: OutfitItem) => {
    if (o.level > lv.value.level) return say(rand(LOCKED_LINES).replace('{n}', String(o.level)), 3500);
    const on = pet.outfit[o.slot] !== o.key;
    sfx('pop');
    gain(() => wearPet(pet, o));
    react({ key: on ? 'spin' : 'wiggle' }, rand(on ? OUTFIT_LINES : OUTFIT_OFF_LINES), 2200);
};

// ---------------------------------------------------------------- 小游戏：猜拳、猜谜语；小知识
const rps = reactive({ me: '', pet: '', text: '', win: 0, lose: 0 });
const throwRps = (key: RpsKey) => {
    const mine = RPS.find((r) => r.key === key)!;
    const its = rand(RPS);
    rps.me = mine.emoji;
    rps.pet = its.emoji;
    const r = rpsResult(key, its.key);
    if (r === 1) {
        rps.win++;
        sfx('win');
        rps.text = '你赢了！';
        showExpr('laugh');
        react({ key: 'wave', prop: '👏' }, rand(RPS_WIN_LINES));
    } else if (r === -1) {
        rps.lose++;
        sfx('giggle');
        rps.text = `${tutor.config.name}赢了！`;
        react({ key: 'jump', prop: '🎉' }, rand(RPS_LOSE_LINES));
    } else {
        rps.text = '平手！';
        react({ key: 'wiggle' }, rand(RPS_DRAW_LINES));
    }
    gain(() => gamePet(pet));
};
const riddle = reactive({ q: '', a: '', hint: '', options: [] as string[], wrong: [] as string[], done: false });
const nextRiddle = () => Object.assign(riddle, makeRiddle(riddle.q), { wrong: [], done: false });
const openRiddle = () => {
    if (!riddle.q || riddle.done) nextRiddle();
    view.value = 'riddle';
};
const guess = (o: string) => {
    if (o === riddle.a) {
        riddle.done = true;
        sfx('win');
        showExpr('love', 2200);
        react({ key: 'jump', prop: '🎉' }, rand(RIDDLE_RIGHT_LINES));
        gain(() => gamePet(pet));
    } else {
        riddle.wrong.push(o);
        sfx('no');
        react({ key: 'wiggle' }, rand(RIDDLE_WRONG_LINES));
    }
};
const tell = () => {
    menu.value = false;
    react({ key: 'heart', prop: '💡' }, `你知道吗？${rand(FACTS)}`, 12000);
};

// ---------------------------------------------------------------- 动作与气泡
const action = ref<Action | null>(null);
const actionSeq = ref(0);
const bubble = ref('');
let bubbleTimer = 0;
let actTimer = 0;
let loopTimer = 0;
const say = (text: string, ms = 5000) => {
    bubble.value = text;
    window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(() => (bubble.value = ''), ms);
};
/** 立刻做一个动作并说一句话（互动的反应） */
const react = (a: Action, text: string, ms = 2800) => {
    if (!reduced) {
        action.value = a;
        actionSeq.value++;
        window.clearTimeout(actTimer);
        actTimer = window.setTimeout(() => (action.value = null), 1800);
    }
    say(text, ms);
    voice(text);
};
let count = 0;
/** 自己做一个动作；每两个动作说一句话（督促时每次都说） */
const act = (force = false) => {
    if (open.value || menu.value || dragging.value || walking.value || following.value || flying.value || document.visibilityState !== 'visible') return;
    if (!tutor.config.antics && !force) return;
    const m = mood.value;
    if (!reduced) {
        action.value = pickAction(m);
        actionSeq.value++;
        window.clearTimeout(actTimer);
        actTimer = window.setTimeout(() => (action.value = null), 1800);
    }
    count++;
    if (force || mode.value === 'strict' || count % 2 === 0) {
        // 饿了的时候，有时提醒一下（不在督促和犯困时说）
        if (!force && mode.value === 'playful' && pet.satiety < 30 && Math.random() < 0.6) return say(rand(HUNGRY_LINES));
        const name = family.current?.nickname || family.current?.name || '小朋友';
        say(lineOf(m, { name, left: progress.total - progress.done, done: progress.done }));
    }
};
const loop = () => {
    window.clearTimeout(loopTimer);
    loopTimer = window.setTimeout(() => {
        now.value = new Date();
        // 轻松的时候，有时不做动作而是走几步
        if (!(Math.random() < 0.4 && wander())) act();
        loop();
    }, nextGap(tutor.config.strictness ?? 1, mode.value));
};
// 心情变化时立刻表现一下（比如刚到晚上、很久没动变成着急）
watch(mood, (m, old) => old && m !== old && act(m === 'worried' || m === 'proud'));
// 走到不同的页面，搭一句话（不太频繁）
let lastPageLine = 0;
let pageTimer = 0;
watch(
    () => route.path,
    (path) => {
        const line = pageLine(path);
        if (!line || !tutor.config.antics || Date.now() - lastPageLine < 40000) return;
        lastPageLine = Date.now();
        window.clearTimeout(pageTimer);
        pageTimer = window.setTimeout(() => !open.value && !menu.value && !dragging.value && !flying.value && react({ key: 'wave', prop: '👋' }, line, 4500), 900);
    },
);

let clockTimer = 0;
let progressTimer = 0;
const ACTIVE_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (menu.value = false);
onMounted(() => {
    window.addEventListener('resize', onResize);
    window.addEventListener('sb-celebrate', onCelebrate);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('keydown', onKey);
    ACTIVE_EVENTS.forEach((e) => window.addEventListener(e, markActive, { passive: true }));
    family.load().then(loadProgress).catch(() => undefined);
    window.setTimeout(() => act(), 1500);
    loop();
    clockTimer = window.setInterval(() => {
        now.value = new Date();
        Object.assign(pet, tickPet(pet));
    }, 20000);
    progressTimer = window.setInterval(loadProgress, 90000);
});
watch(
    () => family.currentId,
    () => {
        // 每个孩子有自己的助手状态
        Object.assign(pet, loadPet(petId()));
        void syncNow();
        loadProgress();
    },
);
onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('sb-celebrate', onCelebrate);
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('keydown', onKey);
    ACTIVE_EVENTS.forEach((e) => window.removeEventListener(e, markActive));
    [bubbleTimer, actTimer, loopTimer, walkTimer, pettedTimer, exprTimer, tapTimer, pageTimer].forEach((t) => window.clearTimeout(t));
    cancelAnimationFrame(flyFrame);
    cancelAnimationFrame(followFrame);
    window.clearInterval(clockTimer);
    window.clearInterval(progressTimer);
    cancelAnimationFrame(lookFrame);
});
</script>

<style scoped>
.dock {
    position: fixed;
    z-index: 1500;
    width: 120px;
    height: 144px;
    touch-action: none;
}
.launcher {
    position: relative;
    display: block;
    width: 120px;
    height: 144px;
    border: none;
    background: none;
    padding: 0;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.12));
    transform-origin: 50% 100%;
}
.launcher:focus-visible {
    outline: 3px solid var(--sb-primary-border);
    border-radius: 16px;
}
.launcher.strict {
    filter: drop-shadow(0 0 7px rgba(224, 49, 49, 0.55));
}
.dragging .launcher {
    cursor: grabbing;
    transform-origin: 50% 0;
    filter: drop-shadow(0 16px 14px rgba(0, 0, 0, 0.22));
}
.dragging .launcher.flat {
    animation: swing 0.7s ease-in-out infinite alternate;
}
.launcher.flat.landing {
    animation: land 0.45s ease-out;
}
.launcher.flat.flying {
    transform-origin: 50% 50%;
    animation: spin 0.55s linear infinite;
}
.stars {
    position: absolute;
    top: -14px;
    left: 50%;
    margin-left: -12px;
    font-size: 22px;
    pointer-events: none;
    animation: orbit 1s linear infinite;
}
@keyframes orbit {
    from {
        transform: rotate(0) translateX(16px) rotate(0);
    }
    to {
        transform: rotate(360deg) translateX(16px) rotate(-360deg);
    }
}
.bubble {
    position: absolute;
    bottom: 100%;
    margin-bottom: 4px;
    width: max-content;
    max-width: min(220px, calc(100vw - 32px));
    background: var(--sb-surface);
    color: var(--sb-text);
    border: 2px solid var(--sb-primary-border);
    border-radius: 16px;
    padding: 6px 12px;
    font-size: 14px;
    line-height: 1.5;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    animation: bubble-in 0.3s ease-out;
    pointer-events: none;
    z-index: 2;
}
.bubble.right {
    right: 30px;
    border-bottom-right-radius: 4px;
}
.bubble.left {
    left: 30px;
    border-bottom-left-radius: 4px;
}
.below .bubble {
    bottom: auto;
    top: 100%;
    margin: 4px 0 0;
    border-radius: 16px;
}
.below .bubble.right {
    border-top-right-radius: 4px;
}
.below .bubble.left {
    border-top-left-radius: 4px;
}
/* 互动菜单打开时，气泡换到另一边，不被菜单挡住 */
.has-menu:not(.below) .bubble {
    bottom: auto;
    top: 100%;
    margin: 4px 0 0;
}
.has-menu.below .bubble {
    top: auto;
    bottom: 100%;
    margin: 0 0 4px;
}
.bubble.strict {
    border-color: #ffa8a8;
    background: #fff5f5;
    color: #343a40;
}

/* 互动菜单 */
.menu {
    position: absolute;
    bottom: 100%;
    margin-bottom: 8px;
    width: 236px;
    background: var(--sb-surface);
    border: 2px solid var(--sb-primary-border);
    border-radius: 18px;
    padding: 10px 12px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
    display: grid;
    gap: 8px;
    color: var(--sb-text);
    touch-action: auto;
    z-index: 3;
}
.right .menu {
    right: 0;
    transform-origin: bottom right;
}
.left .menu {
    left: 0;
    transform-origin: bottom left;
}
.below .menu {
    bottom: auto;
    top: 100%;
    margin: 8px 0 0;
}
.below.right .menu {
    transform-origin: top right;
}
.below.left .menu {
    transform-origin: top left;
}
.menu-head {
    display: flex;
    align-items: center;
    gap: 6px;
}
.mute {
    margin-left: auto;
    border: none;
    background: var(--sb-fill);
    border-radius: 50%;
    width: 28px;
    height: 28px;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
}
.menu-head b {
    font-size: 15px;
}
.lv {
    font-size: 12px;
    color: var(--sb-primary-strong);
    background: var(--sb-primary-soft);
    border-radius: 8px;
    padding: 1px 6px;
    white-space: nowrap;
}
.mood {
    margin-left: auto;
    font-size: 18px;
}
.bars {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 5px 8px;
    align-items: center;
    font-size: 12px;
    color: var(--sb-text-3);
}
.bar {
    height: 8px;
    border-radius: 4px;
    background: var(--sb-fill);
    overflow: hidden;
}
.bar i {
    display: block;
    height: 100%;
    border-radius: 4px;
    transition: width 0.4s ease;
}
.acts {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
}
.acts button {
    position: relative;
    border: none;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    border-radius: 12px;
    padding: 6px 2px 5px;
    font-size: 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    transition:
        background 0.15s,
        transform 0.15s;
}
.acts button:hover {
    background: var(--sb-primary-soft);
}
.acts button:active {
    transform: scale(0.95);
}
.acts button:focus-visible {
    outline: 2px solid var(--sb-primary);
}
.acts span {
    font-size: 17px;
}
.acts em {
    position: absolute;
    top: 3px;
    right: 5px;
    font-style: normal;
    font-size: 11px;
    min-width: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--sb-primary);
    color: #fff;
}
.menu-tip {
    font-size: 11px;
    color: var(--sb-text-3);
    text-align: center;
}
.back {
    border: none;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    width: 24px;
    height: 24px;
    border-radius: 8px;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
}
.back:hover {
    background: var(--sb-primary-soft);
}
.menu-head .lv:last-child {
    margin-left: auto;
}
/* 装扮 */
.slot {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
}
.slot-name {
    width: 28px;
    font-size: 12px;
    color: var(--sb-text-3);
}
.item {
    position: relative;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    border: 2px solid transparent;
    background: var(--sb-fill-2);
    font-size: 17px;
    line-height: 1;
    padding: 0;
    cursor: pointer;
}
.item:hover {
    background: var(--sb-primary-soft);
}
.item.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.item.locked {
    filter: grayscale(1);
    opacity: 0.55;
}
.item i {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -2px;
    font-style: normal;
    font-size: 8px;
    font-weight: 700;
    color: var(--sb-text);
    text-align: center;
}
/* 猜拳、猜谜语 */
.versus {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    font-size: 34px;
    line-height: 1.2;
}
.versus i {
    font-style: normal;
    font-size: 12px;
    font-weight: 700;
    color: var(--sb-text-3);
}
.result {
    text-align: center;
    font-size: 13px;
    min-height: 20px;
}
.picks {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
}
.picks button,
.options button,
.next {
    border: none;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    border-radius: 12px;
    padding: 6px 4px;
    cursor: pointer;
    font-size: 24px;
    transition:
        background 0.15s,
        transform 0.15s;
}
.picks button:hover,
.options button:hover:not(:disabled),
.next:hover {
    background: var(--sb-primary-soft);
}
.picks button:active {
    transform: scale(0.9);
}
.riddle-q {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
}
.options {
    display: grid;
    gap: 5px;
}
.options button,
.next {
    font-size: 14px;
    padding: 6px 8px;
}
.options button.right {
    background: #d3f9d8;
    color: #2b8a3e;
    font-weight: 700;
}
.options button.wrong {
    opacity: 0.45;
    text-decoration: line-through;
    cursor: default;
}
.next {
    background: var(--sb-primary);
    color: #fff;
}
.next:hover {
    background: var(--sb-primary-strong);
}
.menu-enter-active,
.menu-leave-active {
    transition:
        transform 0.18s ease,
        opacity 0.18s ease;
}
.menu-enter-from,
.menu-leave-to {
    transform: scale(0.7);
    opacity: 0;
}

.heart {
    position: absolute;
    top: 0;
    font-size: 18px;
    pointer-events: none;
    animation: float-up 1.2s ease-out forwards;
}
.prop {
    position: absolute;
    font-size: 26px;
    pointer-events: none;
}
/* 道具的位置与动画 */
.prop-wave,
.prop-heart,
.prop-yawn,
.prop-doze {
    top: -14px;
    right: -8px;
    animation: float-up 1.8s ease-out;
}
.prop-glasses {
    top: 18px;
    left: 50%;
    transform: translateX(-50%);
    animation: glasses 1.8s ease-in-out;
}
.prop-knock {
    top: 34px;
    right: -18px;
    transform-origin: bottom left;
    animation: knock 0.45s ease-in-out 4;
}
.prop-watch {
    top: 52px;
    right: -14px;
    animation: tick 0.3s ease-in-out 6;
}
.prop-point {
    top: 52px;
    left: -22px;
    animation: point 0.6s ease-in-out 3;
}
.prop-jump,
.prop-spin,
.prop-face {
    top: -18px;
    left: 50%;
    transform: translateX(-50%);
    animation: float-up 1.8s ease-out;
}
.prop-eat {
    top: 40px;
    left: 50%;
    margin-left: -13px;
    font-size: 24px;
    animation: eat 1.8s ease-in forwards;
}
.prop-play {
    top: -6px;
    left: -20px;
    font-size: 24px;
    animation: ball 1.8s linear forwards;
}
/* 整体动作 */
.flat.act-wave {
    animation: wiggle 0.45s ease-in-out 3;
}
.flat.act-jump {
    animation: jump 0.6s ease-out 2;
}
.flat.act-play {
    animation: jump 0.6s ease-out 3;
}
.flat.act-spin {
    animation: spin 0.9s ease-in-out;
    transform-origin: 50% 50%;
}
.flat.act-wiggle,
.flat.act-face {
    animation: wiggle 0.3s ease-in-out 5;
}
.flat.act-peek {
    animation: peek 1.6s ease-in-out;
}
.flat.act-heart {
    animation: pulse 0.6s ease-in-out 2;
}
.flat.act-glasses {
    animation: nod 0.6s ease-in-out 2;
}
.flat.act-knock {
    animation: stern 0.45s ease-in-out 4;
}
.flat.act-watch,
.flat.act-point {
    animation: lean 0.6s ease-in-out 2;
}
.flat.act-yawn {
    animation: yawn 1.6s ease-in-out;
}
.flat.act-doze {
    animation: doze 1.8s ease-in-out;
}
@keyframes swing {
    from {
        transform: rotate(-9deg) scale(1.08);
    }
    to {
        transform: rotate(9deg) scale(1.08);
    }
}
@keyframes land {
    0% {
        transform: translateY(-14px);
    }
    45% {
        transform: scale(1.14, 0.84);
    }
    75% {
        transform: scale(0.96, 1.05);
    }
}
@keyframes jump {
    40% {
        transform: translateY(-26px) scale(0.96, 1.05);
    }
    70% {
        transform: translateY(0) scale(1.08, 0.9);
    }
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
@keyframes wiggle {
    25% {
        transform: rotate(-7deg);
    }
    75% {
        transform: rotate(7deg);
    }
}
@keyframes peek {
    30%,
    70% {
        transform: translateY(14px) scale(0.92);
    }
}
@keyframes pulse {
    50% {
        transform: scale(1.1);
    }
}
@keyframes nod {
    50% {
        transform: translateY(3px) rotate(3deg);
    }
}
@keyframes stern {
    50% {
        transform: scale(1.05) translateY(-3px);
    }
}
@keyframes lean {
    50% {
        transform: rotate(-6deg) translateX(-4px);
    }
}
@keyframes yawn {
    40%,
    60% {
        transform: scale(1.06, 0.94);
    }
}
@keyframes doze {
    30%,
    70% {
        transform: rotate(10deg) translateY(3px);
    }
}
@keyframes float-up {
    from {
        opacity: 0;
        translate: 0 8px;
    }
    20% {
        opacity: 1;
    }
    to {
        opacity: 0;
        translate: 0 -22px;
    }
}
@keyframes glasses {
    0% {
        opacity: 0;
        translate: 0 -10px;
    }
    30%,
    80% {
        opacity: 1;
        translate: 0 0;
    }
    50% {
        translate: 0 -4px;
    }
    100% {
        opacity: 0;
    }
}
@keyframes knock {
    50% {
        rotate: -35deg;
    }
}
@keyframes tick {
    50% {
        rotate: 12deg;
    }
}
@keyframes point {
    50% {
        translate: -6px 0;
    }
}
@keyframes eat {
    0% {
        opacity: 0;
        translate: 0 30px;
        scale: 1.2;
    }
    25% {
        opacity: 1;
        translate: 0 0;
        scale: 1;
    }
    50% {
        scale: 0.75;
    }
    75% {
        scale: 0.45;
        opacity: 1;
    }
    100% {
        scale: 0;
        opacity: 0;
    }
}
@keyframes ball {
    0% {
        translate: 0 60px;
    }
    17% {
        translate: 20px -30px;
    }
    34% {
        translate: 40px 60px;
    }
    50% {
        translate: 62px -24px;
    }
    67% {
        translate: 84px 60px;
    }
    84% {
        translate: 100px 10px;
        opacity: 1;
    }
    100% {
        translate: 112px 60px;
        opacity: 0;
    }
}
@keyframes bubble-in {
    from {
        transform: translateY(6px);
        opacity: 0;
    }
}
.panel {
    position: fixed;
    z-index: 1500;
    width: 380px;
    height: min(600px, calc(100vh - 24px));
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.22);
    border: 3px solid var(--sb-primary-border);
}
.panel-enter-active,
.panel-leave-active {
    transition:
        transform 0.25s ease,
        opacity 0.25s ease;
}
.panel-enter-from,
.panel-leave-to {
    transform: scale(0.6);
    opacity: 0;
}
@media (max-width: 640px) {
    .panel {
        inset: 0;
        width: 100%;
        height: 100%;
        border-radius: 0;
        border: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .launcher,
    .prop,
    .bubble,
    .heart,
    .stars {
        animation: none !important;
    }
}
</style>
