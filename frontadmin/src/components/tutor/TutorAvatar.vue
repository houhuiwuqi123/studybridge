<template>
    <div class="tutor-avatar" :class="[`state-${state}`, mood ? `mood-${mood}` : '', expr ? `expr expr-${expr}` : '']" :style="{ width: size + 'px', height: size + 'px', '--lx': look.x, '--ly': look.y }">
        <img v-if="kind === 'custom' && url" :src="url" alt="" class="custom" />
        <div v-else-if="kind === 'custom'" class="custom placeholder" :style="{ fontSize: size * 0.4 + 'px' }">🖼️</div>
        <svg v-else viewBox="0 0 100 100" aria-hidden="true">
            <!-- 猫头鹰 -->
            <g v-if="kind === 'owl'">
                <path d="M22 30 L30 12 L40 26 Z M78 30 L70 12 L60 26 Z" fill="#8d5a3b" />
                <ellipse cx="50" cy="58" rx="36" ry="36" fill="#a8714d" />
                <ellipse cx="50" cy="68" rx="22" ry="24" fill="#f3d9b1" />
                <circle cx="36" cy="46" r="14" fill="#fff" />
                <circle cx="64" cy="46" r="14" fill="#fff" />
                <g class="eyes">
                    <circle cx="37" cy="47" r="7" fill="#2b2b2b" />
                    <circle cx="63" cy="47" r="7" fill="#2b2b2b" />
                    <circle cx="39" cy="44" r="2.4" fill="#fff" />
                    <circle cx="65" cy="44" r="2.4" fill="#fff" />
                </g>
                <path class="mouth" d="M45 58 L55 58 L50 66 Z" fill="#f5a524" />
                <path d="M28 30 Q50 20 72 30" stroke="#2b2b2b" stroke-width="3" fill="none" opacity=".15" />
                <rect x="30" y="14" width="40" height="6" rx="2" fill="#2b3a67" />
                <rect x="40" y="6" width="20" height="10" rx="2" fill="#2b3a67" />
            </g>
            <!-- 机器人 -->
            <g v-else-if="kind === 'robot'">
                <line x1="50" y1="8" x2="50" y2="20" stroke="#5c7cfa" stroke-width="3" />
                <circle class="antenna" cx="50" cy="8" r="5" fill="#ff922b" />
                <rect x="14" y="20" width="72" height="62" rx="20" fill="#748ffc" />
                <rect x="22" y="30" width="56" height="38" rx="14" fill="#dbe4ff" />
                <g class="eyes">
                    <circle cx="38" cy="47" r="7" fill="#364fc7" />
                    <circle cx="62" cy="47" r="7" fill="#364fc7" />
                    <circle cx="40" cy="45" r="2" fill="#fff" />
                    <circle cx="64" cy="45" r="2" fill="#fff" />
                </g>
                <rect class="mouth" x="40" y="58" width="20" height="5" rx="2.5" fill="#364fc7" />
                <rect x="6" y="40" width="8" height="20" rx="4" fill="#5c7cfa" />
                <rect x="86" y="40" width="8" height="20" rx="4" fill="#5c7cfa" />
                <circle cx="28" cy="62" r="4" fill="#ffa8a8" opacity=".7" />
                <circle cx="72" cy="62" r="4" fill="#ffa8a8" opacity=".7" />
            </g>
            <!-- 熊猫 -->
            <g v-else-if="kind === 'panda'">
                <circle cx="22" cy="24" r="13" fill="#2b2b2b" />
                <circle cx="78" cy="24" r="13" fill="#2b2b2b" />
                <circle cx="50" cy="54" r="40" fill="#fff" stroke="#e9ecef" stroke-width="2" />
                <ellipse cx="34" cy="48" rx="11" ry="13" fill="#2b2b2b" transform="rotate(-20 34 48)" />
                <ellipse cx="66" cy="48" rx="11" ry="13" fill="#2b2b2b" transform="rotate(20 66 48)" />
                <g class="eyes">
                    <circle cx="35" cy="48" r="5" fill="#fff" />
                    <circle cx="65" cy="48" r="5" fill="#fff" />
                    <circle cx="36" cy="48" r="2.6" fill="#2b2b2b" />
                    <circle cx="64" cy="48" r="2.6" fill="#2b2b2b" />
                </g>
                <ellipse cx="50" cy="62" rx="6" ry="4" fill="#2b2b2b" />
                <path class="mouth" d="M44 70 Q50 76 56 70" stroke="#2b2b2b" stroke-width="2.5" fill="none" stroke-linecap="round" />
                <circle cx="25" cy="66" r="5" fill="#ffc9c9" opacity=".8" />
                <circle cx="75" cy="66" r="5" fill="#ffc9c9" opacity=".8" />
            </g>
            <!-- 小猫 -->
            <g v-else-if="kind === 'cat'">
                <path d="M15 42 L19 9 L43 27 Z M85 42 L81 9 L57 27 Z" fill="#f4a259" />
                <path d="M21 33 L23 17 L35 27 Z M79 33 L77 17 L65 27 Z" fill="#ffd8cc" />
                <ellipse cx="50" cy="57" rx="38" ry="34" fill="#f4a259" />
                <path d="M43 25 L45 35 M50 23 L50 34 M57 25 L55 35" stroke="#d9772b" stroke-width="3" stroke-linecap="round" />
                <ellipse cx="50" cy="69" rx="21" ry="15" fill="#fff4e6" />
                <g class="eyes">
                    <ellipse cx="36" cy="49" rx="5" ry="6.5" fill="#2b2b2b" />
                    <ellipse cx="64" cy="49" rx="5" ry="6.5" fill="#2b2b2b" />
                    <circle cx="37.5" cy="46.5" r="1.8" fill="#fff" />
                    <circle cx="65.5" cy="46.5" r="1.8" fill="#fff" />
                </g>
                <path d="M47 61 L53 61 L50 65 Z" fill="#ff8787" />
                <path class="mouth" d="M44 68 Q47 72 50 68 Q53 72 56 68" stroke="#2b2b2b" stroke-width="2.2" fill="none" stroke-linecap="round" />
                <path d="M24 62 L9 59 M24 67 L9 70 M76 62 L91 59 M76 67 L91 70" stroke="#b5651d" stroke-width="1.6" stroke-linecap="round" opacity=".7" />
            </g>
            <!-- 兔子 -->
            <g v-else-if="kind === 'rabbit'">
                <ellipse cx="35" cy="20" rx="9" ry="20" fill="#fff" stroke="#dee2e6" stroke-width="2" transform="rotate(-10 35 20)" />
                <ellipse cx="65" cy="20" rx="9" ry="20" fill="#fff" stroke="#dee2e6" stroke-width="2" transform="rotate(10 65 20)" />
                <ellipse cx="35" cy="21" rx="4" ry="13" fill="#ffc9de" transform="rotate(-10 35 21)" />
                <ellipse cx="65" cy="21" rx="4" ry="13" fill="#ffc9de" transform="rotate(10 65 21)" />
                <ellipse cx="50" cy="61" rx="36" ry="32" fill="#fff" stroke="#dee2e6" stroke-width="2" />
                <g class="eyes">
                    <ellipse cx="37" cy="53" rx="4.6" ry="6" fill="#2b2b2b" />
                    <ellipse cx="63" cy="53" rx="4.6" ry="6" fill="#2b2b2b" />
                    <circle cx="38.4" cy="50.6" r="1.7" fill="#fff" />
                    <circle cx="64.4" cy="50.6" r="1.7" fill="#fff" />
                </g>
                <path d="M47 64 L53 64 L50 68 Z" fill="#ff8fab" />
                <path class="mouth" d="M44 71 Q47 75 50 71 Q53 75 56 71" stroke="#2b2b2b" stroke-width="2.2" fill="none" stroke-linecap="round" />
                <circle cx="26" cy="67" r="5" fill="#ffc9de" opacity=".8" />
                <circle cx="74" cy="67" r="5" fill="#ffc9de" opacity=".8" />
            </g>
            <!-- 小恐龙 -->
            <g v-else-if="kind === 'dino'">
                <path d="M34 22 L41 6 L48 20 Z M46 19 L53 3 L60 19 Z M58 21 L66 8 L71 25 Z" fill="#2f9e44" />
                <ellipse cx="50" cy="56" rx="38" ry="35" fill="#69db7c" />
                <ellipse cx="50" cy="71" rx="26" ry="16" fill="#b2f2bb" />
                <circle cx="35" cy="45" r="11" fill="#fff" />
                <circle cx="65" cy="45" r="11" fill="#fff" />
                <g class="eyes">
                    <circle cx="36" cy="46" r="5.5" fill="#2b2b2b" />
                    <circle cx="64" cy="46" r="5.5" fill="#2b2b2b" />
                    <circle cx="37.6" cy="43.8" r="1.9" fill="#fff" />
                    <circle cx="65.6" cy="43.8" r="1.9" fill="#fff" />
                </g>
                <circle cx="44" cy="65" r="1.8" fill="#2f9e44" />
                <circle cx="56" cy="65" r="1.8" fill="#2f9e44" />
                <path class="mouth" d="M40 74 Q50 81 60 74" stroke="#2b2b2b" stroke-width="2.5" fill="none" stroke-linecap="round" />
                <circle cx="22" cy="60" r="3" fill="#2f9e44" opacity=".45" />
                <circle cx="27" cy="68" r="2" fill="#2f9e44" opacity=".45" />
                <circle cx="78" cy="60" r="3" fill="#2f9e44" opacity=".45" />
            </g>
            <!-- 狐狸 -->
            <g v-else>
                <path d="M16 18 L36 34 L20 50 Z M84 18 L64 34 L80 50 Z" fill="#f76707" />
                <path d="M20 24 L32 34 L22 44 Z M80 24 L68 34 L78 44 Z" fill="#ffe8cc" />
                <path d="M14 44 Q50 4 86 44 Q90 78 50 92 Q10 78 14 44 Z" fill="#fd7e14" />
                <path d="M26 60 Q50 54 74 60 Q70 86 50 92 Q30 86 26 60 Z" fill="#fff4e6" />
                <g class="eyes">
                    <ellipse cx="36" cy="50" rx="5" ry="6.5" fill="#2b2b2b" />
                    <ellipse cx="64" cy="50" rx="5" ry="6.5" fill="#2b2b2b" />
                    <circle cx="37.5" cy="47.5" r="1.8" fill="#fff" />
                    <circle cx="65.5" cy="47.5" r="1.8" fill="#fff" />
                </g>
                <ellipse cx="50" cy="64" rx="5" ry="3.5" fill="#2b2b2b" />
                <path class="mouth" d="M44 71 Q50 77 56 71" stroke="#2b2b2b" stroke-width="2.5" fill="none" stroke-linecap="round" />
            </g>
            <!-- 临时表情：笑眯眯 / 爱心眼 / 转晕了 -->
            <g v-if="expr === 'laugh'" :stroke="ink" stroke-width="3.6" fill="none" stroke-linecap="round">
                <path :d="`M${ex - 20} ${ey + 3} q7 -9 14 0 M${ex + 6} ${ey + 3} q7 -9 14 0`" />
            </g>
            <g v-else-if="expr === 'love'" fill="#ff6b6b">
                <path :d="`M${ex - 13} ${ey + 7} c-10 -7 -6 -14 0 -9 c6 -5 10 2 0 9 Z M${ex + 13} ${ey + 7} c-10 -7 -6 -14 0 -9 c6 -5 10 2 0 9 Z`" />
            </g>
            <g v-else-if="expr === 'dizzy'" class="dizzy" :stroke="ink" stroke-width="3.2" fill="none" stroke-linecap="round">
                <path :d="`M${ex - 18} ${ey - 5} l10 10 m0 -10 l-10 10 M${ex + 8} ${ey - 5} l10 10 m0 -10 l-10 10`" />
            </g>
        </svg>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AVATAR_KINDS } from '@/store/tutor';

