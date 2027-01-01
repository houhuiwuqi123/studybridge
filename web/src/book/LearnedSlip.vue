<template>
    <!-- 故事讲完的纸条“今天我学会了”（2026-12-22 打磨第 9 条；样子见 STYLE 第 14 节） -->
    <transition name="slip-dim">
        <div v-if="f" class="slip-dim" :class="{ picture }" />
    </transition>
    <transition name="slip">
        <!-- 外面一层负责定位和出场（overflow 可见，胶带不被裁）；里面的纸条放不下时才滚（设计总监 第 1 轮） -->
        <div v-if="f" class="slip-wrap" :class="{ picture }">
        <i class="tape" aria-hidden="true" />
        <section ref="slipEl" class="slip" :class="{ tight }" aria-live="polite">
            <header class="slip-head">
                <span class="face" :class="{ talk: talking, call: st.nudge && f.step === 'badge' }">
                    <img v-if="buddyImage" :src="buddyImage" alt="" />
                    <template v-else>{{ buddy || '🦉' }}</template>
                </span>
                <h2>{{ f.lines.length ? LEARNED_HEAD.replace('！', '') : STORY_END.replace('！', '') }}</h2>
            </header>
            <div v-if="f.lines.length" class="lines">
                <button
                    v-for="(ln, i) in f.lines"
                    :key="i"
                    type="button"
                    class="line"
                    :disabled="f.step === 'read'"
                    :class="{ now: i === f.cur || i === replaying, done: i <= f.lit && i !== f.cur && i !== replaying, lit: i <= f.lit }"
                    @click="replay(i)"
                >
                    <svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" /></svg>
                    <span class="txt">{{ ln }}</span>
                    <span class="ear" :class="{ off: f.step === 'read' }" aria-hidden="true">🔊</span>
                </button>
            </div>
            <!-- 徽章一出纸条就在、随时能点（用户 01-01），点了就不往下读了 -->
            <footer v-if="f.badge" class="badge-row" :class="{ hung: f.hung, btn: f.step === 'button' }">
                <div class="badge-group">
                    <button v-if="!f.hung" ref="badgeEl" type="button" class="badge-hit" :class="{ nudge: st.nudge, calm: reduced }" @click="hang">
                        <StoryBadgeIcon :emoji="f.badge.emoji" :size="96" :outline="reduced" />
                        <span v-if="st.mode === 'interactive'" class="hand" aria-hidden="true">👆</span>
                    </button>
                    <span v-else class="hung-ring" aria-hidden="true">✓</span>
                    <div class="badge-text">
                        <b>{{ f.badge.name }}</b>
                        <small v-if="!f.hung" :class="{ warn: st.nudge && reduced }">点一下，挂到书屋荣誉墙</small>
                        <span v-else class="hung-tag">已挂到荣誉墙</span>
                    </div>
                </div>
                <transition name="slip-btn">
                    <button v-if="f.step === 'button'" type="button" class="paper-btn primary go" :class="{ nudge: st.nudge }" @click="runner.nextSpread()">
                        {{ homework ? '✏️ 去做作业 ▶' : '🏠 回书屋' }}
                    </button>
                </transition>
            </footer>
            <footer v-else class="badge-row only-btn">
                <button type="button" class="paper-btn primary go" :class="{ nudge: st.nudge }" @click="runner.nextSpread()">
                    {{ homework ? '✏️ 去做作业 ▶' : '🏠 回书屋' }}
                </button>
            </footer>
        </section>
        </div>
    </transition>
    <!-- 飞去的终点：“🏠 书屋荣誉墙”小牌 -->
    <transition name="slip-sign">
        <span v-if="sign" ref="signEl" class="wall-sign" :class="{ bump: signBump, calm: reduced }"><i>🏠</i> 书屋荣誉墙</span>
    </transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import StoryBadgeIcon from './StoryBadgeIcon.vue';
import { LEARNED_HEAD, STORY_END, type useRunner } from './lessons/runner';

const props = defineProps<{ runner: ReturnType<typeof useRunner>; buddy?: string; buddyImage?: string; picture?: boolean; homework?: boolean }>();
const st = props.runner.st;
const f = computed(() => st.finish);
const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const talking = computed(() => !!st.say && st.phase === 'finish');

