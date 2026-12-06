<template>
    <!-- 点了家具 / 墙 / 地板 / 房子：在点的地方旁边弹出它能换的款式 -->
    <div class="picker" :style="box" @pointerdown.stop>
        <div class="head">
            <b>{{ head }}</b>
            <span class="mine">⭐ 我有 {{ points }} 分</span>
            <button class="x" aria-label="关闭" @click="$emit('close')">✕</button>
        </div>
        <small v-if="colors" class="sub">花样</small>
        <div class="list">
            <button v-for="o in options" :key="o.id" :class="['cell', { on: o.id === current, locked: o.unlock > points }]" @click="choose(o)">
                <span class="sw" :style="{ background: o.swatch }" />
                <span class="nm">{{ o.name }}</span>
                <span v-if="o.unlock > points" class="lock">🔒 {{ o.unlock }}</span>
            </button>
        </div>
        <!-- 墙纸、地板：花样之外还能换颜色 -->
        <template v-if="colors">
            <small class="sub">颜色</small>
            <div class="dots">
                <button :class="['dot', 'orig', { on: !colorNow }]" title="原来的颜色" @click="paint('')">原色</button>
                <button v-for="c in colors" :key="c.id" :class="['dot', { on: c.id === colorNow }]" :title="c.name" :style="{ background: c.id }" @click="paint(c.id)" />
            </div>
        </template>
        <div class="foot">
            <button v-if="moved" class="link" @click="$emit('unmove', slot!.id)">↩ 放回原处</button>
            <button v-if="theme" class="link" @click="confirmReset">🧹 全屋恢复默认</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { SLOT_MAP } from './catalog';
import { FLOOR_COLORS, FLOORS, HOUSES, WALL_COLORS, WALLS, styleIdOf, type Layout } from './layout';
import type { At, Pick } from './RoomScene';
import { message } from '@/utils/discrete';

/**
 * 换款式的小弹框：家具列出它的款式，墙 / 地板 / 房子列出墙纸、地板、外观。积分不够的锁着，点了提示还差多少
 */
type ThemeKey = 'wall' | 'floor' | 'house';
const props = defineProps<{ pick: Pick; at: At; layout: Layout; points: number }>();
const emit = defineEmits<{
    (e: 'style', slot: string, id: string): void;
    (e: 'change', kind: ThemeKey | 'wallColor' | 'floorColor', id: string): void;
    (e: 'unmove', slot: string): void;
    (e: 'reset'): void;
    (e: 'close'): void;
}>();

type Option = { id: string; name: string; unlock: number; swatch: string };
const THEMES: Record<ThemeKey, { name: string; list: Option[] }> = {
    wall: { name: '🎨 墙纸', list: WALLS },
    floor: { name: '🟫 地板', list: FLOORS },
    house: { name: '🏠 房子外观', list: HOUSES },
};
const slot = computed(() => (props.pick.kind === 'slot' ? SLOT_MAP[props.pick.id] : null));
const theme = computed(() => (props.pick.kind === 'wall' || props.pick.kind === 'floor' || props.pick.kind === 'house' ? props.pick.kind : null));
const head = computed(() => (slot.value ? `${slot.value.emoji} ${slot.value.name}` : theme.value ? THEMES[theme.value].name : ''));
const options = computed<Option[]>(() => (slot.value ? slot.value.styles : theme.value ? THEMES[theme.value].list : []));
const colors = computed(() => (theme.value === 'wall' ? WALL_COLORS : theme.value === 'floor' ? FLOOR_COLORS : null));
const colorNow = computed(() => (theme.value === 'wall' ? props.layout.wallColor : theme.value === 'floor' ? props.layout.floorColor : ''));
const moved = computed(() => !!slot.value && !!props.layout.pos?.[slot.value.id]);
function paint(c: string) {
    if (theme.value === 'wall') emit('change', 'wallColor', c);
    else if (theme.value === 'floor') emit('change', 'floorColor', c);
}
function confirmReset() {
    if (confirm('把书屋恢复成一开始的样子吗？所有款式、颜色和摆放位置都会换回默认。')) emit('reset');
}
const current = computed(() => (slot.value ? styleIdOf(props.layout, slot.value.id) : theme.value ? props.layout[theme.value] : ''));

/** 放在点的位置上方（点在屏幕上半部分就放下方），不出屏幕 */
const W = 340;
const box = computed(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(12, Math.min(vw - W - 12, props.at.x - W / 2));
    return props.at.y > vh * 0.45 ? { left: `${left}px`, bottom: `${Math.max(12, vh - props.at.y + 22)}px` } : { left: `${left}px`, top: `${props.at.y + 22}px` };
});

function choose(o: Option) {
    if (o.unlock > props.points) return message.info(`再攒 ${o.unlock - props.points} 个学习积分就能解锁「${o.name}」啦`);
    if (slot.value) emit('style', slot.value.id, o.id);
    else if (theme.value) emit('change', theme.value, o.id);
}
</script>

<style scoped>
.picker {
    position: fixed;
    z-index: 35;
    width: 340px;
    max-width: calc(100vw - 24px);
    padding: 10px 12px 12px;
    border-radius: 18px;
    background: var(--paper) var(--grain);
    box-shadow: 0 10px 30px rgba(70, 45, 20, 0.28);
    animation: pop 0.18s ease-out;
}
@keyframes pop {
    from {
        transform: scale(0.92);
        opacity: 0;
    }
}
.head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 17px;
}
.mine {
    margin-left: auto;
    margin-right: 6px;
    font-size: 13px;
    font-weight: 800;
    color: #b7791f;
}
.x {
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    font-size: 18px;
    color: var(--ink-2);
    cursor: pointer;
}
.list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.cell {
    position: relative;
    width: 72px;
    height: 84px;
    border: 3px solid transparent;
    border-radius: 14px;
    background: #fffdf6;
    box-shadow: 0 3px 0 var(--paper-edge);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
}
.cell.on {
    border-color: var(--red);
}
.cell.locked .sw {
    filter: grayscale(1) opacity(0.5);
}
.sw {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    box-shadow: inset 0 0 0 2px rgba(0, 0, 0, 0.06);
}
.nm {
    font-size: 12px;
    font-weight: 700;
    text-align: center;
    line-height: 1.2;
}
.sub {
    display: block;
    margin: 4px 0 6px;
    font-size: 12px;
    font-weight: 800;
    color: var(--ink-2);
}
.dots {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.dot {
    width: 34px;
    height: 34px;
    border: 3px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.12);
    cursor: pointer;
}
.dot.orig {
    width: auto;
    padding: 0 10px;
    border-radius: 999px;
    background: #fffdf6;
    font-size: 12px;
    font-weight: 800;
}
.dot.on {
    box-shadow: 0 0 0 3px var(--red);
}
.foot {
    display: flex;
    justify-content: flex-end;
    gap: 14px;
    margin-top: 8px;
}
.foot:empty {
    display: none;
}
.link {
    border: 0;
    background: transparent;
    font-size: 13px;
    font-weight: 800;
    color: var(--ink-2);
    cursor: pointer;
}
.lock {
    position: absolute;
    top: 3px;
    right: 3px;
    padding: 0 5px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 800;
    background: #2c3e66;
    color: #fff;
}
</style>