const props = withDefaults(
    defineProps<{
        avatar?: string;
        url?: string;
        size?: number;
        /** idle 待机 / listening 聆听 / thinking 思考 / talking 说话 */
        state?: 'idle' | 'listening' | 'thinking' | 'talking';
        /** 学习助手的心情：改变眼睛和嘴巴 */
        mood?: 'proud' | 'happy' | 'calm' | 'worried' | 'sleepy' | '';
        /** 眼睛看向哪里：x、y 取 -1 ~ 1 */
        look?: { x: number; y: number };
        /** 临时表情（盖住原来的眼睛）：laugh 笑眯眯 / love 爱心眼 / dizzy 转晕了 */
        expr?: 'laugh' | 'love' | 'dizzy' | '';
    }>(),
    { avatar: 'owl', url: '', size: 64, state: 'idle', mood: '', look: () => ({ x: 0, y: 0 }), expr: '' },
);

const kind = computed(() => (AVATAR_KINDS.includes(props.avatar) ? props.avatar : 'owl'));
/** 眼睛的中心位置和线条颜色（熊猫的眼睛在黑眼圈上，用白线） */
const EYES: Record<string, [number, string]> = { owl: [47, '#2b2b2b'], robot: [47, '#364fc7'], panda: [48, '#fff'], fox: [50, '#2b2b2b'], cat: [49, '#2b2b2b'], rabbit: [53, '#2b2b2b'], dino: [46, '#2b2b2b'] };
const ex = 50;
const ey = computed(() => (EYES[kind.value] ?? EYES.owl)[0]);
const ink = computed(() => (EYES[kind.value] ?? EYES.owl)[1]);
</script>

