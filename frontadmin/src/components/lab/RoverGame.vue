<template>
    <div class="rover">
        <!-- 顶栏：关卡 / 设计工具 / 协作 -->
        <div class="top">
            <template v-if="mode === 'levels'">
                <div class="levels" role="tablist" aria-label="关卡">
                    <button
                        v-for="lv in LEVELS"
                        :key="lv.no"
                        type="button"
                        role="tab"
                        class="lv"
                        :class="{ on: level.no === lv.no, done: progress.levels.includes(lv.no), locked: !unlocked(lv.no) }"
                        :aria-selected="level.no === lv.no"
                        :disabled="!unlocked(lv.no)"
                        :title="unlocked(lv.no) ? `第 ${lv.no} 关` : `先通过第 ${lv.no - 1} 关`"
                        @click="pickLevel(lv)"
                    >
                        {{ progress.levels.includes(lv.no) ? '✓' : unlocked(lv.no) ? lv.no : '🔒' }}
                    </button>
                </div>
                <div class="mission">
                    <b>任务 {{ level.no }} · {{ level.title }}</b>
                    <span>{{ level.tip }}</span>
                </div>
            </template>
            <template v-else>
                <div class="tools" role="radiogroup" aria-label="设计工具">
                    <button v-for="t in TOOLS" :key="t.key" type="button" role="radio" class="tool" :class="{ on: tool === t.key }" :aria-checked="tool === t.key" :disabled="running" @click="tool = t.key">{{ t.icon }} {{ t.label }}</button>
                </div>
                <div class="room">
                    <template v-if="room">
                        <span class="code">{{ props.room ? '队伍' : '房间' }} <b>{{ room.code.split('-')[0] }}</b></span>
                        <span v-for="p in peers" :key="p.id" class="peer" :title="p.doing ? `${p.name}：${p.doing}` : p.name">{{ p.avatar }} {{ p.name }}<i v-if="p.doing">{{ p.doing }}</i></span>
                        <span v-if="!peers.length" class="muted">等伙伴进来…（在另一个窗口打开这里，输入房间号）</span>
                        <button v-if="!props.room" type="button" class="ghost" @click="leaveRoom">离开</button>
                    </template>
                    <template v-else>
                        <button type="button" class="ghost" @click="openRoom">👥 开房间一起设计</button>
                        <input v-model="joinCode" class="join" maxlength="4" placeholder="房间号" aria-label="房间号" @keydown.enter="enterRoom" />
                        <button type="button" class="ghost" :disabled="joinCode.trim().length !== 4" @click="enterRoom">加入</button>
                    </template>
                </div>
            </template>
        </div>

        <div class="main">
            <!-- 地图 -->
            <div class="board-wrap">
                <div class="board" :style="{ gridTemplateColumns: `repeat(${map.w}, 1fr)` }" role="grid" :aria-label="`火星地图 ${map.w}×${map.h}`">
                    <button
                        v-for="c in cells"
                        :key="c.k"
                        type="button"
                        class="cell"
                        :class="{ rock: c.rock, star: c.star && !got.includes(c.k), got: got.includes(c.k), trail: trail.has(c.k), editable: mode === 'studio' && !running }"
                        :aria-label="c.label"
                        :tabindex="mode === 'studio' ? 0 : -1"
                        @click="paint(c.x, c.y)"
                    >
                        <span v-if="c.rock">🪨</span>
                        <span v-else-if="c.star && !got.includes(c.k)">⭐</span>
                        <span v-else-if="got.includes(c.k)" class="got-mark">✓</span>
                    </button>
                    <div class="bot" :class="{ crash: !!crash }" :style="botStyle" aria-hidden="true">🛰️</div>
                </div>
                <div class="status" :class="statusClass" role="status">{{ statusText }}</div>
            </div>

            <!-- 程序 -->
            <div class="code-panel">
                <div class="palette">
                    <button type="button" class="blk F" :disabled="running" @click="add('F')">↑ 前进</button>
                    <button type="button" class="blk L" :disabled="running" @click="add('L')">↺ 左转</button>
                    <button type="button" class="blk R" :disabled="running" @click="add('R')">↻ 右转</button>
                    <button type="button" class="blk loop" :disabled="running" @click="addLoop">🔁 重复</button>
                </div>
                <div class="prog" :class="{ over: overLimit }">
                    <div class="prog-head">
                        <span>程序</span>
                        <span v-if="mode === 'levels'" class="count" :class="{ over: overLimit }">{{ blocks }} / {{ level.maxBlocks }} 块</span>
                        <span v-else class="count">{{ blocks }} 块</span>
                    </div>
                    <ol class="lines">
                        <li v-for="b in program" :key="b.id" :class="{ on: activeIds.has(b.id), sel: selLoop === b.id }">
                            <template v-if="b.op === 'loop'">
                                <div class="loop-head" @click="selLoop = selLoop === b.id ? '' : b.id">
                                    🔁 重复
                                    <button type="button" class="n" :disabled="running" aria-label="少一次" @click.stop="b.n = Math.max(2, b.n - 1); changed('改了重复次数')">−</button>
                                    <b>{{ b.n }}</b>
                                    <button type="button" class="n" :disabled="running" aria-label="多一次" @click.stop="b.n = Math.min(9, b.n + 1); changed('改了重复次数')">＋</button>
                                    次
                                    <button type="button" class="x" :disabled="running" aria-label="删掉" @click.stop="remove(b.id)">✕</button>
                                </div>
                                <ol class="body">
                                    <li v-for="c in b.body" :key="c.id" :class="['blk-line', c.op, { on: activeIds.has(c.id) }]">
                                        {{ OPLINE[c.op] }}
                                        <button type="button" class="x" :disabled="running" aria-label="删掉" @click="remove(c.id)">✕</button>
                                    </li>
                                    <li v-if="!b.body.length" class="hint">{{ selLoop === b.id ? '点上面的指令放进来' : '点这里，再点指令放进来' }}</li>
                                </ol>
                            </template>
                            <div v-else :class="['blk-line', b.op]">
                                {{ OPLINE[b.op] }}
                                <button type="button" class="x" :disabled="running" aria-label="删掉" @click="remove(b.id)">✕</button>
                            </div>
                        </li>
                        <li v-if="!program.length" class="hint">点上面的指令，拼出火星车要走的路</li>
                    </ol>
                </div>
                <div class="run-row">
                    <button type="button" class="go" :disabled="running || !program.length" @click="run">▶ 运行</button>
                    <button type="button" class="ghost" :disabled="!running && !steps.length" @click="reset">⟲ 复位</button>
                    <button type="button" class="ghost" :disabled="running || !program.length" @click="clearProg">清空</button>
                    <button v-if="mode === 'studio'" type="button" class="ghost" :disabled="running" @click="saveDesign">💾 存为我的关卡</button>
                </div>
                <div v-if="mode === 'studio' && progress.designs.length" class="designs">
                    <span class="muted">我的关卡：</span>
                    <button v-for="d in progress.designs" :key="d.id" type="button" class="ghost sm" :disabled="running" @click="loadDesign(d)">{{ d.name }}</button>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, toRaw, watch } from 'vue';
