<template>
    <div class="batch-bar">
        <!-- 两个按钮并排、一样大；进度跟在后面一行写完，长说明放到鼠标悬停里，不把按钮挤下去 -->
        <n-button-group size="small">
            <template v-for="it in items" :key="it.what">
                <n-button v-if="!it.state?.running" :disabled="!it.ready" :title="it.ready ? it.tip : it.why" @click="story.startBatch(it.what)">{{ it.label }}</n-button>
                <n-button v-else type="warning" ghost :title="`点了以后${it.what === 'story' ? '写完手上这一课' : '合成完手上这一句'}就停，再点一次接着做`" @click="story.stopBatch(it.what)">⏹ 停止{{ it.short }}</n-button>
            </template>
        </n-button-group>
        <template v-for="it in items" :key="'s' + it.what">
            <span v-if="it.state" class="stat" :title="it.state.error || ''">
                <b>{{ it.short }}</b>
                <template v-if="it.state.running">
                    <n-progress type="line" :percentage="pct(it.state)" :show-indicator="false" :height="6" class="bar" />
                    {{ it.state.done + it.state.skipped + it.state.failed }}/{{ it.state.total }}<template v-if="it.state.current"> · {{ it.state.current }}</template>
                </template>
                <template v-else-if="it.state.finished">
                    {{ it.state.stopped ? '停在半路' : '做完了' }}：{{ it.state.done }} 课<template v-if="it.state.skipped">，跳过 {{ it.state.skipped }}</template><template v-if="it.state.failed">，<span class="err">没做成 {{ it.state.failed }}</span></template>
                </template>
                <span v-if="it.state.error" class="err">⚠ {{ it.state.error }}</span>
                <n-popover v-if="it.state.log.length" trigger="click" placement="bottom-start" style="max-width: 520px">
                    <template #trigger><n-button text size="tiny" type="primary">记录</n-button></template>
                    <div v-for="(l, i) in [...it.state.log].reverse()" :key="i" class="small">{{ l }}</div>
                </n-popover>
            </span>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { StoryBatch } from '@/api/course';
import type { CourseStoryApi } from './story';

/** 一键生成故事 / 一键合成声音（后端另起命令行进程做，页面照常用；做过的跳过，停了再点接着做） */
const props = defineProps<{ story: CourseStoryApi }>();

const pct = (s: StoryBatch) => (s.total ? Math.round(((s.done + s.skipped + s.failed) / s.total) * 100) : 0);
const items = computed(() => [
    {
        what: 'story' as const,
        label: '✨ 一键生成故事',
        short: '写故事',
        state: props.story.batch.value.story,
        ready: props.story.modelReady.value,
        why: '还没有配置大模型（「AI 模型管理」里添加）',
        tip: '这本书里还没有故事的课，一课一课生成（先拆课本再写）。已经写好的不动；写好的直接上线，可以去合成声音',
    },
    {
        what: 'voice' as const,
        label: '🔊 一键合成声音',
        short: '合成声音',
        state: props.story.batch.value.voice,
        ready: props.story.cosyReady.value,
        why: '这台电脑没开 CosyVoice（./local.sh cosy-setup 装一次，./local.sh start 一起启动）',
        tip: '上线的课，一句一句合成 CosyVoice 3 的声音（一句几十秒）。已经合成的跳过；合成的时候新写好的课也会带上',
    },
]);
</script>

<style scoped>
.batch-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin: 0 0 12px;
    font-size: 12px;
}
.stat {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--sb-muted, #888);
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
}
.stat b {
    color: var(--sb-text, #333);
    font-weight: 600;
}
.bar {
    width: 90px;
}
.small {
    font-size: 12px;
}
.err {
    color: #d03050;
}
</style>