<style scoped>
.tutor-avatar {
    position: relative;
    flex-shrink: 0;
}
.tutor-avatar svg,
.custom {
    width: 100%;
    height: 100%;
    display: block;
}
.custom {
    border-radius: 50%;
    object-fit: cover;
}
.placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--sb-fill);
    border: 2px dashed #ced4da;
}
.eyes {
    transform-origin: 50px 47px;
    animation: blink 4.5s infinite;
    /* 眼睛跟着鼠标看（translate 与动画用的 transform 互不影响） */
    translate: calc(var(--lx, 0) * 2.6px) calc(var(--ly, 0) * 2px);
    transition: translate 0.12s ease-out;
}
.mouth {
    transform-box: fill-box;
    transform-origin: center;
}
.state-idle svg {
    animation: bob 3s ease-in-out infinite;
}
.state-talking .mouth {
    animation: talk 0.28s ease-in-out infinite alternate;
}
.state-listening svg {
    animation: tilt 1.6s ease-in-out infinite;
}
.state-thinking svg {
    animation: bob 1s ease-in-out infinite;
}
.state-thinking .eyes {
    animation: look 1.6s ease-in-out infinite;
}
.antenna {
    animation: glow 1.2s ease-in-out infinite alternate;
}
@keyframes bob {
    0%,
    100% {
        transform: translateY(0);
    }
    50% {
        transform: translateY(-4%);
    }
}
@keyframes blink {
    0%,
    92%,
    100% {
        transform: scaleY(1);
    }
    95% {
        transform: scaleY(0.1);
    }
}
@keyframes talk {
    from {
        transform: scaleY(0.6);
    }
    to {
        transform: scaleY(1.5);
    }
}
@keyframes tilt {
    0%,
    100% {
        transform: rotate(-5deg);
    }
    50% {
        transform: rotate(5deg);
    }
}
@keyframes look {
    0%,
    100% {
        transform: translateX(-3px);
    }
    50% {
        transform: translateX(3px);
    }
}
@keyframes glow {
    from {
        opacity: 0.5;
    }
    to {
        opacity: 1;
    }
}
@media (prefers-reduced-motion: reduce) {
    .tutor-avatar *,
    .tutor-avatar svg {
        animation: none !important;
    }
}
/* 临时表情 */
.expr .eyes {
    opacity: 0;
}
.expr-laugh .mouth,
.expr-love .mouth {
    transform: scale(1.4);
}
.dizzy {
    transform-box: fill-box;
    transform-origin: center;
    animation: dizzy 0.5s ease-in-out infinite alternate;
}
@keyframes dizzy {
    from {
        transform: rotate(-12deg);
    }
    to {
        transform: rotate(12deg);
    }
}
/* 心情 */
.mood-sleepy .eyes {
    animation: none;
    transform: scaleY(0.2);
}
.mood-happy .mouth,
.mood-proud .mouth {
    transform: scale(1.35);
}
.mood-proud .eyes {
    animation: blink 2.5s infinite;
}
.mood-worried .eyes {
    animation: none;
    transform: scale(1.12);
}
.mood-worried .mouth {
    transform: scale(0.8, 0.6);
}
@media (prefers-reduced-motion: reduce) {
    .mood-proud .eyes {
        animation: none;
    }
}
</style>
