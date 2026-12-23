<template>
    <template v-if="!lifted">
        <!-- 纸艺画风：纸片的剪影斜着投在身后的书页上（暖棕色，立起来时跟着长出来）+ 底下贴地的一小圈 -->
        <div v-if="castStyle" class="cast" :class="{ down: !f }" :style="castStyle" />
        <div class="shadow" :style="shadowStyle" />
    </template>
    <div
        class="stand"
        :class="{ hit: hittable, focus: isFocus, down: !f }"
        :style="standStyle"
        :data-hit="hittable ? 1 : undefined"
        @click="hittable && book.tap(item)"
    >
        <div class="face front">
            <PaperImg :asset="item.asset" />
            <span v-if="item.label" class="tag">{{ item.label }}</span>
        </div>
        <!-- 找一找：点到的东西头上冒出它的名字；数一数：数到的数字。正对屏幕、不跟着书页透视压扁（设计总监 数一数第 1 轮） -->
        <b v-if="word" :key="word" class="word" :class="{ num: isNum, hi, compact: isNum && book.compact?.value }" :style="wordStyle">{{ word }}</b>
        <!-- 纸片背面：同样的形状、纸的颜色（转到后面看时） -->
        <div class="face back">
            <div class="back-shape" :style="backStyle" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PaperImg from './PaperImg.vue';
import { assetCache } from '../assets';
import { useBook, WORD_HI } from '../context';
import type { StandItem } from '../types';

/** 立起来的纸片：底边中点在 (x, y)；翻开时从平躺（往远处倒）立起来 */
const props = defineProps<{ item: StandItem; index: number; flat?: boolean; f: number }>();
const book = useBook();

const h = computed(() => props.item.h ?? props.item.w / (assetCache[props.item.asset]?.ratio || 1));
const lifted = computed(() => (props.item.lift ?? 0) > 0);
const hittable = computed(() => !props.flat && !!(props.item.go || props.item.say || props.item.id));
const isFocus = computed(() => !!props.item.id && book.focus.value.includes(props.item.id));
const word = computed(() => (props.item.id ? book.words[props.item.id] : '') || '');
const isNum = computed(() => /^\d+$/.test(word.value));
const hi = computed(() => !!props.item.id && book.words[WORD_HI] === props.item.id);
/** 把书的角度、纸片立起来的角度反着转回去：字正对屏幕 */
const wordStyle = computed(() => {
    const { rot = 0, angle = 90 } = props.item;
    const v = book.view ?? { pitch: 0, yaw: 0 };
    return { transform: `rotateX(${angle * props.f}deg) rotateZ(${-rot - v.yaw}deg) rotateX(${-v.pitch}deg)` };
});

