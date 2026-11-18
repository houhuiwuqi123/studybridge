<template>
    <div class="pet3d" :style="{ width: `${width}px`, height: `${height}px` }">
        <canvas v-show="ready" ref="canvasRef" :style="{ width: `${width}px`, height: `${height}px` }" aria-hidden="true" />
        <!-- three.js 还没加载好，或者这台设备不支持 WebGL / 用的是自定义图片：用平面形象顶上 -->
        <div v-if="!ready" class="fallback">
            <TutorPet :avatar="avatar" :url="url" :size="Math.round(width * 0.53)" :mood="mood" :look="look" :walking="walking" :dir="dir" :held="held" :petted="petted" :action="action" :expr="expr" :outfit="outfit" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TutorPet from './TutorPet.vue';
import type { OutfitSlot } from '@/utils/pet';
import type { PlushPet } from './pet3d/plush';

/**
 * 学习助手的 3D 毛绒形象（实时渲染）。three.js 体积大，用到时才加载；加载前 / 不支持时显示平面形象
 */
const props = withDefaults(
    defineProps<{
        avatar?: string;
        url?: string;
        width?: number;
        height?: number;
        mood?: 'proud' | 'happy' | 'calm' | 'worried' | 'sleepy' | '';
        look?: { x: number; y: number };
        walking?: boolean;
        dir?: 'left' | 'right';
        held?: boolean;
        flying?: boolean;
        petted?: boolean;
        action?: string;
        expr?: 'laugh' | 'love' | 'dizzy' | '';
        outfit?: Partial<Record<OutfitSlot, string>>;
        /** 屏幕位置：拖动时毛、耳朵、尾巴会跟着甩 */
        x?: number;
        y?: number;
    }>(),
    { avatar: 'owl', url: '', width: 120, height: 144, mood: '', look: () => ({ x: 0, y: 0 }), walking: false, dir: 'right', held: false, flying: false, petted: false, action: '', expr: '', outfit: () => ({}), x: 0, y: 0 },
);

const emit = defineEmits<{ ready: [boolean] }>();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const ready = ref(false);
watch(ready, (v) => emit('ready', v));
let pet: PlushPet | null = null;
let dead = false;
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const push = () => {
    if (!pet) return;
    pet.setPose({ mood: props.mood, expr: props.expr, walking: props.walking, dir: props.dir, held: props.held, flying: props.flying, petted: props.petted, action: props.action ?? '', look: props.look, x: props.x, y: props.y });
    if (reduced) pet.renderOnce();
};
const onVisible = () => {
    if (!pet || reduced) return;
    if (document.visibilityState === 'visible') pet.start();
    else pet.stop();
};

onMounted(async () => {
    if (props.avatar === 'custom' || !canvasRef.value) return;
    try {
        const { PlushPet } = await import('./pet3d/plush');
        if (dead || !canvasRef.value) return;
        pet = new PlushPet(canvasRef.value, props.avatar);
        pet.setOutfit(props.outfit);
        push();
        if (reduced) pet.renderOnce();
        else pet.start();
        ready.value = true;
        document.addEventListener('visibilitychange', onVisible);
    } catch (e) {
        // 没有 WebGL：继续用平面形象
        console.warn('[pet3d]', (e as Error).message);
    }
});
watch(() => [props.mood, props.expr, props.walking, props.dir, props.held, props.flying, props.petted, props.action, props.look.x, props.look.y, props.x, props.y], push);
watch(
    () => props.avatar,
    (v) => {
        if (v === 'custom') {
            ready.value = false;
            return;
        }
        if (!pet) return;
        pet.setKind(v);
        pet.setOutfit(props.outfit);
        ready.value = true;
        if (reduced) pet.renderOnce();
    },
);
watch(
    () => JSON.stringify(props.outfit),
    () => {
        pet?.setOutfit(props.outfit);
        if (reduced) pet?.renderOnce();
    },
);
watch(
    () => [props.width, props.height],
    () => requestAnimationFrame(() => pet?.resize()),
);
onBeforeUnmount(() => {
    dead = true;
    document.removeEventListener('visibilitychange', onVisible);
    pet?.dispose();
    pet = null;
});
</script>

<style scoped>
.pet3d {
    position: relative;
    pointer-events: none;
}
canvas {
    display: block;
}
.fallback {
    position: absolute;
    left: 50%;
    bottom: 0;
    transform: translateX(-50%);
}
</style>
