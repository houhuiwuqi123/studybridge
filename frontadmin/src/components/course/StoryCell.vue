<template>
    <span class="story-cell">
        <n-tag size="small" :type="STORY_STATE[state].type" :bordered="false" :title="row?.error || row?.title || ''">📖 {{ done ? row?.title || '故事' : STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done" size="small" :type="STORY_STATE[state].type" :bordered="false">{{ STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done && row?.error" size="small" type="error" :bordered="false" :title="row.error">重新生成没写成（还是原来的故事）</n-tag>
        <n-tag v-if="scenes.length" size="small" :bordered="false" :title="scenes.map((s) => `${s.name}：${s.desc}`).join('\n')">缺插图 {{ scenes.length }}</n-tag>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text type="primary" @click="api.preview(row!)">预览</n-button>
        <n-button v-if="state === 'draft'" size="tiny" text type="success" @click="api.confirm(row!, true)">确认</n-button>
        <n-button v-if="state === 'confirmed'" size="tiny" text @click="api.confirm(row!, false)">取消确认</n-button>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text @click="emit('edit', row!)">改脚本</n-button>
        <n-button v-if="state !== 'working'" size="tiny" text :loading="api.busy.value[key]" :disabled="!api.modelReady.value" :title="api.modelReady.value ? '' : '还没有配置大模型'" @click="regen">{{ state === 'none' ? '生成故事' : '重新生成' }}</n-button>
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useDialog } from 'naive-ui';
import { STORY_STATE, storyState, type CourseStoryApi } from './story';
import type { CourseStory } from '@/api/course';

/** 课程库里一课（或没有课的单元）的故事课：状态 + 生成 / 预览 / 确认 / 改脚本 */
const props = defineProps<{ api: CourseStoryApi; unitId: number; unitTitle: string; lessonId: number; lessonTitle: string }>();
const emit = defineEmits<{ edit: [row: CourseStory] }>();
const dialog = useDialog();

const row = computed(() => props.api.rowOf(props.unitTitle, props.lessonTitle));
const state = computed(() => storyState(row.value));
const done = computed(() => state.value === 'draft' || state.value === 'confirmed');
const key = computed(() => props.api.keyOf(props.unitTitle, props.lessonTitle));
const scenes = computed<{ name: string; desc: string }[]>(() => {
    try {
        const v = JSON.parse(row.value?.scenes || '[]');
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
});
function regen() {
    const go = () => props.api.make(props.unitId, props.lessonId, props.unitTitle, props.lessonTitle);
    if (state.value === 'none' || state.value === 'failed') return void go();
    dialog.warning({
        title: '重新生成',
        content: `重新写「${props.lessonTitle || props.unitTitle}」的故事：现在的故事${state.value === 'confirmed' ? '（已确认）' : ''}会被换掉，要重新预览、确认。`,
        positiveText: '重新生成',
        negativeText: '取消',
        onPositiveClick: go,
    });
}
</script>

<style scoped>
.story-cell {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
}
</style>