const standStyle = computed(() => {
    const { x, y, w, rot = 0, lift = 0, angle = 90 } = props.item;
    const f = props.f;
    return {
        left: `${x - w / 2}px`,
        top: `${y - h.value}px`,
        width: `${w}px`,
        height: `${h.value}px`,
        transform: `translateZ(${lift * f}px) rotateZ(${rot}deg) rotateX(${-angle * f}deg)`,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${f ? props.index * 70 : 0}ms`,
    };
});
const castStyle = computed(() => {
    const a = assetCache[props.item.asset];
    if (!a?.shadow || !a.pad) return null;
    const { x, y, w, rot = 0 } = props.item;
    const [px, py] = a.pad;
    const W = w * (1 + 2 * px);
    const H = h.value * (1 + 2 * py);
    const below = h.value * py;
    return {
        left: `${x - W / 2}px`,
        top: `${y - H + below}px`,
        width: `${W}px`,
        height: `${H}px`,
        backgroundImage: `url("${a.shadow}")`,
        transformOrigin: `50% ${((H - below) / H) * 100}%`,
        // 光从左前上方来：影子往右后方倒，压扁一半；平躺时没有影子
        transform: `rotateZ(${rot}deg) skewX(-38deg) scaleY(${0.5 * props.f})`,
        opacity: props.f ? 0.5 : 0,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
    };
});
const shadowStyle = computed(() => {
    const { x, y, w } = props.item;
    return {
        left: `${x - w * 0.42}px`,
        top: `${y - 6}px`,
        width: `${w * 0.84}px`,
        height: '12px',
        opacity: props.f * 0.42,
        transition: props.flat ? 'none' : undefined,
        transitionDelay: props.flat ? undefined : `${props.f ? props.index * 70 : 0}ms`,
    };
});
const backStyle = computed(() => {
    const url = assetCache[props.item.asset]?.url;
    return url ? { WebkitMaskImage: `url("${url}")`, maskImage: `url("${url}")` } : {};
});
</script>

<style scoped>
.stand {
    position: absolute;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    transition: transform 1s var(--paper-up);
    pointer-events: none;
}
.stand.down {
    transition: transform 0.6s var(--paper-down);
}
.cast {
    position: absolute;
    background-size: 100% 100%;
    background-repeat: no-repeat;
    transition:
        transform 1s var(--paper-up),
        opacity 0.6s;
    pointer-events: none;
}
.cast.down {
    transition:
        transform 0.6s var(--paper-down),
        opacity 0.4s;
}
.face {
    position: absolute;
    inset: 0;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
}
.back {
    transform: rotateY(180deg);
}
/* 从后面看是镜像的 */
.back-shape {
    width: 100%;
    height: 100%;
    transform: scaleX(-1);
    background: #efe4cf var(--grain);
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
}
.hit .front {
    pointer-events: auto;
    cursor: pointer;
}
.hit:active .front {
    animation: wobble 0.4s;
}
.tag {
    position: absolute;
    left: 50%;
    bottom: -4px;
    transform: translateX(-50%) rotate(-2deg);
    padding: 3px 12px;
    border-radius: 5px 7px 6px 8px;
    background: #fffaf0 var(--grain);
    color: var(--ink);
    font-size: 17px;
    font-weight: 800;
    white-space: nowrap;
    box-shadow: var(--cut), 1px 2px 2px rgba(110, 66, 28, 0.3);
}
/* 找一找：名字大字冒出来（只动大小和透明度）；底边离纸片头顶 8 */
.word {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 8px);
    translate: -50% 0;
    transform-origin: 50% 100%;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    padding: 4px 16px 6px;
    border-radius: 9px 12px 10px 13px;
    background: #fffaf0 var(--grain);
    color: var(--ink);
    font-size: 34px;
    line-height: 1.15;
    font-weight: 900;
    white-space: nowrap;
    box-shadow: var(--cut), var(--cut-shadow);
    animation: word-pop 0.45s cubic-bezier(0.3, 1.4, 0.5, 1);
    pointer-events: none;
}
@keyframes word-pop {
    from {
        opacity: 0;
        scale: 0.6;
    }
    to {
        opacity: 1;
        scale: 1;
    }
}
/* 数一数的数字签：字 26、高 34、左右 7、最窄 34（一位数 34、两位数约 45），等宽数字（设计总监 数一数第 1 轮 STYLE 13.9） */
.word.num {
    height: 34px;
    min-width: 34px;
    padding: 0 7px;
    font-size: 26px;
    line-height: 34px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}
/* 数完：最后数到的那个强调（底 #fff1c2、外圈 3 px 金、放大 1.15 保持） */
.word.hi {
    background: #fff1c2 var(--grain);
    box-shadow:
        0 0 0 3px rgba(245, 197, 66, 0.55),
        var(--cut),
        var(--cut-shadow);
    scale: 1.15;
    transition: scale 0.25s;
}
/* 紧凑档（设计总监 数一数第 3 轮）：同排太挤时整页换小签；强调不放大，只换底色加 2 px 外圈 */
.word.num.compact {
    height: 30px;
    min-width: 30px;
    padding: 0 5px;
    font-size: 22px;
    line-height: 30px;
}
.word.num.compact.hi {
    scale: none;
    box-shadow:
        0 0 0 2px rgba(245, 197, 66, 0.55),
        var(--cut),
        var(--cut-shadow);
}
/* 点的地方至少 48 × 48（纸片小的时候往外扩；立着的纸片在屏幕上被压矮，竖着多扩一点） */
.hit .front::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: max(100%, 52px);
    height: max(100%, 80px);
    translate: -50% -50%;
}
/* 要看的纸片：身后一圈暖光一闪一闪（只变透明度；iPad 上 3D 里做滤镜动画会让画面闪） */
.focus .front {
    isolation: isolate;
}
.focus .front::before {
    content: '';
    position: absolute;
    left: -14%;
    right: -14%;
    top: -10%;
    bottom: -6%;
    z-index: -1;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(255, 205, 70, 0.85), rgba(255, 205, 70, 0));
    animation: glow 1.2s ease-in-out infinite;
    pointer-events: none;
}
/* 贴地的一小圈（暖棕） */
.shadow {
    position: absolute;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(90, 50, 20, 0.9), transparent);
    transition: opacity 0.6s;
    pointer-events: none;
}
@keyframes wobble {
    0%,
    100% {
        transform: rotate(0);
    }
    30% {
        transform: rotate(-4deg);
    }
    60% {
        transform: rotate(3deg);
    }
}
@keyframes glow {
    0%,
    100% {
        opacity: 0;
    }
    50% {
        opacity: 1;
    }
}
</style>
