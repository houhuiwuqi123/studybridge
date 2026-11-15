<template>
    <n-card :bordered="false">
        <n-alert type="info" :show-icon="false" class="intro">
            主线任务覆盖校内必修课（语文 / 数学 / 英语）：把每周的教学大纲拆成 10~15 分钟的微知识点，孩子每天在「学习空间」逐个完成并打卡。
        </n-alert>
        <TaskTable ref="tableRef" track="main">
            <template #toolbar>
                <n-button v-permission="'task:main:split'" type="warning" :disabled="!family.currentId" @click="openSplit">✨ AI 拆解周大纲</n-button>
            </template>
        </TaskTable>
    </n-card>

    <n-modal v-model:show="splitShow" preset="card" title="AI 拆解周大纲" style="width: 920px; max-width: calc(100vw - 32px)" :mask-closable="false">
        <n-steps :current="step" size="small" style="margin-bottom: 20px">
            <n-step title="填写大纲" />
            <n-step title="调整知识点" />
        </n-steps>

        <n-form v-if="step === 1" label-placement="left" label-width="90">
            <n-grid :cols="3" :x-gap="16" responsive="self" item-responsive>
                <n-form-item-gi label="学科" span="3 600:1">
                    <n-select v-model:value="split.subject" :options="subjectOptions" />
                </n-form-item-gi>
                <n-form-item-gi label="年级" span="3 600:1">
                    <n-select v-model:value="split.grade" :options="GRADES" />
                </n-form-item-gi>
                <n-form-item-gi label="周次" span="3 600:1">
                    <n-select v-model:value="split.week_start" :options="weeks" />
                </n-form-item-gi>
                <n-form-item-gi label="单个时长" span="3 600:1">
                    <n-input-number v-model:value="split.minutes_min" :min="5" :max="split.minutes_max" style="width: 45%" />
                    <span style="margin: 0 6px">~</span>
                    <n-input-number v-model:value="split.minutes_max" :min="split.minutes_min" :max="30" style="width: 45%" />
                </n-form-item-gi>
                <n-form-item-gi label="练习题" :span="3">
                    <n-checkbox v-model:checked="split.gen_questions">同时为每个知识点生成 3~5 道练习题</n-checkbox>
                    <span class="muted" style="margin-left: 8px">{{ split.subject === 'english' ? '英语：单词卡、听写、跟读、选择题' : split.subject === 'math' ? '数学：选择、填空 / 计算题' : '语文：选择、听写、背诵检查、判断、朗读' }}，孩子做完自动打卡并计分</span>
                </n-form-item-gi>
                <n-form-item-gi label="本周大纲" :span="3">
                    <n-input
                        v-model:value="split.outline"
                        type="textarea"
                        :autosize="{ minRows: 8, maxRows: 16 }"
                        :maxlength="4000"
                        show-count
                        placeholder="粘贴课本目录、老师发的周计划或教学要求，例如：&#10;第三单元 分数的初步认识&#10;1. 认识几分之一&#10;2. 比较几分之一的大小&#10;3. 认识几分之几&#10;4. 同分母分数加减法"
                    />
                </n-form-item-gi>
            </n-grid>
        </n-form>

        <template v-else>
            <div class="split-head">
                <span>共 {{ items.length }} 个微知识点，合计 {{ totalMinutes }} 分钟，平均每天 {{ Math.round(totalMinutes / 5) }} 分钟（按 5 个学习日）<template v-if="questionTotal">，附带 {{ questionTotal }} 道练习题</template></span>
                <n-button size="small" @click="addItem">+ 添加一条</n-button>
            </div>
            <div class="items">
                <div v-for="(it, i) in items" :key="i" class="item">
                    <span class="idx">{{ i + 1 }}</span>
                    <div class="item-main">
                        <n-input v-model:value="it.title" placeholder="知识点名称" :maxlength="60" />
                        <n-input v-model:value="it.content" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" placeholder="学习目标 / 练习" :maxlength="500" />
                    </div>
                    <div class="item-side">
                        <n-select v-model:value="it.plan_date" :options="dayOptions" size="small" />
                        <n-input-number v-model:value="it.minutes" :min="5" :max="30" size="small">
                            <template #suffix>分</template>
                        </n-input-number>
                        <n-rate v-model:value="it.weight" size="small" />
                        <n-popover v-if="it.questions?.length" trigger="hover" placement="left" style="max-width: 360px">
                            <template #trigger>
                                <n-tag size="small" type="warning" :bordered="false" round>📝 {{ it.questions.length }} 道练习</n-tag>
                            </template>
                            <div v-for="(q, k) in it.questions" :key="k" class="q-preview">
                                {{ k + 1 }}. [{{ QUESTION_TYPES[q.type].label }}] {{ q.stem }}
                            </div>
                            <div class="muted" style="margin-top: 6px">保存后可在任务列表的「练习题」中修改</div>
                        </n-popover>
                    </div>
                    <n-button quaternary circle size="small" title="删除" @click="items.splice(i, 1)">✕</n-button>
                </div>
            </div>
            <n-form-item label="下发给" label-placement="left" style="margin-top: 12px">
                <n-select v-model:value="childIds" multiple :options="childSelect" placeholder="选择孩子" />
            </n-form-item>
        </template>

        <template #footer>
            <n-space justify="end">
                <n-button v-if="step === 2" @click="step = 1">上一步</n-button>
                <n-button @click="splitShow = false">取消</n-button>
                <n-button v-if="step === 1" type="warning" :loading="splitting" :disabled="split.outline.trim().length < 4" @click="runSplit">✨ 开始拆解</n-button>
                <n-button v-else type="primary" :loading="saving" :disabled="!items.length || !childIds.length" @click="saveSplit">保存 {{ items.length }} 个任务</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useMessage } from 'naive-ui';