import { useMessage } from 'naive-ui';
import { LEVELS, countBlocks, key, simulate, uid, type Block, type Dir, type Level, type Op, type RoverMap, type Step } from '@/utils/rover';
import { joinRoom, newRoomCode, type Peer, type Room } from '@/utils/collab';
import { labGameProgress, saveLabGame, type RoverProgress } from '@/api/lab';
import { celebrate } from '@/utils/celebrate';

/**
 * 火星车：levels 指令编程闯关（人工智能与编程）/ studio 设计沙盒（机器人与设计，可开房间实时协作）
 * 只有在“运行”的时候一步一步动（每步 0.4 秒），平时不刷新画面
 */
const props = defineProps<{ mode: 'levels' | 'studio'; childId: number; me: { name: string; avatar: string }; /** 从知识星点进来的第几关 */ startLevel?: number; /** 组队挑战时自动进入队伍的房间 */ room?: string }>();
const emit = defineEmits<{ done: [string] }>();
const message = useMessage();
const OPLINE: Record<Op, string> = { F: '↑ 前进', L: '↺ 左转', R: '↻ 右转' };
const TOOLS = [
    { key: 'rock', icon: '🪨', label: '岩石' },
    { key: 'star', icon: '⭐', label: '样本' },
    { key: 'start', icon: '🛰️', label: '起点（再点转向）' },
    { key: 'erase', icon: '🧽', label: '擦除' },
] as const;

