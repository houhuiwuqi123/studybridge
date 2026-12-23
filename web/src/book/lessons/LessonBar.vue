<template>
    <div class="lesson-ui" :class="{ compact, peek, up, down: !up }">
        <!-- 提问卡 -->
        <transition name="pop">
            <div v-if="st.ask" class="ask" data-hit="1">
                <!-- 按住看图：提问卡、字幕条先藏起来，看清画面再松手 -->
                <button
                    type="button"
                    class="peek-btn"
                    :class="{ nudge: st.nudge }"
                    title="按住看看图，松手回来"
                    @pointerdown.prevent="peekOn"
                    @pointerup="peekOff"
                    @pointercancel="peekOff"
                    @lostpointercapture="peekOff"
                    @contextmenu.prevent
                >
                    {{ peek ? '👀 松手回来' : '👀 按住看图' }}
                </button>
                <p class="q">{{ st.ask.q }}</p>
                <div class="opts">
                    <button
                        v-for="(o, i) in st.ask.options"
                        :key="i"
                        class="opt"
                        :class="[{ reading: st.reading === i }, st.ask.guess ? { picked: st.picked === i } : { right: (st.revealed || st.picked === st.ask.answer) && i === st.ask.answer, wrong: st.picked === i && i !== st.ask.answer }]"
                        @click="runner.pick(i)"
                    >
                        <span class="no">{{ i + 1 }}</span>
                        <!-- 再听一遍这个选项，不算选（2026-12-22 打磨清单第 7 条） -->
                        <span class="hear" role="button" aria-label="再听一遍" @click.stop="runner.readOpt(i)">🔊</span>
                        <div v-if="'asset' in o" class="pic"><PaperImg :asset="o.asset" /></div>
                        <ViewsGrid v-else-if="'views' in o" :cubes="o.views.cubes" :dir="o.views.dir" :cell="22" />
                        <span v-if="o.text" class="txt">{{ o.text }}</span>
                    </button>
                </div>
                <p v-if="st.note" class="note">{{ st.note }}</p>
                <p v-if="st.countdown && st.mode === 'lecture'" class="count">{{ st.countdown }} 秒后公布答案</p>
            </div>
        </transition>

        <!-- 动手任务 -->
        <transition name="pop">
            <div v-if="st.task && st.mode === 'interactive'" class="task" :class="{ bare: !st.helpReady }" data-hit="1">
                <span class="hand">👆</span>
                <b>{{ st.taskHint || st.task.hint }}</b>
                <!-- 孩子试过一次或 8 秒没动才出现；20 秒没动亮起来轻轻跳（2026-12-21 S1、S2） -->
                <button v-if="st.helpReady" class="paper-btn ghost help" :class="{ nudge: st.nudge }" @click="runner.help()">帮我做</button>
            </div>
        </transition>

        <!-- 一页讲完 -->
        <transition name="pop">
            <div v-if="st.phase === 'end' && st.mode === 'interactive'" class="end" data-hit="1">
                <button class="paper-btn" @click="runner.replay()">↺ 再讲一遍</button>
                <button class="paper-btn primary" @click="runner.nextSpread()">翻到下一页 ▶</button>
            </div>
        </transition>

        <!-- 图画书转着看的时候：书页底下的字看不清，在屏幕下面浮一条 -->
        <div v-if="compact && floatSay && !st.ask" class="float-say" data-hit="1">
            <FitText :text="sayText" :max="floatMax" />
            <b v-if="st.task && st.mode === 'interactive'" class="float-todo">👆 {{ st.taskHint || st.task.hint }}</b>
        </div>

        <!-- 字幕 + 控制 -->
        <div class="bar" data-hit="1">
            <div class="say">
                <span v-if="avatar" class="who">{{ avatar }}</span>
                <span class="text"><FitText :text="sayText" /></span>
            </div>
            <div class="ctrl">
                <button class="icon" title="上一步" @click="runner.prevStep()">⏮</button>
                <button class="icon big" :title="st.playing ? '暂停' : '继续'" @click="st.playing ? runner.pause() : runner.resume()">{{ st.playing ? '⏸' : '▶' }}</button>
                <button class="icon" title="下一步" @click="runner.nextStep()">⏭</button>
                <button class="icon" :title="st.muted ? '打开声音' : '静音'" @click="runner.toggleMute()">{{ st.muted ? '🔇' : '🔊' }}</button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import PaperImg from '../items/PaperImg.vue';
import FitText from '../FitText.vue';
import ViewsGrid from '../pages/ViewsGrid.vue';
import type { Runner } from './runner';

/**
 * 讲课时屏幕下方的纸条：字幕、上一步 / 暂停 / 下一步、静音；上面浮着提问卡和动手任务。
 * 讲座模式的开关不在这里（2026-12-21 S7：家长在学习助手设置的“讲课”里开）。
 * compact（图画书）：字印在书页底下，这里只剩右上角一排按钮；floatSay：书转着看、页上的字看不清时，屏幕下面浮一条字幕
 */
