<template>
    <!--
      得到一样东西（2026-12-13）：全屏“buling”一下翻转着飞出一张卡，背后转着金色光芒、四周星星闪；
      隔 2 秒卡片底下弹出名字（叮咚一声）；名字出来以后点一下就收进书包，不点 5 秒后自己收（飞进左上角的书包）
    -->
    <transition name="got">
        <div v-if="item" class="got-card" :class="{ named }" @pointerup="onTap">
            <div class="rays" />
            <div class="card-wrap">
                <div class="card">
                    <span class="corner tl">✦</span><span class="corner tr">✦</span><span class="corner bl">✦</span><span class="corner br">✦</span>
                    <div class="art">{{ item.emoji }}</div>
                    <div class="shine" />
                </div>
                <transition name="name">
                    <div v-if="named" class="name">{{ item.name }}</div>
                </transition>
                <span v-for="(s, i) in STARS" :key="i" class="twinkle" :style="s">✦</span>
            </div>
            <transition name="name">
                <div v-if="named" class="tip">放进书包 · 点一下继续</div>
            </transition>
        </div>
    </transition>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { sfxCard, sfxName } from './fx-sound';

const props = defineProps<{ item: { emoji: string; name: string } | null }>();
const emit = defineEmits<{ close: [] }>();

/** 卡片四周一闪一闪的星星（位置相对卡片） */
const STARS = [
    { left: '-14%', top: '8%', animationDelay: '0.3s' },
    { left: '108%', top: '14%', animationDelay: '0.7s', fontSize: '26px' },
    { left: '-10%', top: '72%', animationDelay: '1.1s', fontSize: '22px' },
    { left: '104%', top: '80%', animationDelay: '0.5s' },
    { left: '46%', top: '-12%', animationDelay: '0.9s', fontSize: '20px' },
];
const named = ref(false);
let nameTimer = 0;
watch(
    () => props.item,
    (v, o) => {
        clearTimeout(nameTimer);
        if (!v || v === o) return;
        named.value = false;
        sfxCard();
        nameTimer = window.setTimeout(() => {
            named.value = true;
            sfxName();
        }, 2000);
    },
    { immediate: true },
);
function onTap() {
    if (named.value) emit('close');
}
onBeforeUnmount(() => clearTimeout(nameTimer));
</script>

<style scoped>
.got-card {
    position: absolute;
    inset: 0;
    z-index: 70;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3vmin;
    background: rgba(18, 14, 40, 0.58);
    overflow: hidden;
}
.got-card.named {
    cursor: pointer;
}
/* 转着的金色光芒 */
.rays {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 150vmax;
    height: 150vmax;
    margin: -75vmax 0 0 -75vmax;
    background: repeating-conic-gradient(rgba(255, 214, 90, 0.28) 0deg 9deg, rgba(255, 214, 90, 0) 9deg 22.5deg);
    -webkit-mask-image: radial-gradient(circle, #000 8%, transparent 46%);
    mask-image: radial-gradient(circle, #000 8%, transparent 46%);
    animation:
        rays-in 0.6s ease-out,
        rays-spin 14s linear infinite;
}
@keyframes rays-in {
    from {
        opacity: 0;
    }
}
@keyframes rays-spin {
    to {
        transform: rotate(360deg);
    }
}
.card-wrap {
    position: relative;
    perspective: 900px;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.card {
    position: relative;
    width: min(42vmin, 300px);
    aspect-ratio: 3 / 4;
    border-radius: 18px;
    background: linear-gradient(160deg, #fffaf0 0%, #fff1cc 55%, #ffe3a3 100%);
    border: 7px solid #f2b632;
    box-shadow:
        inset 0 0 0 4px #fff7df,
        inset 0 0 0 7px rgba(214, 150, 30, 0.5),
        0 10px 0 #c98a17,
        0 26px 50px rgba(0, 0, 0, 0.45);
    overflow: hidden;
    animation:
        card-in 0.95s cubic-bezier(0.2, 1.25, 0.35, 1) both,
        card-float 3s ease-in-out 1s infinite;
}
@keyframes card-in {
    0% {
        opacity: 0;
        transform: scale(0.1) rotateY(540deg) rotateZ(-20deg);
    }
    35% {
        opacity: 1;
    }
    100% {
        transform: scale(1) rotateY(0) rotateZ(0);
    }
}
@keyframes card-float {
    0%,
    100% {
        transform: translateY(0) rotate(-1deg);
    }
    50% {
        transform: translateY(-8px) rotate(1deg);
    }
}
.art {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: min(20vmin, 140px);
    line-height: 1;
}
.corner {
    position: absolute;
    color: #e0a020;
    font-size: 20px;
}
.tl {
    left: 10px;
    top: 6px;
}
.tr {
    right: 10px;
    top: 6px;
}
.bl {
    left: 10px;
    bottom: 6px;
}
.br {
    right: 10px;
    bottom: 6px;
}
/* 一道白光从卡面上扫过 */
.shine {
    position: absolute;
    top: -20%;
    bottom: -20%;
    left: 0;
    width: 45%;
    background: linear-gradient(100deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.85) 50%, rgba(255, 255, 255, 0) 100%);
    transform: translateX(-160%) skewX(-12deg);
    animation: shine 2.6s ease-in-out 0.8s infinite;
}
@keyframes shine {
    0% {
        transform: translateX(-160%) skewX(-12deg);
    }
    45%,
    100% {
        transform: translateX(330%) skewX(-12deg);
    }
}
.twinkle {
    position: absolute;
    font-size: 30px;
    color: #ffe27a;
    text-shadow: 0 0 8px rgba(255, 210, 80, 0.9);
    opacity: 0;
    animation: twinkle 1.4s ease-in-out infinite;
}
@keyframes twinkle {
    0%,
    100% {
        opacity: 0;
        transform: scale(0.3) rotate(0deg);
    }
    50% {
        opacity: 1;
        transform: scale(1.1) rotate(90deg);
    }
}
/* 名字：红色绶带 */
.name {
    position: relative;
    margin-top: -26px;
    padding: 10px 34px 12px;
    border-radius: 12px;
    background: linear-gradient(#ff6b5a, #e8443a);
    color: #fff;
    font-size: clamp(26px, 5vmin, 40px);
    font-weight: 900;
    letter-spacing: 3px;
    white-space: nowrap;
    text-shadow: 0 2px 0 rgba(120, 20, 10, 0.45);
    box-shadow:
        0 5px 0 #b02e26,
        0 12px 24px rgba(0, 0, 0, 0.35);
}
.tip {
    position: relative;
    padding: 8px 20px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.16);
    color: #fff8e0;
    font-size: 18px;
    font-weight: 800;
}
.name-enter-active {
    transition:
        opacity 0.2s,
        transform 0.5s cubic-bezier(0.3, 1.8, 0.5, 1);
}
.name-enter-from {
    opacity: 0;
    transform: scale(0.3);
}
.got-enter-active {
    transition: opacity 0.2s;
}
.got-enter-from {
    opacity: 0;
}
/* 收走：卡片缩小飞进左上角的书包 */
.got-leave-active {
    transition: opacity 0.55s ease-in;
}
.got-leave-active .card-wrap {
    transition: transform 0.55s ease-in;
}
.got-leave-to {
    opacity: 0;
}
.got-leave-to .card-wrap {
    transform: translate(-40vw, -40vh) scale(0.15);
}
@media (prefers-reduced-motion: reduce) {
    .rays,
    .card,
    .shine,
    .twinkle {
        animation: none;
    }
}
</style>
