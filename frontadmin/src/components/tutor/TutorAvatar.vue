<template>
    <div class="tutor-avatar" :class="[`state-${state}`]" :style="{ width: size + 'px', height: size + 'px' }">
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
        </svg>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
    defineProps<{
        avatar?: string;
        url?: string;
        size?: number;
        /** idle 待机 / listening 聆听 / thinking 思考 / talking 说话 */
        state?: 'idle' | 'listening' | 'thinking' | 'talking';
    }>(),
    { avatar: 'owl', url: '', size: 64, state: 'idle' },
);

const kind = computed(() => (['owl', 'robot', 'panda', 'fox', 'custom'].includes(props.avatar) ? props.avatar : 'owl'));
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
</style>