// 点一行：再读一遍（临时显示成“正在读”，星星不跟着亮）
const replaying = ref(-1);
let replayTimer = 0;
/** 纸条关掉（离开故事课）时还没到点的定时器、飞着的小星星都清掉（架构师 D3） */
const sparkTimers = new Set<number>();
/** 已经卸掉了：飞到一半离开故事课，飞完别再在卸掉的组件上起定时器（架构师基线 9） */
let gone = false;
onBeforeUnmount(() => {
    gone = true;
    clearTimeout(replayTimer);
    clearTimeout(signTimer);
    sparkTimers.forEach((t) => clearTimeout(t));
    sparkTimers.clear();
    document.querySelectorAll('.fly-spark, .fly-ghost').forEach((e) => e.remove());
});
function replay(i: number) {
    // 顺着读的时候不能点（和重听叠在一起、互相切断，产品 12-23）；读完才出 🔊、能点
    if (f.value?.step === 'read') return;
    props.runner.replayLine(i);
    replaying.value = i;
    clearTimeout(replayTimer);
    replayTimer = window.setTimeout(() => (replaying.value = -1), 600 + (f.value?.lines[i]?.length ?? 0) * 230);
}

// 放不下时收紧一档（出来时量一次）
const slipEl = ref<HTMLElement | null>(null);
const tight = ref(false);
// 纸条刚出来、出徽章区时各量一次；差几 px 不算放不下（测试 12-23：比内容高 2 px 就能滚，一拖会晃）
watch(
    () => [!!f.value, f.value?.step === 'read'] as const,
    async ([on], [wasOn]) => {
        if (!on) {
            tight.value = false;
            return;
        }
        if (!wasOn) tight.value = false;
        await nextTick();
        const el = slipEl.value;
        if (el && el.scrollHeight > el.clientHeight + 6) tight.value = true;
    },
);

// ---------------------------------------------------------------- 挂上：徽章飞进“书屋荣誉墙”小牌
const badgeEl = ref<HTMLElement | null>(null);
const signEl = ref<HTMLElement | null>(null);
const sign = ref(false);
const signBump = ref(false);
let signTimer = 0;
function hang() {
    props.runner.hangBadge();
}
watch(
    () => [f.value, f.value?.hung] as const,
    async ([obj, hung], [oldObj, was]) => {
        // 只在同一张纸条上从“没挂”变“挂好”时飞；纸条上点 ⏭ 新建的纸条一出来就挂好了，不飞、不出小牌
        if (!hung || was || obj !== oldObj) return;
        // 徽章马上就要被“已挂好 ✓”换掉：先量好位置、克隆好（测试 12-23：等一帧再克隆，徽章已经卸掉了，不飞）
        const from = badgeEl.value?.getBoundingClientRect();
        const src = badgeEl.value?.querySelector('svg')?.cloneNode(true) as SVGElement | undefined;
        sign.value = true;
        signBump.value = false;
        clearTimeout(signTimer);
        await nextTick();
        const to = signEl.value?.querySelector('i')?.getBoundingClientRect();
        const done = () => {
            if (gone) return;
            signBump.value = true;
            signTimer = window.setTimeout(() => (sign.value = false), reduced ? 1500 : 1200);
        };
        if (reduced || !from || !to || !from.width || !src || typeof document.body.animate !== 'function') return done();
        fly(src, from, to, done);
    },
);
function fly(ghost: SVGElement, from: DOMRect, to: DOMRect, done: () => void) {
    ghost.classList.add('fly-ghost');
    Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    document.body.appendChild(ghost);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    // 横向 ease-in；纵向 18% 先提起 28 px、放大 1.12、转 -6°，到终点缩到 0.42，最后 12% 淡掉（STYLE 14.4）
    const a = ghost.animate(
        [
            { transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1, offset: 0 },
            { transform: `translate(${dx * 0.1}px,-28px) scale(1.12) rotate(-6deg)`, opacity: 1, offset: 0.18 },
            { transform: `translate(${dx * 0.9}px,${dy * 0.85}px) scale(0.5) rotate(-2deg)`, opacity: 1, offset: 0.88 },
            { transform: `translate(${dx}px,${dy}px) scale(0.42) rotate(0)`, opacity: 0, offset: 1 },
        ],
        { duration: 900, easing: 'cubic-bezier(0.5, 0, 0.75, 1)', fill: 'forwards' },
    );
    // 沿路留 3 颗小 ✦
    [150, 300, 450].forEach((ms, i) => {
        const t = window.setTimeout(() => {
            sparkTimers.delete(t);
            const r = ghost.getBoundingClientRect();
            const s = document.createElement('span');
            s.className = 'fly-spark';
            s.textContent = '✦';
            Object.assign(s.style, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, animationDelay: `${i * 10}ms` });
            document.body.appendChild(s);
            const u = window.setTimeout(() => {
                sparkTimers.delete(u);
                s.remove();
            }, 700);
            sparkTimers.add(u);
        }, ms);
        sparkTimers.add(t);
    });
    a.onfinish = () => {
        ghost.remove();
        done();
    };
}
</script>

