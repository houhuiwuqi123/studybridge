<template>
    <div class="tb">
        <div class="steps">
            <span :class="{ on: phase === 'train' }">① 给例子</span>
            <i>→</i>
            <span :class="{ on: phase === 'test' }">② 考考它</span>
            <i>→</i>
            <span :class="{ on: phase === 'think' }">③ 想一想</span>
        </div>

        <div class="main">
            <div class="plot-wrap">
                <div class="axis-y">颜色：红 → 橙</div>
                <canvas ref="canvasRef" class="plot" :width="W" :height="H" role="img" :aria-label="`训练图：${points.length} 个例子`" @click="onClick" />
                <div class="axis-x">大小：小 → 大</div>
                <div class="legend">
                    <span><i class="a" />机器人觉得是{{ A.name }}</span>
                    <span><i class="b" />机器人觉得是{{ B.name }}</span>
                </div>
            </div>

            <div class="side">
                <template v-if="phase === 'train'">
                    <h4>你是训练师</h4>
                    <p>果园机器人要学会分辨{{ A.name }}和{{ B.name }}。它只知道每个水果<b>有多大</b>、<b>颜色偏红还是偏橙</b>。选一种，点图上的位置放一个例子。</p>
                    <div class="pick">
                        <button type="button" :class="{ on: label === 0 }" @click="label = 0">{{ A.icon }} {{ A.name }}</button>
                        <button type="button" :class="{ on: label === 1 }" @click="label = 1">{{ B.icon }} {{ B.name }}</button>
                    </div>
                    <p class="muted">已经给了 {{ points.length }} 个例子{{ points.length < 4 ? '，至少给 4 个（两种都要有）' : '' }}。背景颜色就是机器人现在“以为”的规律。</p>
                    <div class="btns">
                        <button type="button" class="go" :disabled="!ready" @click="startTest">考考它 →</button>
                        <button type="button" class="ghost" :disabled="!points.length" @click="undo">撤销一个</button>
                        <button type="button" class="ghost" :disabled="!points.length" @click="points = []">全部清空</button>
                    </div>
                </template>

                <template v-else-if="phase === 'test'">
                    <h4>考试：10 个新水果</h4>
                    <p>这些水果机器人从没见过。图上的 ◯ 是考题，看它认对了几个。</p>
                    <div class="score">
                        <b>{{ right }}</b>
                        <span>/ {{ tests.length }} 认对了</span>
                    </div>
                    <p :class="right >= TRAIN_PASS ? 'pass' : 'muted'">{{ right >= TRAIN_PASS ? `✓ 认对 ${TRAIN_PASS} 个以上，这一步完成了` : `认对 ${TRAIN_PASS} 个以上才算完成。回去换几个更好的例子再试试` }}</p>
                    <ul class="wrong">
                        <li v-for="(t, i) in tests.filter((x) => !x.ok).slice(0, 4)" :key="i">{{ t.truth === 0 ? A.icon : B.icon }} 其实是{{ t.truth === 0 ? A.name : B.name }}，机器人说是{{ t.guess === 0 ? A.name : B.name }}</li>
                    </ul>
                    <div class="btns">
                        <button type="button" class="go" @click="phase = 'think'">想一想 →</button>
                        <button type="button" class="ghost" @click="backToTrain">回去再教教它</button>
                    </div>
                </template>

                <template v-else>
                    <h4>机器人是怎么“学会”的？</h4>
                    <ul class="think">
                        <li>它没有被告诉“{{ A.name }}是红的”。它是看了你给的<b>例子</b>，自己找出了分界线——这就是<b>训练</b>。</li>
                        <li>新水果来了，它看看离哪些例子近，就猜是哪一种——这就是<b>模型</b>在做判断。</li>
                        <li>试试故意放几个<b>贴错标签</b>的例子（把{{ A.name }}标成{{ B.name }}），背景会变得乱七八糟：数据错了，AI 就学歪了。</li>
                        <li>如果你给的{{ A.name }}全是小个子的，它碰到大{{ A.name }}会怎么想？这就叫<b>数据偏差</b>。</li>
                    </ul>
                    <p class="muted">最好成绩：{{ best }} / 10{{ best >= 9 ? ' 🏅' : '' }}。用的例子越少还能认得准，说明你挑例子挑得好。</p>
                    <div class="btns">
                        <button type="button" class="go" @click="backToTrain">再训练一次</button>
                        <button type="button" class="ghost" @click="swapTheme">换一组：{{ THEMES[(theme + 1) % THEMES.length].map((x) => x.name).join(' vs ') }}</button>
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { labGameProgress, saveLabGame } from '@/api/lab';
import { celebrate } from '@/utils/celebrate';
import { TRAIN_PASS } from '@/utils/academy';

