<template>
    <!-- 学习助手的互动菜单：从 frontadmin/src/components/tutor/TutorWidget.vue 的菜单搬来（逻辑在 useHelper） -->
    <div class="helper-menu">
            <transition name="menu">
                <div v-if="menu" class="menu" role="menu" :aria-label="`和${tutor.config.name}互动`">
                    <template v-if="view === 'main'">
                        <div class="menu-head">
                            <b>{{ tutor.config.name }}</b>
                            <span class="lv">Lv.{{ lv.level }} {{ petTitle(lv.level) }}</span>
                            <span class="mood" :title="`心情：${MOODS[mood].label}`">{{ MOODS[mood].emoji }}</span>
                            <button type="button" class="mute" :aria-pressed="tutor.muted" :title="tutor.muted ? '打开声音' : '静音'" :aria-label="tutor.muted ? '打开声音' : '静音'" @click="toggleMute">{{ tutor.muted ? '🔇' : '🔊' }}</button>
                            <button type="button" class="close" aria-label="关闭" title="关闭" @click="menu = false">✕</button>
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
                            <button type="button" role="menuitem" :aria-pressed="followHome" @click="toggleFollowHome"><span>🏠</span>{{ followHome ? '跟我进屋 ✓' : '不进屋' }}</button>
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
                            <button type="button" class="close" aria-label="关闭" title="关闭" @click="menu = false">✕</button>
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
                            <button type="button" class="close" aria-label="关闭" title="关闭" @click="menu = false">✕</button>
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
                            <button type="button" class="close" aria-label="关闭" title="关闭" @click="menu = false">✕</button>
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
</template>

<script setup lang="ts">
import { OUTFIT_SLOTS } from '@/utils/pet';
import type { Helper } from './useHelper';

const props = defineProps<{ h: Helper }>();
const { tutor, pet, lv, mood, menu, view, rps, riddle, MOODS, RPS, petTitle, outfitsOf, toggleMute, openChat, feed, play, pat, follow, followHome, toggleFollowHome, wear, throwRps, openRiddle, nextRiddle, guess, tell } = props.h;
</script>

<style scoped>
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

/* 孩子端：菜单是一张固定在右下角的大卡片（iPad 上手指好点） */
.helper-menu .menu {
    background: var(--sb-surface);
    border: 2px solid var(--sb-primary-border);
    border-radius: 18px;
    padding: 12px 14px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
    display: grid;
    gap: 9px;
    color: var(--sb-text);
    touch-action: auto;
    position: static;
    width: min(380px, 92vw);
    transform: none;
    font-size: 16px;
}
.helper-menu .acts button {
    min-height: 64px;
}
.menu-enter-active,
.menu-leave-active {
    transition:
        opacity 0.2s,
        transform 0.25s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.menu-enter-from,
.menu-leave-to {
    opacity: 0;
    transform: translateY(12px) scale(0.95);
}
/* 孩子端：手指好点，按钮至少 44px */
.helper-menu .mute,
.helper-menu .back,
.helper-menu .close {
    width: 44px;
    height: 44px;
    flex: 0 0 auto;
    border: none;
    border-radius: 12px;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
}
.helper-menu .mute {
    margin-left: 6px;
}
/* 子页面里没有靠右的东西：关闭按钮自己靠右 */
.helper-menu .close:not(.mute + .close) {
    margin-left: auto;
}
.helper-menu .close {
    background: var(--sb-fill-2);
    color: var(--sb-text);
}
.helper-menu .menu-head b {
    font-size: 18px;
}
.helper-menu .item {
    width: 46px;
    height: 46px;
    font-size: 24px;
}
.helper-menu .picks button,
.helper-menu .options button,
.helper-menu .next {
    min-height: 48px;
    font-size: 18px;
}
</style>
