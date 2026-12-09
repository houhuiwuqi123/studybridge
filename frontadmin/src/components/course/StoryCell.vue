<template>
    <span class="story-cell">
        <n-tag size="small" :type="STORY_STATE[state].type" :bordered="false" :title="mainTitle">{{ state === 'board' ? '🧑‍🏫' : '📖' }} {{ done ? row?.title || '故事' : STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done" size="small" :type="STORY_STATE[state].type" :bordered="false">{{ STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done && row?.error" size="small" :type="boardHint ? 'default' : 'error'" :bordered="false" :title="row.error">{{ boardHint ? '重新拆解后建议用白板课（还是原来的故事）' : '重新生成没写成（还是原来的故事）' }}</n-tag>
        <n-tag v-if="done && checks.length" size="small" type="warning" :bordered="false" :title="checks.map((n) => n.text).join('\n')">要核对 {{ checks.length }} 处</n-tag>
        <n-tag v-if="done && fixes.length" size="small" type="info" :bordered="false" :title="fixes.map((n) => n.text).join('\n')">程序改正 {{ fixes.length }} 处</n-tag>
        <n-tag v-if="scenes.length" size="small" :bordered="false" :title="scenes.map((s) => `${s.name}：${s.desc}`).join('\n')">缺插图 {{ scenes.length }}</n-tag>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text type="primary" @click="api.preview(row!)">预览</n-button>
        <n-button v-if="state === 'draft'" size="tiny" text type="success" @click="api.confirm(row!, true)">确认</n-button>
        <n-button v-if="state === 'confirmed'" size="tiny" text @click="api.confirm(row!, false)">取消确认</n-button>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text @click="emit('edit', row!)">改脚本</n-button>
        <n-button v-if="row?.has_outline && state !== 'working'" size="tiny" text @click="emit('outline', { row: row!, unitId, lessonId })">拆解单</n-button>
        <n-button v-if="state === 'board'" size="tiny" text type="primary" :loading="api.busy.value[key]" :disabled="!api.modelReady.value" @click="api.make(unitId, lessonId, unitTitle, lessonTitle, false, true)">还是写故事</n-button>
        <n-button v-if="state !== 'working'" size="tiny" text :loading="api.busy.value[key]" :disabled="!api.modelReady.value" :title="api.modelReady.value ? '' : '还没有配置大模型'" @click="regen">{{ state === 'none' ? '生成故事' : '重新生成' }}</n-button>
    </span>
</template>

<script setup lang="ts">
import { computed, h } from 'vue';
import { NButton, NSpace, useDialog } from 'naive-ui';
import { STORY_STATE, storyNotes, storyState, type CourseStoryApi } from './story';
import type { CourseStory } from '@/api/course';

/** 课程库里一课（或没有课的单元）的故事课：状态 + 生成 / 预览 / 确认 / 改脚本 / 拆解单 */
const props = defineProps<{ api: CourseStoryApi; unitId: number; unitTitle: string; lessonId: number; lessonTitle: string }>();
const emit = defineEmits<{ edit: [row: CourseStory]; outline: [target: { row: CourseStory; unitId: number; lessonId: number }] }>();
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
const mainTitle = computed(() => (state.value === 'board' ? `${row.value?.error || ''}\n孩子的课本里这一课用白板课（讲一讲）` : row.value?.error || row.value?.title || ''));
/** 已有故事、重新生成时拆解单说更适合白板课（故事没换） */
const boardHint = computed(() => !!row.value?.error.startsWith('这一课更适合白板课'));
const notes = computed(() => storyNotes(row.value));
const checks = computed(() => notes.value.filter((n) => n.level === 'check'));
const fixes = computed(() => notes.value.filter((n) => n.level === 'fixed'));

function regen() {
    const go = (redo = false) => props.api.make(props.unitId, props.lessonId, props.unitTitle, props.lessonTitle, redo);
    const name = props.lessonTitle || props.unitTitle;
    if (state.value === 'none' || (state.value === 'failed' && !row.value?.has_outline)) return void go();
    const lose = done.value ? `现在的故事${state.value === 'confirmed' ? '（已确认）' : ''}会被换掉，要重新预览、确认。` : '';
    if (!row.value?.has_outline) {
        dialog.warning({ title: '重新生成', content: `重新写「${name}」的故事：${lose}`, positiveText: '重新生成', negativeText: '取消', onPositiveClick: () => void go() });
        return;
    }
    // 有拆解单：默认照它写（后台可能改过），也可以重新拆课本
    const d = dialog.warning({
        title: '重新生成',
        content: `重新写「${name}」的故事。${lose}`,
        action: () =>
            h(NSpace, { justify: 'end' }, () => [
                h(NButton, { onClick: () => d.destroy() }, () => '取消'),
                h(NButton, { onClick: () => (d.destroy(), go(true)) }, () => '重新拆课本再写'),
                h(NButton, { type: 'primary', onClick: () => (d.destroy(), go(false)) }, () => '照拆解单重写'),
            ]),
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
