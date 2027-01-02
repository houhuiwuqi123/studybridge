<template>
    <!-- naive 外壳（架构师 ARCH 11.2 / 11.4 第 5 条）：复用的游戏、实验、AI 导师里调 useMessage，要 naive 的 provider；
         这一块只在孩子点开这几样时才取，第一次打开探索舱不带 naive -->
    <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme-overrides="theme.overrides">
        <n-message-provider>
            <n-dialog-provider>
                <TrainBot v-if="kind === 'trainbot'" :child-id="childId" @done="emit('done')" />
                <RoverGame v-else-if="kind === 'rover-levels'" mode="levels" :start-level="level" :child-id="childId" :me="me" @done="emit('done')" />
                <RoverGame v-else-if="kind === 'rover-studio'" mode="studio" :child-id="childId" :me="me" @done="emit('done')" />
                <LabPlayer v-else-if="kind === 'lab' && lab" :show="true" :child-id="childId" :challenge="lab" @close="emit('close')" @change="emit('change')" />
                <MentorChat v-else-if="kind === 'mentor' && send" :send="send" :ethics="ethics" :knowledge-label="knowledgeLabel ?? ''" finish-label="做完啦 ✦" :busy="busy" @finish="emit('finish', $event)" />
            </n-dialog-provider>
        </n-message-provider>
    </n-config-provider>
</template>

<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import { dateZhCN, zhCN } from 'naive-ui';
import { useThemeStore } from '@/store/theme';
import type { LabChallengeItem } from '@/api/lab';
import '@/views/adminGlobals.css';

const TrainBot = defineAsyncComponent(() => import('@/components/lab/TrainBot.vue'));
const RoverGame = defineAsyncComponent(() => import('@/components/lab/RoverGame.vue'));
const LabPlayer = defineAsyncComponent(() => import('@/components/lab/LabPlayer.vue'));
const MentorChat = defineAsyncComponent(() => import('@/components/lab/MentorChat.vue'));

defineProps<{
    kind: 'trainbot' | 'rover-levels' | 'rover-studio' | 'lab' | 'mentor';
    childId: number;
    me: { name: string; avatar: string };
    level?: number;
    lab?: LabChallengeItem | null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    send?: (b: any) => Promise<any>;
    ethics?: boolean;
    knowledgeLabel?: string;
    busy?: boolean;
}>();
const emit = defineEmits<{ done: []; close: []; change: []; finish: [text?: string] }>();
const theme = useThemeStore();
</script>
