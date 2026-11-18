<template>
    <div class="pet" :class="[`k-${kind}`, action ? `a-${action}` : '', { walking, held, petted }, walking ? `to-${dir}` : '']" :style="{ '--u': `${size / 64}px` }">
        <span class="shadow" />
        <span v-if="TAILED.includes(kind)" class="tail" />
        <span class="foot l" />
        <span class="foot r" />
        <span class="body"><span class="belly" /></span>
        <span class="arm l" />
        <span class="arm r" />
        <span v-if="worn.neck" class="acc neck" aria-hidden="true">{{ worn.neck }}</span>
        <div class="head">
            <TutorAvatar :avatar="avatar" :url="url" :size="size" :mood="mood" :look="look" :expr="expr" />
            <span class="blush l" />
            <span class="blush r" />
            <span v-if="worn.glasses" class="acc glasses" aria-hidden="true">{{ worn.glasses }}</span>
            <span v-if="worn.hat" class="acc hat" aria-hidden="true">{{ worn.hat }}</span>
        </div>
        <span v-if="worn.hand" class="acc hand" :class="{ float: worn.hand === '🎈' }" aria-hidden="true">{{ worn.hand }}</span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import TutorAvatar from './TutorAvatar.vue';
import { AVATAR_KINDS } from '@/store/tutor';
import { OUTFITS, type OutfitSlot } from '@/utils/pet';

/**
 * 学习助手的全身形象：大头 + 小身体 + 手脚（狐狸有尾巴），头部复用 TutorAvatar
 *   walking 走路（脚交替、身体摇摆）、held 被拎起来（手举高、脚悬空晃）、petted 被摸头（脸红）
 *   action：挥手、指、吃东西等需要手脚配合的动作
 */
const props = withDefaults(
    defineProps<{
        avatar?: string;
        url?: string;
        /** 头的大小，整体为 84/64 × 104/64 倍 */
        size?: number;
        mood?: 'proud' | 'happy' | 'calm' | 'worried' | 'sleepy' | '';
        look?: { x: number; y: number };
        walking?: boolean;
        dir?: 'left' | 'right';
        held?: boolean;
        petted?: boolean;
        action?: string;
        expr?: 'laugh' | 'love' | 'dizzy' | '';
        /** 穿戴的装扮：每个位置一件（OUTFITS 里的 key） */
        outfit?: Partial<Record<OutfitSlot, string>>;
    }>(),
    { avatar: 'owl', url: '', size: 64, mood: '', look: () => ({ x: 0, y: 0 }), walking: false, dir: 'right', held: false, petted: false, action: '', expr: '', outfit: () => ({}) },
);
const kind = computed(() => (AVATAR_KINDS.includes(props.avatar) ? props.avatar : 'owl'));
const TAILED = ['fox', 'cat', 'rabbit', 'dino'];
const worn = computed(() => {
    const out: Partial<Record<OutfitSlot, string>> = {};
    (Object.keys(props.outfit) as OutfitSlot[]).forEach((slot) => {
        const item = OUTFITS.find((o) => o.slot === slot && o.key === props.outfit[slot]);
        if (item) out[slot] = item.emoji;
    });
    return out;
});
</script>

