<template>
    <!-- 闯一闯（产品 academy-v2-scope 第 5 条；设计总监 STYLE 15.5.2 第 3、7 条）：卡两列，直接点卡就开始；
         底下的大按钮“抽一张卡！”在 Cabin 里（调这里的 roll）；要写字的卡右上角奶油小牌、一二年级排最后、随机抽不到 -->
    <div class="ps">
        <div class="ps-deck">
            <button
                v-for="c in deck"
                :key="c.key"
                type="button"
                class="ps-card"
                :class="{ hot: rollingKey === c.key, picked: pickedKey === c.key }"
                :disabled="rolling"
                @click="open(c)"
            >
                <span v-if="typing(c)" class="ps-write">✏️ 要写字</span>
                <span class="ps-icon" aria-hidden="true">{{ c.icon }}</span>
                <span class="ps-name">{{ titleOf(c) }}</span>
            </button>
        </div>
        <button type="button" class="ps-team" @click="emit('team')"><span aria-hidden="true">👥</span> 组队挑战</button>

        <!-- 正在做的卡：全屏打开，左上角“回来”（里面复用的组件样子这次不改） -->
        <div v-if="active" class="ps-full" :class="{ lab: active.ch.type === 'lab' }">
            <button type="button" class="ps-back" aria-label="回来" @click="close"><span aria-hidden="true">←</span><small>回来</small></button>
            <div v-if="active.ch.type === 'game'" class="ps-screen">
                <NaiveShell :kind="gameKind(active)" :level="active.ch.type === 'game' ? active.ch.level : undefined" :child-id="childId" :me="me" @done="onGameDone" />
            </div>
            <NaiveShell v-else-if="active.ch.type === 'lab'" kind="lab" :lab="labOf(active)" :child-id="childId" :me="me" @close="close" @change="onLabChange" />
            <div v-else class="ps-screen ps-ai">
                <p v-if="!scenario" class="ps-wait">正在想一个新情境……</p>
                <template v-else>
                    <div class="ps-scene">
                        <p>{{ scenario.scene }}</p>
                        <p><b>任务</b>{{ scenario.task }}</p>
                        <p><b>想一想</b>{{ scenario.question }}</p>
                    </div>
                    <NaiveShell kind="mentor" :send="send" :ethics="course.key === 'ethics'" :knowledge-label="`用上了「${node.name}」`" :busy="busy" :child-id="childId" :me="me" @finish="(t?: string) => finish(t)" />
                </template>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue';
import { aiScenario, askMentor, labGameProgress, labHall, type AiScenario, type GameProgress, type LabChallengeItem } from '@/api/lab';
import { deckOf, TRAIN_PASS, type Card, type Course, type KNode } from '@/utils/academy';

const NaiveShell = defineAsyncComponent(() => import('./NaiveShell.vue'));

const props = defineProps<{ course: Course; node: KNode; childId: number; me: { name: string; avatar: string }; labs: LabChallengeItem[]; grade: number | null; busy: boolean }>();
const emit = defineEmits<{ complete: [title: string, text?: string]; team: []; say: [text: string]; changed: [GameProgress] }>();
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 要打字的卡（AI 情境）：一二年级和不知道年级的排最后、随机抽不到 */
const typing = (c: Card) => c.ch.type === 'ai';
const young = computed(() => !props.grade || props.grade <= 2);
const labOf = (c: Card) => (c.ch.type === 'lab' ? (props.labs.find((l) => l.title.startsWith(c.ch.title)) ?? null) : null);
const titleOf = (c: Card) => labOf(c)?.title ?? c.ch.title;
// 组队的卡走“组队挑战”那条路（原来的组队界面），这里只摆独自的
const deck = computed(() => {
    const d = deckOf(props.node).filter((c) => c.ch.type !== 'ai-team');
    return young.value ? [...d.filter((c) => !typing(c)), ...d.filter(typing)] : d;
});
const gameKind = (c: Card) => (c.ch.type === 'game' ? (c.ch.game === 'trainbot' ? 'trainbot' : c.ch.game === 'rover-levels' ? 'rover-levels' : 'rover-studio') : 'trainbot');

const activeKey = ref<string | null>(null);
const active = computed(() => deck.value.find((c) => c.key === activeKey.value) ?? null);
const scenario = ref<AiScenario | null>(null);
const rolling = ref(false);
const rollingKey = ref<string | null>(null);
const pickedKey = ref<string | null>(null);
let timer = 0;