const progress = reactive<RoverProgress>({ levels: [], designs: [] });
/** 关卡按顺序开：上一关通过了才能玩这一关 */
// 关卡都能选：先后顺序由星辰学院的知识星图控制
const unlocked = (no: number) => no >= 1;
labGameProgress(props.childId)
    .then((r) => {
        Object.assign(progress, r.rover);
        if (props.mode !== 'levels') return;
        // 从任务路线点进来就到那一关，不然停在第一个没过的关
        const want = props.startLevel && unlocked(props.startLevel) ? props.startLevel : (LEVELS.find((l) => !progress.levels.includes(l.no) && unlocked(l.no))?.no ?? 1);
        pickLevel(LEVELS[want - 1]);
    })
    .catch(() => undefined);
watch(
    () => props.startLevel,
    (n) => n && unlocked(n) && pickLevel(LEVELS[n - 1]),
);

const level = ref<Level>(LEVELS[0]);
const blankStudio = (): RoverMap => ({ w: 8, h: 8, start: { x: 0, y: 7, dir: 1 }, rocks: [], stars: [] });
const map = ref<RoverMap>(props.mode === 'levels' ? structuredClone(LEVELS[0].map) : blankStudio());
const program = ref<Block[]>([]);
const selLoop = ref('');
const tool = ref<(typeof TOOLS)[number]['key']>('rock');

// ---------------------------------------------------------------- 编程
const blocks = computed(() => countBlocks(program.value));
const overLimit = computed(() => props.mode === 'levels' && blocks.value > level.value.maxBlocks);
const add = (op: Op) => {
    const loop = program.value.find((b) => b.id === selLoop.value);
    if (loop && loop.op === 'loop') loop.body.push({ id: uid(), op });
    else program.value.push({ id: uid(), op });
    changed(`加了“${OPLINE[op]}”`);
};
const addLoop = () => {
    const b: Block = { id: uid(), op: 'loop', n: 3, body: [] };
    program.value.push(b);
    selLoop.value = b.id;
    changed('加了“重复”');
};
const remove = (id: string) => {
    program.value = program.value.filter((b) => b.id !== id).map((b) => (b.op === 'loop' ? { ...b, body: b.body.filter((c) => c.id !== id) } : b));
    if (selLoop.value === id) selLoop.value = '';
    changed('删了一块');
};
const clearProg = () => {
    program.value = [];
    selLoop.value = '';
    reset();
    changed('清空了程序');
};

// ---------------------------------------------------------------- 地图
const cells = computed(() => {
    const out: { x: number; y: number; k: string; rock: boolean; star: boolean; label: string }[] = [];
    for (let y = 0; y < map.value.h; y++)
        for (let x = 0; x < map.value.w; x++) {
            const k = key(x, y);
            const rock = map.value.rocks.includes(k);
            const star = map.value.stars.includes(k);
            out.push({ x, y, k, rock, star, label: `第 ${y + 1} 行第 ${x + 1} 列${rock ? '，岩石' : star ? '，样本' : ''}` });
        }
    return out;
});
const paint = (x: number, y: number) => {
    if (props.mode !== 'studio' || running.value) return;
    const k = key(x, y);
    const m = map.value;
    const s = m.start;
    if (tool.value === 'start') {
        if (s.x === x && s.y === y) s.dir = ((s.dir + 1) % 4) as Dir;
        else Object.assign(s, { x, y });
        m.rocks = m.rocks.filter((r) => r !== k);
    } else if (s.x === x && s.y === y) return;
    else if (tool.value === 'rock') {
        m.rocks = m.rocks.includes(k) ? m.rocks.filter((r) => r !== k) : [...m.rocks, k];
        m.stars = m.stars.filter((r) => r !== k);
    } else if (tool.value === 'star') {
        m.stars = m.stars.includes(k) ? m.stars.filter((r) => r !== k) : [...m.stars, k];
        m.rocks = m.rocks.filter((r) => r !== k);
    } else {
        m.rocks = m.rocks.filter((r) => r !== k);
        m.stars = m.stars.filter((r) => r !== k);
    }
    reset();
    changed(tool.value === 'start' ? '挪了起点' : tool.value === 'erase' ? '擦掉了一格' : `放了${tool.value === 'rock' ? '岩石' : '样本'}`);
};

