<template>
    <div class="decor">
        <div class="drawer">
            <div class="tabs">
                <button v-for="t in TABS" :key="t.id" :class="['tab', { on: tab === t.id }]" @click="tab = t.id">{{ t.name }}</button>
                <span class="pts">⭐ {{ points }} 积分</span>
                <button class="done paper-btn primary" @click="$emit('done')">完成</button>
            </div>

            <div class="list">
                <!-- 家具：先在房间里点一件，这里换它的款式 -->
                <template v-if="tab === 'slot'">
                    <template v-if="slot">
                        <span class="sel">{{ slot.emoji }} {{ slot.name }}</span>
                        <button v-for="s in slot.styles" :key="s.id" :class="['cell', { on: styleIdOf(layout, slot.id) === s.id, locked: s.unlock > points }]" @click="tryStyle(s)">
                            <span class="sw" :style="{ background: s.swatch }" />
                            <span class="nm">{{ s.name }}</span>
                            <span v-if="s.unlock > points" class="lock">🔒 {{ s.unlock }}</span>
                        </button>
                    </template>
                    <div v-else class="empty">👆 在书屋里点一件家具，就能给它换个样子</div>
                </template>
                <template v-else-if="tab === 'light'">
                    <button v-for="l in LIGHTS" :key="l.id" :class="['cell', { on: layout.light === l.id }]" @click="$emit('change', 'light', l.id)">
                        <span class="em">{{ l.emoji }}</span>
                        <span class="nm">{{ l.name }}</span>
                    </button>
                    <button class="cell" @click="confirmReset">
                        <span class="em">🧹</span>
                        <span class="nm">恢复默认</span>
                    </button>
                </template>
                <template v-else>
                    <button v-for="t in themes" :key="t.id" :class="['cell', { on: layout[tab] === t.id, locked: t.unlock > points }]" @click="tryTheme(t)">
                        <span class="sw" :style="{ background: t.swatch }" />
                        <span class="nm">{{ t.name }}</span>
                        <span v-if="t.unlock > points" class="lock">🔒 {{ t.unlock }}</span>
                    </button>
                </template>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SLOT_MAP, type StyleDef } from './catalog';
import { FLOORS, HOUSES, LIGHTS, WALLS, YARDS, styleIdOf, type Layout } from './layout';
import type { Pick } from './RoomScene';
import { message } from '@/utils/discrete';

/**
 * 装扮抽屉：只换款式，不挪位置、不增删。
 *   家具：在房间里点一件（selected），这里列出它的款式；墙纸、地板、房子、院子、灯光各一页。积分不够的款式锁着
 */

type ThemeKey = 'wall' | 'floor' | 'house' | 'yard';
const props = defineProps<{ layout: Layout; selected: Pick | null; points: number }>();
const emit = defineEmits<{
    (e: 'style', slot: string, id: string): void;
    (e: 'change', kind: ThemeKey | 'light', id: string): void;
    (e: 'done'): void;
    (e: 'reset'): void;
}>();

const TABS = [
    { id: 'slot', name: '🪑 家具' },
    { id: 'wall', name: '🎨 墙纸' },
    { id: 'floor', name: '🟫 地板' },
    { id: 'house', name: '🏠 房子' },
    { id: 'yard', name: '🌳 院子' },
    { id: 'light', name: '💡 灯光' },
] as const;
const tab = ref<(typeof TABS)[number]['id']>('slot');

const slot = computed(() => (props.selected?.kind === 'slot' ? SLOT_MAP[props.selected.id] : null));
const LISTS: Record<ThemeKey, { id: string; name: string; unlock: number; swatch: string }[]> = { wall: WALLS, floor: FLOORS, house: HOUSES, yard: YARDS };
const themes = computed(() => (tab.value === 'slot' || tab.value === 'light' ? [] : LISTS[tab.value]));

// 在房间里点了什么，就翻到对应那一页
watch(
    () => props.selected,
    (p) => {
        if (!p || p.kind === 'pet') return;
        tab.value = p.kind === 'slot' ? 'slot' : p.kind;
    },
);

const locked = (name: string, unlock: number) => message.info(`再攒 ${unlock - props.points} 个学习积分就能解锁「${name}」啦`);
function tryStyle(s: StyleDef) {
    if (!slot.value) return;
    if (s.unlock > props.points) return locked(s.name, s.unlock);
    emit('style', slot.value.id, s.id);
}
function tryTheme(t: { id: string; name: string; unlock: number }) {
    if (tab.value === 'slot' || tab.value === 'light') return;
    if (t.unlock > props.points) return locked(t.name, t.unlock);
    emit('change', tab.value, t.id);
}
function confirmReset() {
    if (confirm('把书屋恢复成一开始的样子吗？所有款式都会换回默认。')) emit('reset');
}
</script>

<style scoped>
.decor {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    pointer-events: none;
}

.sel {
    flex: 0 0 auto;
    align-self: center;
    margin-right: 4px;
    font-size: 17px;
    font-weight: 800;
    writing-mode: horizontal-tb;
}
.empty {
    height: 100px;
    display: flex;
    align-items: center;
    padding: 0 12px;
    font-size: 17px;
    font-weight: 700;
    color: var(--ink-2);
}

.drawer {
    pointer-events: auto;
    width: min(980px, 100vw);
    padding: 10px 14px max(12px, env(safe-area-inset-bottom));
    border-radius: 22px 22px 0 0;
    background: var(--paper) var(--grain);
    box-shadow: 0 -8px 26px rgba(70, 45, 20, 0.2);
}
.tabs {
    overflow-x: auto;
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
}
.tab {
    height: 40px;
    padding: 0 14px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    font-size: 16px;
    font-weight: 800;
    color: var(--ink-2);
    cursor: pointer;
}
.tab.on {
    background: #fff;
    color: var(--ink);
    box-shadow: 0 2px 0 var(--paper-edge);
}
.pts {
    margin-left: auto;
    font-weight: 800;
    color: #b7791f;
}
.done {
    height: 40px;
    padding: 0 22px;
}
.list {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding: 2px 2px 6px;
    -webkit-overflow-scrolling: touch;
}
.cell {
    position: relative;
    flex: 0 0 auto;
    width: 92px;
    height: 100px;
    border: 3px solid transparent;
    border-radius: 16px;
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
.cell.locked .em,
.cell.locked .sw {
    filter: grayscale(1) opacity(0.5);
}
.em {
    font-size: 38px;
    line-height: 1;
}
.sw {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    box-shadow: inset 0 0 0 2px rgba(0, 0, 0, 0.06);
}
.nm {
    font-size: 14px;
    font-weight: 700;
}
.lock,
.have {
    position: absolute;
    top: 4px;
    right: 4px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 800;
    background: #2c3e66;
    color: #fff;
}
.have {
    background: #5bb36a;
}
</style>