async function open(c: Card) {
    if (rolling.value) return;
    pickedKey.value = c.key;
    activeKey.value = c.key;
    scenario.value = null;
    if (c.ch.type === 'ai') {
        try {
            const r = await aiScenario({ child_id: props.childId, course: props.course.key, node: props.node.id, title: c.ch.title, team: false });
            if (activeKey.value === c.key) scenario.value = r;
        } catch {
            if (activeKey.value === c.key) close();
            emit('say', '没想出来，等一下再试试～');
        }
    }
}
function close() {
    activeKey.value = null;
    scenario.value = null;
}
/** 抽一张（大按钮）：一二年级只从不用写字的卡里抽；这颗星只有要写字的卡，照常抽、助手提醒请大人帮忙 */
function roll() {
    if (rolling.value || active.value) return;
    const easy = deck.value.filter((c) => !typing(c));
    const pool = young.value && easy.length ? easy : deck.value;
    if (!pool.length) return;
    const target = pool[Math.floor(Math.random() * pool.length)];
    if (young.value && typing(target)) emit('say', '这张要写字，可以请爸爸妈妈帮你～');
    if (reduced) return void open(target);
    rolling.value = true;
    let delay = 60;
    let i = 0;
    const tick = () => {
        rollingKey.value = deck.value[i++ % deck.value.length].key;
        delay *= 1.17;
        if (delay < 380) timer = window.setTimeout(tick, delay);
        else {
            rollingKey.value = target.key;
            timer = window.setTimeout(() => {
                rolling.value = false;
                rollingKey.value = null;
                void open(target);
            }, 400);
        }
    };
    tick();
}
defineExpose({ roll });

const send = (b: { plan: string; followup?: string; reply?: string }) =>
    askMentor({ child_id: props.childId, course: props.course.key, node: props.node.id, scene: scenario.value?.scene ?? '', task: scenario.value?.task ?? '', ...b });

function finish(text?: string) {
    const c = active.value;
    if (!c) return;
    close();
    emit('complete', titleOf(c), text);
}
async function onGameDone() {
    const c = active.value;
    if (!c || c.ch.type !== 'game') return;
    const g = await labGameProgress(props.childId);
    emit('changed', g);
    const ch = c.ch;
    const passed = ch.game === 'trainbot' ? g.trainbot.best >= TRAIN_PASS : ch.game === 'rover-levels' ? g.rover.levels.includes(ch.level!) : g.rover.designs.some((d) => d.passed);
    if (passed) finish();
}
async function onLabChange() {
    const c = active.value;
    const lab = c ? labOf(c) : null;
    if (!lab) return;
    const r = await labHall(props.childId);
    if (r.list.find((x) => x.id === lab.id)?.completed) finish();
}
onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<style scoped>
.ps-deck {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
}
/* 卡：高 ≥ 160，上半图标、下半名字 18 px；卡是点的东西，不用 terracotta */
.ps-card {
    position: relative;
    min-height: 160px;
    padding: 18px 14px 14px;
    border-radius: 16px;
    background: #fffaf0;
    border: 2px solid #e0d2bb;
    color: #3b2f2a;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    cursor: pointer;
    font: inherit;
}
.ps-card.hot,
.ps-card.picked {
    border: 3px solid var(--c);
}
.ps-icon {
    font-size: 56px;
    line-height: 1;
}
.ps-name {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.35;
    text-align: center;
}
/* “✏️ 要写字”：右上角奶油小牌，15 px walnut 字；卡本身不变灰 */
.ps-write {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 2px 8px;
    border-radius: 10px;
    background: #fff4d6;
    border: 1px solid #e0d2bb;
    color: #7a5a44;
    font-size: 15px;
}
/* 组队挑战：奶油次按钮，高 48，卡列表下面靠左 */
.ps-team {
    margin-top: 16px;
    height: 48px;
    padding: 0 18px;
    border-radius: 14px;
    background: #fffaf0;
    border: 1.5px solid #e0d2bb;
    color: #5a4636;
    font-size: 17px;
    font-weight: 700;
    cursor: pointer;
}
.ps-full {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: linear-gradient(#2e3554, #4a4266);
    overflow: auto;
    padding: 88px 16px 24px;
}
.ps-full.lab {
    background: rgba(46, 53, 84, 0.6);
}
/* 回来：56 pt 奶油圆钮 */
.ps-back {
    position: fixed;
    top: 16px;
    left: 16px;
    z-index: 3000;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: none;
    background: #fffaf0;
    box-shadow: 0 3px 0 var(--paper-edge);
    color: #5a4636;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
}
.ps-back small {
    font-size: 15px;
    margin-top: 2px;
}
.ps-screen {
    max-width: 1000px;
    margin: 0 auto;
}
.ps-ai {
    max-width: 720px;
}
.ps-wait {
    color: #fffaf0;
    font-size: 20px;
    text-align: center;
    margin-top: 80px;
}
.ps-scene {
    background: #fffaf0 var(--grain);
    border-radius: 18px;
    padding: 18px 22px;
    color: #3b2f2a;
    font-size: 20px;
    line-height: 1.7;
    margin-bottom: 16px;
}
.ps-scene p {
    margin: 0 0 8px;
}
.ps-scene b {
    margin-right: 8px;
    color: #7a5a44;
}
</style>