// ---------------------------------------------------------------- 运行
const running = ref(false);
const steps = ref<Step[]>([]);
const at = ref(-1);
let timer = 0;
const cur = computed(() => (at.value >= 0 ? steps.value[at.value] : null));
const pos = computed(() => cur.value ?? { ...map.value.start, got: map.value.stars.includes(key(map.value.start.x, map.value.start.y)) ? [key(map.value.start.x, map.value.start.y)] : [], crash: '' as const });
const got = computed(() => pos.value.got);
const crash = computed(() => cur.value?.crash ?? '');
const trail = computed(() => new Set(steps.value.slice(0, at.value + 1).map((s) => key(s.x, s.y))));
const botStyle = computed(() => ({ left: `calc(${(pos.value.x + 0.5) * (100 / map.value.w)}% )`, top: `calc(${(pos.value.y + 0.5) * (100 / map.value.h)}% )`, transform: `translate(-50%, -50%) rotate(${pos.value.dir * 90 - 45}deg)` }));
/** 程序里正在执行的那一块（循环里的也高亮） */
const activeIds = computed(() => {
    const s = cur.value;
    if (!s || !running.value) return new Set<string>();
    let i = s.i;
    for (const b of program.value) {
        const len = b.op === 'loop' ? b.n * b.body.length : 1;
        if (i < len) return new Set(b.op === 'loop' && b.body.length ? [b.id, b.body[i % b.body.length].id] : [b.id]);
        i -= len;
    }
    return new Set<string>();
});
const run = () => {
    if (props.mode === 'levels' && overLimit.value) return message.warning(`这一关最多用 ${level.value.maxBlocks} 块，试试用“重复”把一样的部分合起来`);
    steps.value = simulate(map.value, program.value);
    at.value = -1;
    running.value = true;
    const tick = () => {
        if (at.value >= steps.value.length - 1) return finish();
        at.value++;
        if (cur.value?.crash) return finish();
        timer = window.setTimeout(tick, 400);
    };
    timer = window.setTimeout(tick, 250);
};
const allGot = computed(() => map.value.stars.length > 0 && map.value.stars.every((k) => got.value.includes(k)));
const finish = () => {
    running.value = false;
    if (crash.value || !allGot.value) return;
    if (props.mode === 'levels') {
        celebrate();
        if (!progress.levels.includes(level.value.no)) {
            progress.levels = [...progress.levels, level.value.no];
            saveLabGame({ child_id: props.childId, rover: { ...progress } }).catch(() => undefined);
            emit('done', `通过了任务 ${level.value.no}`);
        }
    } else celebrate('confetti');
};
const reset = () => {
    window.clearTimeout(timer);
    running.value = false;
    steps.value = [];
    at.value = -1;
};
const statusText = computed(() => {
    if (running.value) return `执行第 ${(cur.value?.i ?? -1) + 1} 步…`;
    if (crash.value === 'rock') return `💥 第 ${(cur.value?.i ?? 0) + 1} 步撞到岩石了。看看是哪一步，改一改再来`;
    if (crash.value === 'edge') return `💥 第 ${(cur.value?.i ?? 0) + 1} 步开出地图了。改一改再来`;
    if (steps.value.length && allGot.value) return props.mode === 'levels' ? `🎉 样本全部采集！用了 ${blocks.value} 块${blocks.value <= level.value.maxBlocks ? '' : ''}` : '🎉 跑通了你设计的路线！';
    if (steps.value.length) return `还差 ${map.value.stars.length - got.value.length} 个样本没采到，再想想路线`;
    if (props.mode === 'studio' && !map.value.stars.length) return '先用 ⭐ 放几个样本，再写程序去采集';
    return `采集全部 ${map.value.stars.length} 个样本`;
});
const statusClass = computed(() => (crash.value ? 'bad' : steps.value.length && allGot.value && !running.value ? 'good' : ''));

const pickLevel = (lv: Level) => {
    reset();
    level.value = lv;
    map.value = structuredClone(lv.map);
    program.value = [];
    selLoop.value = '';
};

// ---------------------------------------------------------------- 我的关卡
const saveDesign = () => {
    if (!map.value.stars.length) return message.warning('先放至少一个样本');
    const name = `关卡 ${progress.designs.length + 1}`;
    // 刚刚用这段程序跑通了：这个关卡算“设计并跑通”
    const passed = !running.value && steps.value.length > 0 && allGot.value && !crash.value;
    progress.designs = [...progress.designs, { id: uid(), name, map: structuredClone(toRaw(map.value)), program: structuredClone(toRaw(program.value)), passed }].slice(-8);
    saveLabGame({ child_id: props.childId, rover: { ...progress } }).catch(() => undefined);
    message.success(passed ? `存好了：${name}（已经跑通，这一步完成了）` : `存好了：${name}。还没跑通——写程序跑通以后再存一次，才算完成`);
    emit('done', '设计了一个关卡');
};
const loadDesign = (d: RoverProgress['designs'][number]) => {
    reset();
    map.value = structuredClone(toRaw(d.map));
    program.value = structuredClone(toRaw(d.program));
    changed(`打开了${d.name}`);
};