<style scoped>
.slip-dim {
    position: absolute;
    inset: 0;
    z-index: 19;
    background: rgba(40, 28, 16, 0.45);
}
.slip-wrap {
    --top: calc(max(12px, env(safe-area-inset-top)) + 64px);
    --bottom: calc(max(12px, env(safe-area-inset-bottom)) + 88px);
    position: absolute;
    z-index: 19;
    left: 50%;
    top: var(--top);
    bottom: var(--bottom);
    width: min(580px, calc(100vw - 40px));
    height: fit-content;
    max-height: calc(100% - var(--top) - var(--bottom));
    margin: auto 0;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
}
.slip-wrap.picture {
    --bottom: calc(max(12px, env(safe-area-inset-bottom)) + 8px);
}
.slip {
    position: relative;
    min-height: 0;
    padding: 22px 26px;
    overflow: hidden;
    border-radius: 28px;
    background: #fffaf0 var(--grain);
    box-shadow:
        0 4px 0 var(--paper-edge),
        0 16px 36px rgba(70, 45, 20, 0.28);
    color: #3b2f2a;
}
.slip.tight {
    overflow: auto;
}
.tape {
    z-index: 1;
    position: absolute;
    left: 50%;
    top: -13px;
    width: 92px;
    height: 26px;
    margin-left: -46px;
    border-radius: 3px;
    background: rgba(245, 197, 66, 0.55) var(--grain);
    transform: rotate(-4deg);
}
.slip-head {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-bottom: 14px;
}
.face {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    flex: none;
    overflow: hidden;
    border-radius: 50%;
    background: #f3e8d3;
    box-shadow: inset 0 0 0 2px #fffaf0;
    font-size: 34px;
}
.face img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.face.talk {
    animation: buddy-talk 0.9s ease-in-out infinite;
}
.face.call {
    animation: buddy-call 1.6s ease-in-out infinite;
}
h2 {
    margin: 0;
    font-size: 28px;
    font-weight: 800;
}
.lines {
    display: grid;
    gap: 8px;
}
.line {
    display: grid;
    grid-template-columns: 30px 1fr 44px;
    align-items: center;
    column-gap: 10px;
    min-height: 56px;
    padding: 6px 4px 6px 12px;
    border: 0;
    border-radius: 14px;
    background: transparent;
    color: #a08f7d;
    font: inherit;
    font-size: 22px;
    font-weight: 600;
    line-height: 1.6;
    text-align: left;
    cursor: pointer;
    transition:
        color 0.3s,
        background-color 0.25s,
        box-shadow 0.25s;
}
.line .txt {
    max-width: 18em;
    text-wrap: balance;
}
.line .star {
    width: 26px;
    height: 26px;
    fill: transparent;
    stroke: #cdb48e;
    stroke-width: 2;
}
.line .ear {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #f3e8d3;
    font-size: 17px;
    opacity: 0.5;
    /* 句子读完三行 🔊 同时出（设计总监 第 2 轮） */
    transition:
        opacity 220ms var(--paper-up),
        transform 220ms var(--paper-up);
}
.line:disabled {
    cursor: default;
}
.line .ear.off,
.line.done .ear.off,
.line.now .ear.off {
    visibility: hidden;
    opacity: 0;
    transform: scale(0.8);
    transition: none;
}
.line.done {
    color: #3b2f2a;
}
.line.done .ear {
    opacity: 0.8;
}
.line.now {
    color: #3b2f2a;
    font-weight: 700;
    background: #fff1c2;
    box-shadow: 0 0 0 3px rgba(245, 197, 66, 0.55);
}
.line.now .ear {
    opacity: 1;
}
.line.lit .star {
    fill: #f5c542;
    stroke: #c98a17;
    animation: star-in 0.42s var(--paper-up);
}
@keyframes star-in {
    from {
        transform: scale(0.5) rotate(-20deg);
    }
}
.badge-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 14px 20px;
    min-height: 120px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 2px dashed var(--paper-edge);
}
/* ✓ 那一组按钮出来那一刻才挪到左边（设计总监 第 1 轮） */
.badge-row:not(.btn) .badge-group {
    margin: 0 auto;
}
.badge-row.only-btn {
    justify-content: center;
    min-height: 0;
}
.badge-group {
    display: flex;
    align-items: center;
    gap: 16px;
    /* 挂好后（72 的虚线圈）和没挂时（120 的点击区）一样高，纸条不跳（测试 12-23：往下跳 9 px） */
    min-height: 120px;
    transition: margin 0.3s;
}
.badge-hit {
    position: relative;
    display: grid;
    place-items: center;
    width: 112px;
    height: 120px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    animation: badge-hop 1.6s ease-in-out infinite;
}
.badge-hit.nudge {
    animation:
        badge-big 0.6s ease-out,
        badge-hop 1.6s ease-in-out 0.6s infinite;
}
.hand {
    position: absolute;
    right: -14px;
    bottom: -18px;
    font-size: 34px;
    transform: rotate(-20deg);
    animation: hand-poke 1.6s ease-in-out infinite;
}
@keyframes badge-hop {
    0%,
    60%,
    100% {
        transform: none;
    }
    30% {
        transform: translateY(-8px) scale(1.04);
    }
}
@keyframes badge-big {
    50% {
        transform: translateY(-14px) scale(1.06);
    }
}
@keyframes hand-poke {
    0%,
    50%,
    100% {
        translate: 0 0;
    }
    25% {
        translate: -5px -7px;
    }
}
.badge-hit.calm {
    animation: none;
}
.badge-hit.calm .hand {
    animation: none;
}
.hung-ring {
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border: 3px dashed #cdb48e;
    border-radius: 50%;
    color: #6f9a5c;
    font-size: 34px;
    font-weight: 900;
}
.badge-text {
    display: grid;
    gap: 6px;
}
.badge-text b {
    font-size: 22px;
    font-weight: 800;
}
.badge-text small {
    color: #7a6a5c;
    font-size: 17px;
}
.badge-text small.warn {
    color: #b0683e;
    font-weight: 800;
}
.hung-tag {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    height: 34px;
    padding: 0 12px;
    border-radius: 17px;
    background: #e8f1e0;
    color: #476f37;
    font-size: 17px;
    font-weight: 800;
    animation: tag-pop 0.36s var(--paper-up);
}
@keyframes tag-pop {
    from {
        transform: scale(0.6);
    }
}
.go {
    min-width: 176px;
    min-height: 60px;
    padding: 0 30px;
    border-radius: 16px;
    font-size: 22px;
    font-weight: 800;
}
.nudge.go {
    animation: go-nudge 1.6s ease-in-out infinite;
}
@keyframes go-nudge {
    0%,
    60%,
    100% {
        transform: none;
    }
    30% {
        transform: translateY(-6px);
    }
}
@keyframes buddy-talk {
    0%,
    100% {
        transform: rotate(0);
    }
    25% {
        transform: rotate(-6deg);
    }
    75% {
        transform: rotate(6deg);
    }
}
@keyframes buddy-call {
    0%,
    100% {
        transform: translateY(0);
    }
    30% {
        transform: translateY(-10px);
    }
    55% {
        transform: translateY(0);
    }
}
/* 收紧一档 */
.slip.tight .line {
    font-size: 20px;
    line-height: 1.5;
}
.slip.tight .face {
    width: 48px;
    height: 48px;
}
.slip.tight h2 {
    font-size: 26px;
}
.slip.tight .badge-hit :deep(svg) {
    width: 84px;
}
.wall-sign {
    position: fixed;
    z-index: 31;
    left: max(14px, env(safe-area-inset-left));
    top: calc(max(12px, env(safe-area-inset-top)) + 56px);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 44px;
    padding: 0 14px;
    border-radius: 22px;
    background: #fffaf0 var(--grain);
    box-shadow:
        0 2px 0 var(--paper-edge),
        0 4px 10px rgba(80, 55, 30, 0.18);
    font-size: 17px;
    font-weight: 800;
    color: #3b2f2a;
}
.wall-sign i {
    font-style: normal;
    font-size: 22px;
}
.wall-sign.bump {
    animation: sign-bump 0.3s ease-out;
}
.wall-sign.bump::after {
    content: '';
    position: absolute;
    left: 14px;
    top: 50%;
    width: 30px;
    height: 30px;
    margin-top: -15px;
    border: 3px solid #f5c542;
    border-radius: 50%;
    animation: ring-out 0.6s ease-out forwards;
}
.wall-sign.calm.bump {
    animation: none;
}
.wall-sign.calm.bump::after {
    animation: none;
}
@keyframes sign-bump {
    50% {
        transform: scale(1.1);
    }
}
@keyframes ring-out {
    from {
        transform: scale(0.6);
        opacity: 1;
    }
    to {
        transform: scale(1.6);
        opacity: 0;
    }
}
/* 进出 */
.slip-dim-enter-active,
.slip-dim-leave-active {
    transition: opacity 0.25s;
}
.slip-dim-enter-from,
.slip-dim-leave-to {
    opacity: 0;
}
.slip-enter-active {
    transition:
        transform 0.38s var(--paper-up),
        opacity 0.38s;
}
.slip-leave-active {
    transition:
        transform 0.22s,
        opacity 0.22s;
}
.slip-enter-from {
    opacity: 0;
    transform: translateX(-50%) translateY(24px) scale(0.96);
}
.slip-leave-to {
    opacity: 0;
    transform: translateX(-50%) translateY(12px);
}
.slip-btn-enter-active {
    transition:
        transform 0.3s 0.3s,
        opacity 0.3s 0.3s;
}
.slip-btn-enter-from {
    opacity: 0;
    transform: translateY(12px);
}
.slip-sign-enter-active,
.slip-sign-leave-active {
    transition:
        opacity 0.2s,
        transform 0.2s;
}
.slip-sign-enter-from {
    opacity: 0;
    transform: translateY(-8px);
}
.slip-sign-leave-to {
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    .line .ear {
        transition: opacity 150ms linear;
        transform: none;
    }
    .slip-enter-from,
    .slip-leave-to {
        transform: translateX(-50%);
    }
    .slip-enter-active,
    .slip-leave-active,
    .slip-btn-enter-active {
        transition: opacity 0.2s;
    }
    .slip-btn-enter-from {
        transform: none;
    }
    .line.lit .star,
    .hung-tag,
    .face.talk,
    .face.call,
    .nudge.go {
        animation: none;
    }
    .nudge.go {
        box-shadow: 0 0 0 3px #f5c542;
    }
}
</style>

<style>
/* 飞去荣誉墙的复制品和沿路小星（挂在 body 上，不受 scoped 影响） */
.fly-ghost {
    position: fixed;
    z-index: 25;
    pointer-events: none;
    filter: drop-shadow(0 0 10px rgba(245, 197, 66, 0.7));
}
.fly-spark {
    position: fixed;
    z-index: 25;
    margin: -8px 0 0 -6px;
    color: #f5c542;
    font-size: 16px;
    pointer-events: none;
    animation: fly-spark 0.7s ease-out forwards;
}
@keyframes fly-spark {
    to {
        opacity: 0;
        transform: translateY(-10px) scale(0.6);
    }
}
</style>
