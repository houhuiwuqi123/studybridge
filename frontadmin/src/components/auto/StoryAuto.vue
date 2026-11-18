<template>
    <n-spin :show="loading">
        <div v-if="state" class="auto">
            <section class="lead">
                <div>
                    <b>🤖 故事自动补充</b>
                    <p>每天早上自动检查一次：哪个时代、中外哪一边故事少，就挑公版的历史故事、寓言、神话、成语来写，配好分段、思考题、年份，自动放到时间长河和地图上。家长不用一篇篇录。</p>
                </div>
                <n-switch v-model:value="state.setting.enabled" :disabled="!canEdit" @update:value="save"><template #checked>开</template><template #unchecked>关</template></n-switch>
            </section>

            <div class="grid">
                <section class="card">
                    <h4>规则</h4>
                    <div class="row">
                        <span>每周新增</span>
                        <n-input-number v-model:value="state.setting.per_week" :min="1" :max="10" size="small" style="width: 110px" :disabled="!canEdit" @update:value="save"><template #suffix>篇</template></n-input-number>
                    </div>
                    <n-checkbox v-model:checked="state.setting.fill_gaps" :disabled="!canEdit" @update:checked="save">先补故事少的时代和地区（让每个时代中外两边都有故事）</n-checkbox>
                    <n-checkbox v-model:checked="state.setting.by_interest" :disabled="!canEdit" @update:checked="save">按孩子的兴趣挑主题（孩子档案里的兴趣标签）</n-checkbox>
                    <div class="row">
                        <span>故事类型</span>
                        <n-select v-model:value="state.setting.categories" :options="storyCategoryOptions" multiple clearable size="small" placeholder="都可以" style="flex: 1; min-width: 200px" :disabled="!canEdit" @update:value="save" />
                    </div>
                    <div class="row">
                        <span>写好以后</span>
                        <n-radio-group v-model:value="state.setting.publish" size="small" :disabled="!canEdit" @update:value="save">
                            <n-radio-button value="review" label="先放进待审核" />
                            <n-radio-button value="auto" label="直接上架" />
                        </n-radio-group>
                    </div>
                    <p class="hint">历史故事涉及史实，建议先放进待审核，看一眼再上架。演示模式里写出来的是带分段和思考题的草稿骨架，接上大模型后才是完整故事。</p>
                </section>

                <section class="card">
                    <h4>现在</h4>
                    <div class="stat-row">
                        <div><b>{{ state.pending }}</b><span>篇待审核</span></div>
                        <div><b>{{ state.setting.enabled ? formatTime(state.next_at).slice(5, 16) : '—' }}</b><span>下次自动运行</span></div>
                    </div>
                    <div class="btns">
                        <n-button v-if="canEdit" type="primary" :loading="busy" :disabled="busy" @click="run">{{ busy ? runText : `立即补一批（${state.setting.per_week} 篇）` }}</n-button>
                        <n-button v-if="canEdit && state.pending" :loading="publishing" @click="publishAll">待审核的全部上架</n-button>
                    </div>
                    <p v-if="busy" class="bg-tip">✨ AI 正在后台写故事（每篇大约半分钟到一分钟），可以先去别的页面，写好了会出现在待审核里。</p>
                    <h4 class="log-title">运行记录</h4>
                    <div v-for="r in state.runs" :key="r.id" class="log">
                        <span class="muted">{{ formatTime(r.at).slice(5, 16) }} · {{ r.by === 'manual' ? '手动' : '定时' }}</span>
                        <span>{{ r.note }}</span>
                    </div>
                    <div v-if="!state.runs.length" class="muted">还没有运行过</div>
                </section>
            </div>
        </div>
    </n-spin>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
import { publishStories, runStoryAuto, saveStoryAuto, storyAuto, type StoryAutoState } from '@/api/auto';
import { listStories } from '@/api/story';
import { storyCategoryOptions } from '@/utils/story';
import { formatTime } from '@/utils/format';
import { useUserStore } from '@/store/user';

/** 故事管理 → 自动化：设置规则、立即运行、一键上架待审核 */
const emit = defineEmits<{ change: [] }>();
const message = useMessage();
const store = useUserStore();
const canEdit = computed(() => store.can('story:manage:add'));

const state = ref<StoryAutoState | null>(null);
const loading = ref(false);
const load = async () => {
    loading.value = true;
    try {
        state.value = await storyAuto();
    } finally {
        loading.value = false;
    }
};
onMounted(load);
const save = () => state.value && saveStoryAuto(state.value.setting).then(() => message.success('已保存'));

// 补一批在后台进行：这里只看进度（每 3 秒刷新一次），不占着页面
const running = ref(false);
const busy = computed(() => running.value || !!state.value?.running?.busy);
const runText = computed(() => {
    const r = state.value?.running;
    return r?.busy && r.total ? `正在写第 ${Math.min(r.done + 1, r.total)} / ${r.total} 篇…` : '正在写…';
});
let pollTimer = 0;
const poll = () => {
    window.clearTimeout(pollTimer);
    if (!busy.value) return;
    pollTimer = window.setTimeout(async () => {
        state.value = await storyAuto().catch(() => state.value);
        poll();
    }, 3000);
};
watch(busy, (b) => b && poll(), { immediate: true });
onBeforeUnmount(() => window.clearTimeout(pollTimer));
const run = async () => {
    running.value = true;
    poll();
    try {
        const r = await runStoryAuto();
        message.success(r.run.note);
        await load();
        emit('change');
    } finally {
        running.value = false;
    }
};
const publishing = ref(false);
const publishAll = async () => {
    publishing.value = true;
    try {
        const ids = (await listStories({ status: 0, page: 1, page_size: 500 })).list.filter((x) => x.status === 0).map((x) => x.id);
        const r = await publishStories(ids);
        message.success(`上架了 ${r.count} 篇`);
        await load();
        emit('change');
    } finally {
        publishing.value = false;
    }
};
</script>

<style scoped>
.auto {
    display: grid;
    gap: 14px;
}
.lead {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    background: var(--sb-primary-soft);
    border-radius: 14px;
    padding: 14px 18px;
}
.lead > div {
    flex: 1;
}
.lead p {
    margin: 4px 0 0;
    line-height: 1.7;
    color: var(--sb-text-2);
    font-size: 14px;
}
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
    gap: 14px;
    align-items: start;
}
.card {
    border: 1px solid var(--sb-border);
    border-radius: 14px;
    padding: 14px 16px;
    display: grid;
    gap: 10px;
}
h4 {
    margin: 0;
    font-size: 15px;
}
.row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.row > span:first-child {
    width: 64px;
    color: var(--sb-text-2);
    font-size: 14px;
}
.hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--sb-text-3);
}
.stat-row {
    display: flex;
    gap: 28px;
}
.stat-row div {
    display: grid;
}
.stat-row b {
    font-size: 22px;
    color: var(--sb-primary-strong);
}
.stat-row span {
    font-size: 12px;
    color: var(--sb-text-3);
}
.btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}
.bg-tip {
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--sb-primary, #7048e8);
}
.log-title {
    margin-top: 6px;
}
.log {
    display: grid;
    gap: 2px;
    font-size: 13px;
    line-height: 1.6;
    border-bottom: 1px dashed var(--sb-border-strong);
    padding-bottom: 6px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 12px;
}
</style>