/**
 * 训练识别机器人：两个特征（大小、颜色）的平面上放例子，k 近邻（k=3）给整张图上色，再用 10 个新水果考试
 * 画面只在例子或考题变化时重画一次（不做持续动画）
 */
const props = defineProps<{ childId: number }>();
const emit = defineEmits<{ done: [string] }>();
const W = 420;
const H = 300;
const THEMES = [
    [
        { name: '苹果', icon: '🍎' },
        { name: '橙子', icon: '🍊' },
    ],
    [
        { name: '草莓', icon: '🍓' },
        { name: '柠檬', icon: '🍋' },
    ],
];
const theme = ref(0);
const A = computed(() => THEMES[theme.value][0]);
const B = computed(() => THEMES[theme.value][1]);
/** 真实规律（机器人不知道）：颜色偏红的是 A，偏橙的是 B，分界线随大小稍微倾斜 */
const truthOf = (x: number, y: number) => (y + (x - 0.5) * 0.25 < 0.5 ? 0 : 1);

const phase = ref<'train' | 'test' | 'think'>('train');
const label = ref<0 | 1>(0);
const points = ref<{ x: number; y: number; c: 0 | 1 }[]>([]);
const tests = ref<{ x: number; y: number; truth: 0 | 1; guess: 0 | 1; ok: boolean }[]>([]);
const best = ref(0);
const ready = computed(() => points.value.length >= 4 && points.value.some((p) => p.c === 0) && points.value.some((p) => p.c === 1));
const right = computed(() => tests.value.filter((t) => t.ok).length);

