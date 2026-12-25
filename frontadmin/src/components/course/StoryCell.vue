<template>
    <span class="story-cell">
        <n-tag size="small" :type="STORY_STATE[state].type" :bordered="false" :title="mainTitle">{{ state === 'board' ? '🧑‍🏫' : '📖' }} {{ done ? row?.title || '故事' : STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done" size="small" :type="STORY_STATE[state].type" :bordered="false">{{ STORY_STATE[state].label }}</n-tag>
        <n-tag v-if="done && row?.error" size="small" :type="boardHint ? 'default' : 'error'" :bordered="false" :title="row.error">{{ boardHint ? '重新拆解后建议用白板课（还是原来的故事）' : '重新生成没写成（还是原来的故事）' }}</n-tag>
        <n-tag v-if="done && vs && vs.total" size="small" :type="voiceType" :bordered="false" :title="voiceTitle">🔊 {{ voiceLabel }}</n-tag>
        <n-tag v-if="scenes.length" size="small" :bordered="false" :title="scenes.map((s) => `${s.name}：${s.desc}`).join('\n')">缺插图 {{ scenes.length }}</n-tag>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text type="primary" @click="api.preview(row!)">预览</n-button>
        <n-button v-if="state === 'draft'" size="tiny" text type="success" @click="api.confirm(row!, true)">上线</n-button>
        <n-button v-if="state === 'confirmed'" size="tiny" text title="孩子的课本里先不显示这一课" @click="api.confirm(row!, false)">下线</n-button>
        <n-button v-if="state === 'draft' || state === 'confirmed'" size="tiny" text @click="emit('edit', row!)">改脚本</n-button>
        <n-button v-if="done && row!.confirmed && api.cosyReady.value && vs && vs.ready < vs.total && !vs.queued && !vs.working" size="tiny" text type="primary" @click="api.voice(row!)">合成声音</n-button>
        <n-button v-if="row?.has_outline && state !== 'working'" size="tiny" text @click="emit('outline', { row: row!, unitId, lessonId })">拆解单</n-button>
        <n-button v-if="state === 'board'" size="tiny" text type="primary" :loading="api.busy.value[key]" :disabled="!api.modelReady.value" @click="api.make(unitId, lessonId, unitTitle, lessonTitle, false, true)">还是写故事</n-button>
        <n-button v-if="state !== 'working'" size="tiny" text :loading="api.busy.value[key]" :disabled="!api.modelReady.value" :title="api.modelReady.value ? '' : '还没有配置大模型'" @click="regen">{{ state === 'none' ? '生成故事' : '重新生成' }}</n-button>
        <!-- 程序核对出要人看的地方放在这一行最后，点开看细节（程序已改正的不显示） -->
        <n-popover v-if="done && checks.length" v-model:show="checkOpen" trigger="click" placement="bottom-end" style="max-width: 520px">
            <template #trigger>
                <span class="check-tip" role="button" :title="`有 ${checks.length} 处要核对，点开看`"><span class="check-dot">!</span>核对</span>
            </template>
            <div v-for="(n, i) in checks" :key="i" class="check-line">{{ checks.length > 1 ? `${i + 1}. ` : '' }}{{ n.text }}</div>
            <div class="check-act">
                <n-button v-if="learnedCheck" size="tiny" type="warning" secondary @click="((checkOpen = false), emit('learned', row!))">写「今天我学会了」</n-button>
                <span v-if="checks.length > learnedCount" class="check-more">其他的：点「改脚本」手改，或「重新生成」</span>
            </div>
        </n-popover>
    </span>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue';
import { NButton, NSpace, useDialog } from 'naive-ui';
import { STORY_STATE, storyNotes, storyState, type CourseStoryApi } from './story';
import type { CourseStory } from '@/api/course';

/** 课程库里一课（或没有课的单元）的故事课：状态 + 生成 / 预览 / 上线、下线 / 改脚本 / 拆解单 */
const props = defineProps<{ api: CourseStoryApi; unitId: number; unitTitle: string; lessonId: number; lessonTitle: string }>();
const emit = defineEmits<{ edit: [row: CourseStory]; outline: [target: { row: CourseStory; unitId: number; lessonId: number }]; learned: [row: CourseStory] }>();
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
/** 声音（CosyVoice 3 提前合成）：点“合成声音”后在后台一句句合成，导出时带上 */
const vs = computed(() => row.value?.voice_stat);
const voiceLabel = computed(() => {
    const v = vs.value;
    if (!v) return '';
    if (v.ready >= v.total) return '声音齐了';
    return `${v.working ? '合成声音中' : v.queued ? '排队合成声音' : '声音'} ${v.ready}/${v.total}`;
});
const voiceType = computed(() => {
    const v = vs.value;
    if (!v) return 'default';
    if (v.ready >= v.total) return 'success';
    if (v.error) return 'error';
    return v.working || v.queued ? 'info' : 'default';
});
const voiceTitle = computed(() => {
    const v = vs.value;
    if (!v) return '';
    if (v.error) return `上次没合成完：${v.error}`;
    if (v.ready >= v.total) return '这一课要读的每句话都提前合成好了（CosyVoice 3），导出时一起带上';
    return `还有 ${v.total - v.ready} 句没合成（一句几十秒）。没合成的句子孩子端不出声` + (props.api.cosyReady.value ? '' : '。这台电脑的本地语音服务没装 CosyVoice，在做故事课的电脑上合成');
});
const checks = computed(() => notes.value.filter((n) => n.level === 'check'));
/** 和“今天我学会了”有关的（没写、太长、老师的话……）：在编辑框里写 */
const learnedCount = computed(() => checks.value.filter((n) => n.text.includes('今天我学会了')).length);
const learnedCheck = computed(() => learnedCount.value > 0);
const checkOpen = ref(false);

function regen() {
    const go = (redo = false) => props.api.make(props.unitId, props.lessonId, props.unitTitle, props.lessonTitle, redo);
    const name = props.lessonTitle || props.unitTitle;
    if (state.value === 'none' || (state.value === 'failed' && !row.value?.has_outline)) return void go();
    const lose = done.value ? '现在的故事会被换掉（新写好的直接上线，声音要重新合成）。' : '';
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
.check-tip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 8px 1px 3px;
    border-radius: 10px;
    background: #fff4e0;
    color: #c76a00;
    font-size: 12px;
    line-height: 18px;
    cursor: pointer;
}
.check-tip:hover {
    background: #ffe7bf;
}
.check-dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #f0a020;
    color: #fff;
    font-size: 10px;
    font-weight: 700;
}
.check-more {
    color: #999;
}
.check-act {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 8px;
    font-size: 12px;
}
.check-line {
    font-size: 13px;
    line-height: 1.7;
}
</style>