/** up：3D 舞台上要点 / 要数的纸片在字幕那一块，字幕挪到顶上（设计总监 数一数第 1 轮） */
const props = defineProps<{ runner: Runner; avatar: string; compact?: boolean; floatSay?: boolean; up?: boolean }>();
const st = props.runner.st;
/** 图画书浮条能用的宽：max-width min(720px, 64vw) 减左右内边距 */
const vw = ref(window.innerWidth);
const onResize = () => (vw.value = window.innerWidth);
window.addEventListener('resize', onResize);
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
const floatMax = computed(() => Math.min(720, vw.value * 0.64) - 44);
const sayText = computed(() => (st.praise && st.phase !== 'say' ? st.praise : st.say || '……'));

/** 按住看图（2026-12-15）：提问卡、字幕条挡住画面时，按住“看图”先藏起来，松手回来 */
const peek = ref(false);
function peekOn(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    peek.value = true;
}
function peekOff() {
    peek.value = false;
}
// 这道题答完、换了题：不再藏着
watch(
    () => st.ask,
    () => (peek.value = false),
);
</script>

<style scoped>
/* 20 秒没动：轻轻跳、亮一圈（每 1.6 秒一下，不闪） */
.nudge {
    animation: nudge 1.6s ease-in-out infinite;
    box-shadow:
        0 0 0 3px #f5c542,
        0 6px 16px rgba(245, 197, 66, 0.45) !important;
}
@keyframes nudge {
    0%, 100% { transform: translateY(0); }
    30% { transform: translateY(-6px); }
    55% { transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
    .nudge { animation: none; }
}
.opt.picked {
    outline: 3px solid var(--blue);
}
.lesson-ui {
    position: fixed;
    left: 0;
    right: 0;
    bottom: max(12px, env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    pointer-events: none;
    z-index: 20;
}
.lesson-ui > * {
    pointer-events: auto;
}
/* 挪到顶上：在左上角按钮那排下面；字幕条在上、任务框在下。换位置时 200 ms 淡入 */
.lesson-ui.up {
    top: max(72px, calc(env(safe-area-inset-top) + 60px));
    bottom: auto;
    flex-direction: column-reverse;
    animation: cap-in-up 0.2s ease-out;
}
.lesson-ui.down {
    animation: cap-in-down 0.2s ease-out;
}
/* 图画书 / 3D 的字幕浮条也挪上去（测试 12-24：只挪了控制条，盖着花的浮条还在底下） */
.lesson-ui.up .float-say {
    top: max(72px, calc(env(safe-area-inset-top) + 60px));
    bottom: auto;
}
@keyframes cap-in-up {
    from {
        opacity: 0;
    }
}
@keyframes cap-in-down {
    from {
        opacity: 0;
    }
}
.bar {
    width: min(920px, 94vw);
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px 10px 16px;
    border-radius: 16px;
    background: var(--paper) var(--grain);
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 10px 24px rgba(70, 45, 20, 0.22);
}
.say {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}
.who {
    font-size: 30px;
}
.text {
    flex: 1;
    min-width: 0;
    font-size: 19px;
    line-height: 1.5;
    font-weight: 600;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.ctrl {
    display: flex;
    align-items: center;
    gap: 6px;
}
.icon {
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 12px;
    background: #f3e8d3;
    font-size: 18px;
    cursor: pointer;
}
.icon.big {
    width: 52px;
    height: 52px;
    background: var(--red);
    color: #fff;
    font-size: 22px;
}
.mode {
    display: flex;
    padding: 3px;
    border-radius: 12px;
    background: #f3e8d3;
}
.mode button {
    height: 38px;
    padding: 0 12px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
}
.mode button.on {
    background: #fff;
    color: var(--red);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}
.ask {
    width: min(760px, 92vw);
    padding: 18px 20px;
    border-radius: 18px;
    background: #fffaf0 var(--grain);
    box-shadow:
        0 4px 0 var(--paper-edge),
        0 16px 36px rgba(70, 45, 20, 0.28);
    text-align: center;
}
.q {
    margin: 0 0 14px;
    font-size: 22px;
    font-weight: 800;
}
.opts {
    display: flex;
    justify-content: center;
    gap: 14px;
    flex-wrap: wrap;
}
.opt {
    position: relative;
    min-width: 120px;
    min-height: 90px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: 3px solid transparent;
    border-radius: 14px;
    background: #fff;
    box-shadow: 0 3px 0 var(--paper-edge);
    font-size: 20px;
    font-weight: 700;
    cursor: pointer;
}
.opt.reading {
    border-color: #f5c542;
    box-shadow: 0 0 0 3px rgba(245, 197, 66, 0.55);
    transform: translateY(-2px);
}
/* 角上的小喇叭：图标小，点的范围 44px（手指好点） */
.hear {
    position: absolute;
    right: 0;
    top: 0;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    padding: 6px 8px 0 0;
    font-size: 15px;
    opacity: 0.75;
}
.opt.right {
    border-color: var(--green);
    background: #e7f6e9;
}
.opt.wrong {
    border-color: var(--red);
    animation: shake 0.4s;
}
.no {
    position: absolute;
    left: 8px;
    top: 6px;
    font-size: 14px;
    color: var(--ink-2);
}
.pic {
    width: 110px;
    height: 90px;
    display: grid;
    place-items: center;
}
.pic :deep(.paper-img) {
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: 90px;
}
.count {
    margin: 12px 0 0;
    color: var(--ink-2);
}
.task,
.end {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    border-radius: 14px;
    background: #fff4c9 var(--grain);
    box-shadow: 0 3px 0 #eedc9a;
    font-size: 18px;
}
.end {
    background: transparent;
    box-shadow: none;
}
.hand {
    font-size: 26px;
    animation: tap 1s ease-in-out infinite;
}
/* 帮我做：≥ 44 高、17 px（设计总监 数一数第 1 轮） */
.help {
    min-height: 44px;
    padding: 0 16px;
    font-size: 17px;
    font-weight: 800;
    color: #3b2f2a;
}
.small {
    min-height: 36px;
    font-size: 15px;
    color: var(--ink-2);
}
.pop-enter-active,
.pop-leave-active {
    transition:
        opacity 0.25s,
        transform 0.35s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.pop-enter-from,
.pop-leave-to {
    opacity: 0;
    transform: translateY(20px) scale(0.96);
}
/* 按住看图：别的都淡出去（点不到），只留“看图”按钮在原地 */
/* 写在出场动画（pop）后面，要带上它的 transform，不然出场就不弹了 */
.lesson-ui > * {
    transition:
        opacity 0.25s,
        transform 0.35s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.ask > * {
    transition: opacity 0.2s;
}
.ask {
    position: relative;
    transition:
        opacity 0.25s,
        transform 0.35s cubic-bezier(0.3, 1.4, 0.5, 1),
        background-color 0.2s,
        box-shadow 0.2s;
}
.peek > :not(.ask),
.peek .ask > :not(.peek-btn) {
    opacity: 0;
    pointer-events: none;
}
.peek .ask {
    background: transparent;
    box-shadow: none;
    pointer-events: none;
}
.peek-btn {
    position: absolute;
    top: -18px;
    right: 18px;
    min-height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: #ffe08a;
    color: #3a2c1c;
    font-size: 15px;
    font-weight: 800;
    box-shadow: 0 3px 0 rgba(0, 0, 0, 0.16);
    cursor: pointer;
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
}
.peek .peek-btn {
    background: #fbf5e9;
}
/* 图画书：按钮挪到右上角，提问卡在屏幕中间偏上 */
.compact {
    top: max(12px, env(safe-area-inset-top));
    bottom: auto;
    right: max(14px, env(safe-area-inset-right));
    left: auto;
    flex-direction: column-reverse;
    align-items: flex-end;
}
.compact .bar {
    width: auto;
    padding: 6px 8px;
}
.compact .say,
.compact .task .hand,
.compact .task b {
    display: none;
}
/* 图画书里提示印在书页上，任务框只剩“帮我做”：还没到出按钮时整块不显示（测试 12-23：右上角一块空黄条） */
.compact .task.bare {
    display: none;
}
/* 提问卡贴在屏幕最下面（书页底下印的就是这句问题）：中间留给转过去看的东西 */
.compact .ask {
    position: fixed;
    left: 0;
    right: 0;
    bottom: max(14px, env(safe-area-inset-bottom));
    margin: 0 auto;
    padding: 12px 16px;
}
.compact .q {
    margin-bottom: 10px;
    font-size: 20px;
}
.compact .opt {
    min-height: 76px;
    padding: 8px 12px;
}
.compact .pic {
    width: 92px;
    height: 70px;
}
.compact .pic :deep(.paper-img) {
    max-height: 70px;
}
/* 一页讲完的按钮放右下角（右页底下这时没有要做的事），不和书上方的换角度按钮挤 */
.compact .end {
    position: fixed;
    right: max(16px, env(safe-area-inset-right));
    bottom: max(16px, env(safe-area-inset-bottom));
}
.note {
    margin: 10px 0 0;
    color: #b0683e;
    font-size: 18px;
    font-weight: 700;
}
.float-todo {
    display: block;
    margin-top: 4px;
    color: #9a6438;
}
.float-say {
    position: fixed;
    left: 0;
    right: 0;
    bottom: max(16px, env(safe-area-inset-bottom));
    width: fit-content;
    max-width: min(720px, 64vw);
    margin: 0 auto;
    padding: 12px 22px;
    border-radius: 16px;
    background: rgba(255, 250, 240, 0.95);
    box-shadow: 0 3px 0 var(--paper-edge);
    font-size: 21px;
    font-weight: 700;
    line-height: 1.5;
}
@keyframes shake {
    25% {
        transform: translateX(-6px);
    }
    75% {
        transform: translateX(6px);
    }
}
@keyframes tap {
    50% {
        transform: translateY(-5px);
    }
}
@media (max-width: 760px) {
    .text {
        font-size: 16px;
    }
    .mode button {
        padding: 0 8px;
    }
}
</style>
