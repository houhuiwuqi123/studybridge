<template>
    <n-modal :show="show" preset="card" :title="`今天我学会了：${row?.lesson_title || row?.unit_title || ''}`" style="width: 620px; max-width: calc(100vw - 24px)" @update:show="emit('update:show', $event)">
        <n-alert type="default" :show-icon="false" class="tip">
            故事讲完时学习助手一句一句读给孩子听。写 2～3 句，一个知识点一句，用孩子自己的话（像回家跟爸爸妈妈说“我今天学会了……”），最好带上故事里的例子；不写“了解、掌握、能够、本课”这类老师的话，也不写故事情节。只换这几句，故事别的地方不动。
        </n-alert>
        <!-- 没有合成服务的服务器（线上）：只看不改。改了孩子听不到，下次从本机导入还会被盖掉（产品 12-26） -->
        <n-alert v-if="readonly" type="warning" :show-icon="false" class="tip">
            这台服务器没有合成声音的服务，改了孩子会听不到；请在本机改好、合成声音后导出，再到这里导入。
        </n-alert>
        <n-spin :show="loading">
            <div class="lines">
                <div v-for="(_, i) in lines" :key="i" class="line">
                    <span class="no">{{ i + 1 }}</span>
                    <n-input v-model:value="lines[i]" :placeholder="i < 2 ? '必填' : '第 3 句可以不写'" :maxlength="max" show-count :clearable="!readonly" :readonly="readonly" />
                </div>
            </div>
        </n-spin>
        <template #footer>
            <n-space justify="space-between" align="center">
                <n-button v-if="!readonly" :disabled="!api.modelReady.value || loading" :loading="drafting" :title="api.modelReady.value ? '让大模型照拆解单和故事写一版，看过再保存' : '还没有配置大模型'" @click="draft">让大模型写一版</n-button>
                <span v-else />
                <n-space>
                    <n-button @click="emit('update:show', false)">{{ readonly ? '关闭' : '取消' }}</n-button>
                    <n-button v-if="!readonly" type="primary" :loading="saving" :disabled="loading" @click="save">保存</n-button>
                </n-space>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
import { draftStoryLearned, saveStoryLearned, storyLearned, type CourseStory } from '@/api/course';
import type { CourseStoryApi } from './story';

/** 故事课结尾的“今天我学会了”：手写或让大模型写一版，保存时只换这几句（上线的课自动补合成声音） */
const props = defineProps<{ show: boolean; api: CourseStoryApi; row: CourseStory | null }>();
const emit = defineEmits<{ 'update:show': [v: boolean] }>();
const message = useMessage();

const lines = ref(['', '', '']);
const max = ref(45);
const loading = ref(false);
const drafting = ref(false);
const saving = ref(false);

/** 没有合成服务（线上）：只看不改 */
const readonly = computed(() => !props.api.cosyReady.value);

const fill = (v: string[]) => (lines.value = [0, 1, 2].map((i) => v[i] || ''));

watch(
    () => [props.show, props.row?.id] as const,
    async ([on]) => {
        if (!on || !props.row) return;
        const id = props.row.id;
        fill([]);
        loading.value = true;
        try {
            const r = await storyLearned(id);
            // 读回来时框已经关了、或换成了别的课：不填（不然一保存就把这一课的句子存到别的课上）
            if (props.show && props.row?.id === id) {
                fill(r.lines);
                max.value = r.max;
            }
        } finally {
            loading.value = false;
        }
    },
);

async function draft() {
    if (!props.row) return;
    const id = props.row.id;
    drafting.value = true;
    try {
        const r = await draftStoryLearned(id);
        if (!props.show || props.row?.id !== id) return;
        fill(r.lines);
        message.info('写好了一版：看一看、改一改，再点保存');
    } finally {
        drafting.value = false;
    }
}

async function save() {
    if (!props.row) return;
    const v = lines.value.map((s) => s.trim()).filter(Boolean);
    if (v.length < 2) {
        message.warning('至少写 2 句');
        return;
    }
    saving.value = true;
    try {
        await saveStoryLearned(props.row.id, v);
        message.success(props.api.cosyReady.value && props.row.confirmed ? '已保存；这几句的声音在后台合成' : '已保存');
        emit('update:show', false);
        await props.api.load();
    } finally {
        saving.value = false;
    }
}
</script>

<style scoped>
.tip {
    margin-bottom: 14px;
    font-size: 13px;
}
.lines {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.line {
    display: flex;
    align-items: center;
    gap: 8px;
}
.no {
    width: 20px;
    color: #999;
    text-align: right;
}
</style>