// ---------------------------------------------------------------- 实时协作
type Shared = { map: RoverMap; program: Block[] };
const room = ref<Room<Shared> | null>(null);
const peers = ref<Peer[]>([]);
const joinCode = ref('');
let applying = false;
const connect = (code: string) => {
    room.value?.leave();
    room.value = joinRoom<Shared>(code, props.me, {
        peers: (list) => (peers.value = list),
        state: (s) => {
            if (running.value) return;
            applying = true;
            map.value = s.map;
            program.value = s.program;
            reset();
            queueMicrotask(() => (applying = false));
        },
    });
    // 进房间先把自己的地图给大家（后到的人会收到先到的人的改动）
    room.value.send({ map: map.value, program: program.value }, '进了房间');
};
const openRoom = () => connect(newRoomCode());
// 星辰学院组队挑战：直接进队伍的房间（加后缀，和队伍本身的消息分开）
if (props.room) connect(`${props.room}-S`);
const enterRoom = () => {
    const c = joinCode.value.trim().toUpperCase();
    if (c.length === 4) connect(c);
};
const leaveRoom = () => {
    room.value?.leave();
    room.value = null;
    peers.value = [];
};
function changed(what: string) {
    if (applying || !room.value) return;
    room.value.send({ map: map.value, program: program.value }, what);
}
watch(
    () => props.mode,
    () => {
        reset();
        leaveRoom();
        map.value = props.mode === 'levels' ? structuredClone(level.value.map) : blankStudio();
        program.value = [];
    },
);
onBeforeUnmount(() => {
    window.clearTimeout(timer);
    leaveRoom();
});
</script>