/** k 近邻：离得最近的 3 个例子投票 */
const predict = (x: number, y: number): 0 | 1 => {
    const near = points.value
        .map((p) => ({ c: p.c, d: (p.x - x) ** 2 + (p.y - y) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
    return near.filter((n) => n.c === 0).length >= near.length / 2 ? 0 : 1;
};

const canvasRef = ref<HTMLCanvasElement | null>(null);
const draw = () => {
    const ctx = canvasRef.value?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    // 背景：机器人眼里的规律（粗格子，变化时才画）
    if (ready.value) {
        const cw = W / 42;
        const ch = H / 30;
        for (let i = 0; i < 42; i++)
            for (let j = 0; j < 30; j++) {
                ctx.fillStyle = predict((i + 0.5) / 42, (j + 0.5) / 30) === 0 ? 'rgba(248,113,113,0.22)' : 'rgba(251,191,36,0.2)';
                ctx.fillRect(i * cw, j * ch, cw + 0.5, ch + 0.5);
            }
    }
    // 网格线
    ctx.strokeStyle = 'rgba(248,250,252,0.06)';
    for (let i = 1; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo((W * i) / 6, 0);
        ctx.lineTo((W * i) / 6, H);
        ctx.moveTo(0, (H * i) / 6);
        ctx.lineTo(W, (H * i) / 6);
        ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '20px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    for (const p of points.value) ctx.fillText(p.c === 0 ? A.value.icon : B.value.icon, p.x * W, p.y * H);
    for (const t of tests.value) {
        ctx.beginPath();
        ctx.arc(t.x * W, t.y * H, 11, 0, Math.PI * 2);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = t.ok ? '#34d399' : '#fb7185';
        ctx.stroke();
        ctx.font = '13px sans-serif';
        ctx.fillStyle = t.ok ? '#34d399' : '#fb7185';
        ctx.fillText(t.ok ? '✓' : '✗', t.x * W, t.y * H);
    }
};
watch([points, tests, theme], draw, { deep: true });
onMounted(draw);

const onClick = (e: MouseEvent) => {
    if (phase.value !== 'train') return;
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
    points.value = [...points.value, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, c: label.value }];
};
const undo = () => (points.value = points.value.slice(0, -1));
const startTest = () => {
    tests.value = Array.from({ length: 10 }, () => {
        const x = 0.08 + Math.random() * 0.84;
        const y = 0.08 + Math.random() * 0.84;
        const truth = truthOf(x, y);
        const guess = predict(x, y);
        return { x, y, truth, guess, ok: truth === guess };
    });
    phase.value = 'test';
    if (right.value > best.value) {
        best.value = right.value;
        saveLabGame({ child_id: props.childId, trainbot: { best: best.value, examples: points.value.length } }).catch(() => undefined);
    }
    if (right.value >= TRAIN_PASS) celebrate();
    emit('done', `训练机器人，考了 ${right.value}/10`);
};
const backToTrain = () => {
    tests.value = [];
    phase.value = 'train';
};
const swapTheme = () => {
    theme.value = (theme.value + 1) % THEMES.length;
    points.value = [];
    backToTrain();
};
labGameProgress(props.childId)
    .then((r) => (best.value = r.trainbot.best))
    .catch(() => undefined);
</script>

<style scoped>
.tb {
    --line: rgba(248, 250, 252, 0.1);
    display: grid;
    gap: 14px;
    color: #e2e8f0;
}
.steps {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 13px;
    color: #64748b;
}
.steps span.on {
    color: #38bdf8;
}
.steps i {
    font-style: normal;
}
.main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
    gap: 18px;
    align-items: start;
}
.plot-wrap {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr);
    gap: 6px;
}
.axis-y {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
    font-size: 12px;
    color: #64748b;
    text-align: center;
}
.plot {
    width: 100%;
    max-width: 560px;
    aspect-ratio: 420 / 300;
    border-radius: 14px;
    border: 1px solid rgba(56, 189, 248, 0.25);
    background: rgba(5, 7, 10, 0.75);
    cursor: crosshair;
}
.axis-x {
    grid-column: 2;
    text-align: center;
    font-size: 12px;
    color: #64748b;
}
.legend {
    grid-column: 2;
    display: flex;
    gap: 16px;
    font-size: 12px;
    color: #94a3b8;
}
.legend i {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    margin-right: 6px;
    vertical-align: -1px;
}
.legend .a {
    background: rgba(248, 113, 113, 0.5);
}
.legend .b {
    background: rgba(251, 191, 36, 0.5);
}
.side {
    display: grid;
    gap: 10px;
    font-size: 14px;
    line-height: 1.7;
}
h4 {
    margin: 0;
    font-size: 16px;
    color: #f8fafc;
}
p {
    margin: 0;
}
b {
    color: #f8fafc;
}
.muted {
    color: #64748b;
    font-size: 13px;
}
.pick {
    display: flex;
    gap: 8px;
}
.pick button,
.ghost {
    border: 1px solid var(--line);
    background: rgba(13, 17, 23, 0.8);
    color: #e2e8f0;
    border-radius: 10px;
    padding: 8px 14px;
    font: inherit;
    cursor: pointer;
}
.pick button.on {
    border-color: #38bdf8;
    background: rgba(56, 189, 248, 0.15);
    color: #f8fafc;
}
button:disabled {
    opacity: 0.45;
    cursor: default;
}
.btns {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.go {
    border: none;
    border-radius: 10px;
    padding: 8px 18px;
    background: linear-gradient(135deg, #38bdf8, #0ea5e9);
    color: #05070a;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 0 20px rgba(56, 189, 248, 0.35);
}
.pass {
    color: #34d399;
    font-weight: 600;
}
.score {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
}
.score b {
    font-size: 40px;
    color: #f59e0b;
}
.wrong,
.think {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
}
@media (max-width: 860px) {
    .main {
        grid-template-columns: 1fr;
    }
}
</style>