import TaskTable from '@/components/TaskTable.vue';
import { batchAddTask, splitOutline, type SplitItem } from '@/api/study';
import { useFamilyStore } from '@/store/family';
import { GRADES, QUESTION_TYPES, addDays, md, subjectOptions, weekOptions, weekStart, weekday } from '@/utils/study';

const message = useMessage();
const family = useFamilyStore();
const tableRef = ref<InstanceType<typeof TaskTable> | null>(null);

const weeks = weekOptions(4, 2);
const splitShow = ref(false);
const step = ref(1);
const splitting = ref(false);
const saving = ref(false);
const split = reactive({ subject: 'math', grade: 3, week_start: weekStart(addDays(weekStart(), 7)), outline: '', minutes_min: 10, minutes_max: 15, gen_questions: true });
const items = ref<SplitItem[]>([]);
const childIds = ref<number[]>([]);

const childSelect = computed(() => family.children.map((c) => ({ label: `${c.avatar} ${c.nickname || c.name}`, value: c.id })));
const dayOptions = computed(() => Array.from({ length: 7 }, (_, i) => addDays(split.week_start, i)).map((d) => ({ label: `${weekday(d)} ${md(d)}`, value: d })));
const questionTotal = computed(() => items.value.reduce((s, i) => s + (i.questions?.length ?? 0), 0));
const totalMinutes = computed(() => items.value.reduce((s, i) => s + (i.minutes || 0), 0));

const openSplit = () => {
    split.grade = family.current?.grade ?? 3;
    childIds.value = family.currentId ? [family.currentId] : [];
    step.value = 1;
    splitShow.value = true;
};

const runSplit = async () => {
    splitting.value = true;
    try {
        const r = await splitOutline({ ...split, outline: split.outline.trim() });
        items.value = r.items;
        step.value = 2;
        if (!r.items.length) message.warning('没有拆解出知识点，请补充大纲内容后重试');
    } finally {
        splitting.value = false;
    }
};

const addItem = () => items.value.push({ title: '', content: '', minutes: split.minutes_max, weight: 3, plan_date: split.week_start });

const saveSplit = async () => {
    const valid = items.value.filter((i) => i.title.trim());
    saving.value = true;
    try {
        const r = await batchAddTask({ child_ids: childIds.value, track: 'main', subject: split.subject, week_start: split.week_start, items: valid });
        message.success(`已添加 ${r.added} 个任务`);
        splitShow.value = false;
        split.outline = '';
        tableRef.value?.reload();
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.intro {
    margin-bottom: 16px;
}
.split-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
    font-size: 13px;
    color: var(--sb-text-2);
}
.items {
    max-height: 52vh;
    overflow-y: auto;
    display: grid;
    gap: 10px;
}
.item {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px;
    border: 1px solid var(--sb-border);
    border-radius: 8px;
}
.idx {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 5px;
}
.item-main {
    flex: 1;
    display: grid;
    gap: 6px;
    min-width: 0;
}
.q-preview {
    font-size: 13px;
    padding: 2px 0;
}
.item-side {
    width: 150px;
    display: grid;
    gap: 6px;
}
@media (max-width: 640px) {
    .item {
        flex-wrap: wrap;
    }
    .item-side {
        width: 100%;
    }
}
</style>
