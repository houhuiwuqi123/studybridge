<template>
    <div class="tutor-widget">
        <transition name="panel">
            <div v-show="open" class="panel" role="dialog" :aria-label="`${tutor.config.name} 对话`">
                <TutorChat ref="chatRef" closable @close="open = false" />
            </div>
        </transition>
        <button v-show="!open" class="launcher" type="button" :aria-label="`和${tutor.config.name}聊天`" @click="toggle">
            <span v-if="tip" class="tip">{{ tip }}</span>
            <TutorAvatar :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="72" />
        </button>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import TutorAvatar from './TutorAvatar.vue';
import TutorChat from './TutorChat.vue';
import { useTutorStore } from '@/store/tutor';

/** 界面边缘常驻的卡通导师，点击唤醒对话 */
const tutor = useTutorStore();
const open = ref(false);
const chatRef = ref<InstanceType<typeof TutorChat> | null>(null);

const TIPS = ['有问题问我吧！', '今天的任务完成了吗？', '想听个小故事吗？', '点我一下试试～'];
const tip = ref('');
let timer = 0;
let hideTimer = 0;
const showTip = () => {
    tip.value = TIPS[Math.floor(Math.random() * TIPS.length)];
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => (tip.value = ''), 5000);
};

let greeted = false;
const toggle = () => {
    open.value = true;
    tip.value = '';
    // 第一次打开时朗读欢迎语
    if (!greeted) {
        greeted = true;
        chatRef.value?.greetAloud();
    }
};

onMounted(() => {
    window.setTimeout(showTip, 1500);
    timer = window.setInterval(showTip, 60000);
});
onBeforeUnmount(() => {
    window.clearInterval(timer);
    window.clearTimeout(hideTimer);
});
</script>

<style scoped>
.tutor-widget {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 1500;
}
.launcher {
    position: relative;
    border: none;
    background: var(--sb-surface);
    border-radius: 50%;
    padding: 6px;
    box-shadow: 0 6px 20px rgba(247, 103, 7, 0.28);
    cursor: pointer;
    transition: transform 0.2s;
}
.launcher:hover {
    transform: scale(1.08) rotate(-4deg);
}
.tip {
    position: absolute;
    right: 92px;
    bottom: 26px;
    white-space: nowrap;
    background: var(--sb-surface);
    color: #3d2c1a;
    border: 2px solid var(--sb-primary-border);
    border-radius: 16px 16px 4px 16px;
    padding: 6px 12px;
    font-size: 14px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    animation: tip-in 0.3s ease-out;
}
.panel {
    width: 380px;
    height: min(600px, calc(100vh - 40px));
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 16px 48px rgba(61, 44, 26, 0.25);
    border: 3px solid var(--sb-primary-border);
}
.panel-enter-active,
.panel-leave-active {
    transition: transform 0.25s ease, opacity 0.25s ease;
    transform-origin: bottom right;
}
.panel-enter-from,
.panel-leave-to {
    transform: scale(0.6);
    opacity: 0;
}
@keyframes tip-in {
    from {
        transform: translateY(6px);
        opacity: 0;
    }
}
@media (max-width: 640px) {
    .tutor-widget {
        right: 12px;
        bottom: 12px;
    }
    .panel {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        border-radius: 0;
        border: none;
    }
}
</style>