<style scoped>
.pet {
    --c-body: #a8714d;
    --c-belly: #f3d9b1;
    --c-limb: #8d5a3b;
    --c-foot: #f5a524;
    position: relative;
    width: calc(var(--u) * 84);
    height: calc(var(--u) * 104);
    pointer-events: none;
}
.k-robot {
    --c-body: #748ffc;
    --c-belly: #dbe4ff;
    --c-limb: #5c7cfa;
    --c-foot: #4c6ef5;
}
.k-panda {
    --c-body: #fff;
    --c-belly: #fff;
    --c-limb: #2b2b2b;
    --c-foot: #2b2b2b;
}
.k-fox {
    --c-body: #fd7e14;
    --c-belly: #fff4e6;
    --c-limb: #f76707;
    --c-foot: #7a4419;
}
.k-cat {
    --c-body: #f4a259;
    --c-belly: #fff4e6;
    --c-limb: #e8893c;
    --c-foot: #fff4e6;
}
.k-rabbit {
    --c-body: #fff;
    --c-belly: #fff;
    --c-limb: #f1f3f5;
    --c-foot: #ffc9de;
}
.k-dino {
    --c-body: #69db7c;
    --c-belly: #d3f9d8;
    --c-limb: #51cf66;
    --c-foot: #2f9e44;
}
.k-custom {
    --c-body: var(--sb-primary);
    --c-belly: var(--sb-primary-soft);
    --c-limb: var(--sb-primary-strong);
    --c-foot: var(--sb-primary-strong);
}
.pet > span,
.head {
    position: absolute;
}
.shadow {
    left: 50%;
    bottom: 0;
    width: calc(var(--u) * 52);
    height: calc(var(--u) * 9);
    margin-left: calc(var(--u) * -26);
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.16);
    filter: blur(2px);
    transition:
        transform 0.2s,
        opacity 0.2s;
}
.head {
    left: calc(var(--u) * 10);
    top: 0;
    transform-origin: 50% 90%;
}
.body {
    left: calc(var(--u) * 21);
    top: calc(var(--u) * 54);
    width: calc(var(--u) * 42);
    height: calc(var(--u) * 40);
    border-radius: 46% 46% 50% 50%;
    background: var(--c-body);
    transform-origin: 50% 100%;
    animation: breathe 3s ease-in-out infinite;
}
.k-panda .body,
.k-rabbit .body {
    box-shadow: inset 0 0 0 calc(var(--u) * 1.5) #e9ecef;
}
.k-rabbit .arm,
.k-rabbit .foot {
    box-shadow: inset 0 0 0 calc(var(--u) * 1) #dee2e6;
}
.belly {
    position: absolute;
    left: 22%;
    right: 22%;
    top: 30%;
    bottom: 10%;
    border-radius: 50%;
    background: var(--c-belly);
}
.arm {
    top: calc(var(--u) * 62);
    width: calc(var(--u) * 12);
    height: calc(var(--u) * 24);
    border-radius: calc(var(--u) * 6);
    background: var(--c-limb);
    transform-origin: 50% 15%;
    transition: transform 0.2s;
}
.arm.l {
    left: calc(var(--u) * 13);
    transform: rotate(18deg);
    animation: sway-l 3s ease-in-out infinite;
}
.arm.r {
    right: calc(var(--u) * 13);
    transform: rotate(-18deg);
    animation: sway-r 3s ease-in-out infinite;
}
.foot {
    top: calc(var(--u) * 89);
    width: calc(var(--u) * 18);
    height: calc(var(--u) * 10);
    border-radius: 50% 50% 40% 40%;
    background: var(--c-foot);
    transform-origin: 50% 0;
}
.foot.l {
    left: calc(var(--u) * 21);
}
.foot.r {
    right: calc(var(--u) * 21);
}
.tail {
    right: calc(var(--u) * 2);
    top: calc(var(--u) * 62);
    width: calc(var(--u) * 20);
    height: calc(var(--u) * 34);
    border-radius: 60% 60% 50% 50%;
    background: linear-gradient(#fff4e6 0 28%, #fd7e14 28%);
    transform-origin: 20% 100%;
    transform: rotate(28deg);
    animation: tail 2.4s ease-in-out infinite;
}
.k-cat .tail {
    right: calc(var(--u) * 4);
    top: calc(var(--u) * 58);
    width: calc(var(--u) * 9);
    height: calc(var(--u) * 36);
    border-radius: calc(var(--u) * 5);
    background: linear-gradient(#d9772b 0 22%, #f4a259 22%);
}
.k-rabbit .tail {
    right: calc(var(--u) * 12);
    top: calc(var(--u) * 78);
    width: calc(var(--u) * 14);
    height: calc(var(--u) * 14);
    border-radius: 50%;
    background: #fff;
    box-shadow: inset 0 0 0 calc(var(--u) * 1.5) #dee2e6;
    transform: none;
    animation: none;
}
.k-dino .tail {
    right: calc(var(--u) * 1);
    top: calc(var(--u) * 66);
    width: calc(var(--u) * 22);
    height: calc(var(--u) * 30);
    border-radius: 70% 70% 40% 40%;
    background: #51cf66;
    transform: rotate(52deg);
    animation: tail-dino 2.8s ease-in-out infinite;
}
/* 装扮 */
.pet > .acc,
.acc {
    position: absolute;
    line-height: 1;
    font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
}
.hat {
    left: 50%;
    top: calc(var(--u) * -17);
    font-size: calc(var(--u) * 30);
    translate: -50% 0;
    rotate: -8deg;
}
.glasses {
    left: 50%;
    top: calc(var(--u) * 16);
    font-size: calc(var(--u) * 34);
    translate: -50% 0;
}
.pet > .neck {
    left: 50%;
    top: calc(var(--u) * 53);
    font-size: calc(var(--u) * 21);
    translate: -50% 0;
    z-index: 1;
}
.pet > .hand {
    left: calc(var(--u) * -4);
    top: calc(var(--u) * 68);
    font-size: calc(var(--u) * 22);
    z-index: 1;
    transform-origin: 50% 100%;
    animation: hold 3s ease-in-out infinite;
}
.pet > .hand.float {
    top: calc(var(--u) * 34);
    left: calc(var(--u) * -10);
    font-size: calc(var(--u) * 26);
    animation: balloon 3s ease-in-out infinite;
}
.blush {
    top: 62%;
    width: 14%;
    height: 9%;
    border-radius: 50%;
    background: #ff8787;
    opacity: 0;
    transition: opacity 0.25s;
}
.blush.l {
    left: 12%;
}
.blush.r {
    right: 12%;
}
.petted .blush {
    opacity: 0.75;
}
.petted .head {
    animation: nuzzle 0.5s ease-in-out infinite;
}

/* 走路 */
.walking .foot.l {
    animation: step 0.36s ease-in-out infinite;
}
.walking .foot.r {
    animation: step 0.36s ease-in-out infinite 0.18s;
}
.walking .head {
    animation: waddle 0.36s ease-in-out infinite alternate;
}
.walking.to-left {
    transform: rotate(-4deg);
}
.walking.to-right {
    transform: rotate(4deg);
}
.walking .arm.l {
    animation: swing-l 0.36s ease-in-out infinite alternate;
}
.walking .arm.r {
    animation: swing-r 0.36s ease-in-out infinite alternate;
}

/* 被拎起来 */
.held .shadow {
    transform: scale(0.5);
    opacity: 0.4;
}
.held .arm.l {
    animation: flail-l 0.3s ease-in-out infinite alternate;
}
.held .arm.r {
    animation: flail-r 0.3s ease-in-out infinite alternate;
}
.held .foot.l {
    animation: dangle 0.4s ease-in-out infinite alternate;
}
.held .foot.r {
    animation: dangle 0.4s ease-in-out infinite alternate-reverse;
}

/* 需要手配合的动作 */
.a-wave .arm.r,
.a-heart .arm.r,
.a-play .arm.r {
    animation: arm-wave 0.4s ease-in-out infinite alternate;
}
.a-play .arm.l,
.a-jump .arm.l {
    animation: flail-l 0.3s ease-in-out infinite alternate;
}
.a-jump .arm.r {
    animation: flail-r 0.3s ease-in-out infinite alternate;
}
.a-point .arm.l,
.a-knock .arm.r,
.a-watch .arm.r {
    animation: none;
    transform: rotate(95deg);
}
.a-knock .arm.r,
.a-watch .arm.r {
    transform: rotate(-95deg);
}
.a-glasses .arm.r {
    animation: none;
    transform: rotate(-150deg);
}
.a-eat .arm.l {
    animation: none;
    transform: rotate(140deg);
}
.a-eat .arm.r {
    animation: none;
    transform: rotate(-140deg);
}
.a-eat .head {
    animation: munch 0.3s ease-in-out infinite alternate;
}
.a-yawn .arm.r {
    animation: none;
    transform: rotate(-140deg);
}

@keyframes breathe {
    50% {
        transform: scale(1.03, 0.97);
    }
}
@keyframes sway-l {
    50% {
        transform: rotate(24deg);
    }
}
@keyframes sway-r {
    50% {
        transform: rotate(-24deg);
    }
}
@keyframes tail {
    50% {
        transform: rotate(40deg);
    }
}
@keyframes tail-dino {
    50% {
        transform: rotate(62deg);
    }
}
@keyframes hold {
    50% {
        transform: rotate(-8deg);
    }
}
@keyframes balloon {
    50% {
        transform: translateY(calc(var(--u) * -4)) rotate(5deg);
    }
}
@keyframes step {
    50% {
        transform: translateY(calc(var(--u) * -5)) rotate(-12deg);
    }
}
@keyframes waddle {
    from {
        transform: rotate(-3deg);
    }
    to {
        transform: rotate(3deg);
    }
}
@keyframes swing-l {
    from {
        transform: rotate(40deg);
    }
    to {
        transform: rotate(-10deg);
    }
}
@keyframes swing-r {
    from {
        transform: rotate(10deg);
    }
    to {
        transform: rotate(-40deg);
    }
}
@keyframes flail-l {
    from {
        transform: rotate(130deg);
    }
    to {
        transform: rotate(165deg);
    }
}
@keyframes flail-r {
    from {
        transform: rotate(-130deg);
    }
    to {
        transform: rotate(-165deg);
    }
}
@keyframes dangle {
    from {
        transform: translateY(calc(var(--u) * 3)) rotate(-14deg);
    }
    to {
        transform: translateY(calc(var(--u) * 3)) rotate(14deg);
    }
}
@keyframes arm-wave {
    from {
        transform: rotate(-120deg);
    }
    to {
        transform: rotate(-160deg);
    }
}
@keyframes munch {
    from {
        transform: scale(1, 1);
    }
    to {
        transform: scale(1.04, 0.95);
    }
}
@keyframes nuzzle {
    50% {
        transform: rotate(5deg) translateY(calc(var(--u) * 1));
    }
}
@media (prefers-reduced-motion: reduce) {
    .pet,
    .pet * {
        animation: none !important;
    }
}
</style>