<style scoped>
.rover {
    --line: rgba(248, 250, 252, 0.1);
    display: grid;
    gap: 14px;
    color: #e2e8f0;
}
.top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
}
.levels {
    display: flex;
    gap: 6px;
}
.lv {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: rgba(13, 17, 23, 0.8);
    color: #94a3b8;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    cursor: pointer;
}
.lv.locked {
    opacity: 0.4;
    cursor: not-allowed;
}
.lv.done {
    color: #34d399;
    border-color: rgba(52, 211, 153, 0.4);
}
.lv.on {
    border-color: #38bdf8;
    color: #f8fafc;
    box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.2);
}
.mission {
    display: grid;
    gap: 2px;
    font-size: 14px;
    color: #94a3b8;
}
.mission b {
    color: #f8fafc;
    font-size: 15px;
}
.tools,
.room {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.tool,
.ghost {
    border: 1px solid var(--line);
    background: rgba(13, 17, 23, 0.8);
    color: #e2e8f0;
    border-radius: 10px;
    padding: 6px 12px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.tool.on {
    border-color: #a78bfa;
    background: rgba(167, 139, 250, 0.15);
}
.ghost:hover:not(:disabled),
.tool:hover:not(:disabled) {
    border-color: rgba(56, 189, 248, 0.5);
}
button:disabled {
    opacity: 0.45;
    cursor: default;
}
.ghost.sm {
    padding: 3px 10px;
}
.code {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 13px;
    color: #94a3b8;
}
.code b {
    color: #f59e0b;
    letter-spacing: 0.15em;
}
.peer {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.12);
    color: #a7f3d0;
    font-size: 13px;
}
.peer i {
    font-style: normal;
    font-size: 12px;
    color: #94a3b8;
}
.join {
    width: 72px;
    border: 1px solid var(--line);
    background: rgba(5, 7, 10, 0.8);
    color: #f8fafc;
    border-radius: 10px;
    padding: 6px 10px;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    text-transform: uppercase;
    letter-spacing: 0.15em;
}
.muted {
    color: #64748b;
    font-size: 13px;
}
.main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
    gap: 18px;
    align-items: start;
}
.board-wrap {
    display: grid;
    gap: 10px;
}
.board {
    position: relative;
    display: grid;
    gap: 3px;
    padding: 10px;
    border-radius: 16px;
    background:
        radial-gradient(circle at 30% 20%, rgba(245, 158, 11, 0.12), transparent 60%),
        linear-gradient(160deg, #2a1608, #120a05);
    border: 1px solid rgba(245, 158, 11, 0.25);
    max-width: 560px;
    width: 100%;
    aspect-ratio: 1;
}
.cell {
    position: relative;
    border: none;
    border-radius: 6px;
    background: rgba(194, 120, 60, 0.18);
    display: grid;
    place-items: center;
    font-size: clamp(14px, 3.4vw, 26px);
    padding: 0;
    cursor: default;
}
.cell.editable {
    cursor: pointer;
}
.cell.editable:hover {
    outline: 2px solid rgba(167, 139, 250, 0.6);
}
.cell.trail {
    background: rgba(56, 189, 248, 0.22);
}
.cell.star span {
    filter: drop-shadow(0 0 6px rgba(245, 158, 11, 0.8));
}
.got-mark {
    color: #34d399;
    font-size: 0.7em;
    font-weight: 700;
}
.bot {
    position: absolute;
    font-size: clamp(18px, 4.2vw, 32px);
    transition:
        left 0.35s ease,
        top 0.35s ease,
        transform 0.3s ease;
    pointer-events: none;
    filter: drop-shadow(0 0 8px rgba(56, 189, 248, 0.7));
}
.bot.crash {
    animation: shake 0.4s;
}
@keyframes shake {
    25% {
        margin-left: -4px;
    }
    75% {
        margin-left: 4px;
    }
}
.status {
    font-size: 14px;
    color: #94a3b8;
    min-height: 22px;
}
.status.good {
    color: #34d399;
}
.status.bad {
    color: #fb7185;
}
.code-panel {
    display: grid;
    gap: 10px;
}
.palette {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
}
.blk {
    border: none;
    border-radius: 10px;
    padding: 9px 10px;
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    color: #05070a;
    cursor: pointer;
}
.blk.F,
.blk-line.F {
    background: #38bdf8;
}
.blk.L,
.blk-line.L {
    background: #f59e0b;
}
.blk.R,
.blk-line.R {
    background: #fbbf24;
}
.blk.loop {
    background: #a78bfa;
}
.prog {
    border: 1px solid var(--line);
    border-radius: 14px;
    background: rgba(5, 7, 10, 0.75);
    padding: 10px;
    min-height: 220px;
    max-height: 380px;
    overflow: auto;
}
.prog.over {
    border-color: rgba(251, 113, 133, 0.6);
}
.prog-head {
    display: flex;
    justify-content: space-between;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 12px;
    color: #64748b;
    margin-bottom: 8px;
}
.count.over {
    color: #fb7185;
}
.lines,
.body {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
}
.body {
    margin: 4px 0 2px 14px;
    padding-left: 10px;
    border-left: 3px solid #a78bfa;
}
.blk-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-radius: 8px;
    padding: 5px 8px;
    color: #05070a;
    font-size: 13px;
    font-weight: 600;
}
.lines li.on > .blk-line,
.blk-line.on {
    box-shadow: 0 0 0 3px #f8fafc;
}
.loop-head {
    display: flex;
    align-items: center;
    gap: 6px;
    border-radius: 8px;
    padding: 5px 8px;
    background: rgba(167, 139, 250, 0.2);
    color: #ede9fe;
    font-size: 13px;
    cursor: pointer;
}
li.sel > .loop-head {
    box-shadow: 0 0 0 2px #a78bfa;
}
li.on > .loop-head {
    background: rgba(167, 139, 250, 0.45);
}
.loop-head b {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
}
.n,
.x {
    border: none;
    background: rgba(5, 7, 10, 0.25);
    color: inherit;
    border-radius: 6px;
    width: 22px;
    height: 22px;
    cursor: pointer;
    font-size: 12px;
}
.x {
    margin-left: auto;
}
.hint {
    color: #64748b;
    font-size: 12px;
    padding: 4px 2px;
}
.run-row,
.designs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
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
@media (max-width: 860px) {
    .main {
        grid-template-columns: 1fr;
    }
}
@media (prefers-reduced-motion: reduce) {
    .bot {
        transition: none;
    }
    .bot.crash {
        animation: none;
    }
}
</style>
