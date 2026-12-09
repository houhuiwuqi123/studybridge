<template>
    <n-modal :show="show" preset="card" :title="`拆解单：${target?.row.lesson_title || target?.row.unit_title || ''}`" style="width: 860px; max-width: calc(100vw - 24px)" @update:show="emit('update:show', $event)">
        <n-alert type="default" :show-icon="false" class="tip">
            写故事之前先把课本这一课拆成要教的知识点（只记教什么、教到多深，不抄课本原文和原题）。改好保存后，“照拆解单重写”就按这里写故事。
        </n-alert>
        <n-spin :show="loading">
            <div v-if="o" class="outline">
                <div class="field">
                    <div class="label">讲法</div>
                    <div class="fit">
                        <n-radio-group v-model:value="o.fit" size="small">
                            <n-radio-button value="story">📖 图画书故事</n-radio-button>
                            <n-radio-button value="board">🧑‍🏫 白板课</n-radio-button>
                        </n-radio-group>
                        <n-input v-model:value="o.fit_why" placeholder="为什么用这种讲法（一句话）" maxlength="120" style="flex: 1" />
                    </div>
                    <div v-if="o.fit === 'board'" class="muted small">选白板课：重新生成时不写故事，孩子的课本里这一课用白板课（讲一讲）；以后还能点“还是写故事”。</div>
                </div>
                <div class="field">
                    <div class="label">这一课教什么</div>
                    <n-input v-model:value="o.summary" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" maxlength="200" />
                </div>
                <div class="field">
                    <div class="label">
                        要教的知识点（按课本的顺序）
                        <n-button size="tiny" text type="primary" :disabled="o.points.length >= 8" @click="o.points.push({ name: '', level: '理解', teach: '', examples: '', mistakes: '' })">＋ 加一个</n-button>
                    </div>
                    <div v-for="(p, i) in o.points" :key="i" class="point">
                        <div class="point-head">
                            <span class="no">{{ i + 1 }}</span>
                            <n-input v-model:value="p.name" placeholder="知识点" maxlength="40" style="flex: 1" />
                            <n-select v-model:value="p.level" :options="levels" style="width: 96px" />
                            <n-button size="small" quaternary :disabled="i === 0" title="往前挪" @click="move(i, -1)">↑</n-button>
                            <n-button size="small" quaternary :disabled="i === o.points.length - 1" title="往后挪" @click="move(i, 1)">↓</n-button>
                            <n-button size="small" quaternary type="error" :disabled="o.points.length <= 1" @click="o.points.splice(i, 1)">删除</n-button>
                        </div>
                        <n-input v-model:value="p.teach" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="要讲清楚什么（讲到多深）" maxlength="300" />
                        <n-input v-model:value="p.examples" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="课本的讲法（什么情境、什么样的例子，只记思路）" maxlength="300" />
                        <n-input v-model:value="p.mistakes" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" placeholder="孩子容易错在哪（故事里让角色先错一次再弄明白）" maxlength="200" />
                    </div>
                </div>
                <div class="field">
                    <div class="label">新词、术语</div>
                    <n-dynamic-tags v-model:value="o.words" :max="16" />
                </div>
                <div class="field">
                    <div class="label">课本插图想说明什么（一行一条）</div>
                    <n-input v-model:value="figures" type="textarea" :autosize="{ minRows: 1, maxRows: 5 }" />
                </div>
                <div class="field">
                    <div class="label">课后练习考的本领（一行一条，作业照这些出新题）</div>
                    <n-input v-model:value="exercises" type="textarea" :autosize="{ minRows: 1, maxRows: 6 }" />
                </div>
                <div class="field">
                    <div class="label">课本里可能有问题的地方（一行一条，故事里按正确的讲）</div>
                    <n-input v-model:value="issues" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" />
                </div>
            </div>
            <n-empty v-else-if="!loading" description="拆解单打不开，可以“重新生成”时选“重新拆课本再写”" />
        </n-spin>
        <template #footer>
            <n-space justify="end">
                <n-button @click="emit('update:show', false)">取消</n-button>
                <n-button :disabled="!o" :loading="saving" @click="save(false)">保存</n-button>
                <n-button type="primary" :disabled="!o || !api.modelReady.value" :loading="saving" @click="save(true)">{{ o?.fit === 'board' ? '保存并重新生成（不写故事）' : '保存并照它重写故事' }}</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import type { CourseStory, StoryOutline } from '@/api/course';
import type { CourseStoryApi } from './story';

/** 故事课的拆解单：看、改、保存（可以接着照它重写故事） */
const props = defineProps<{ show: boolean; api: CourseStoryApi; target: { row: CourseStory; unitId: number; lessonId: number } | null }>();
const emit = defineEmits<{ 'update:show': [v: boolean] }>();
const message = useMessage();
const dialog = useDialog();

const levels = ['了解', '理解', '掌握'].map((v) => ({ label: v, value: v }));
const o = ref<StoryOutline | null>(null);
const loading = ref(false);
const saving = ref(false);

watch(
    () => [props.show, props.target?.row.id] as const,
    async ([on]) => {
        if (!on || !props.target) return;
        o.value = null;
        loading.value = true;
        try {
            const v = await props.api.outline(props.target.row);
            if (v && props.show) {
                // 缺的字段补上，编辑框才好绑
                o.value = {
                    summary: v.summary || '',
                    points: (v.points || []).map((p) => ({ name: p.name || '', level: p.level || '理解', teach: p.teach || '', examples: p.examples || '', mistakes: p.mistakes || '' })),
                    words: v.words || [],
                    figures: v.figures || [],
                    exercises: (v.exercises || []).map((e) => ({ tests: e.tests || '', level: e.level || '' })),
                    issues: v.issues || [],
                    fit: v.fit === 'board' ? 'board' : 'story',
                    fit_why: v.fit_why || '',
                };
            }
        } finally {
            loading.value = false;
        }
    },
);

/** 一行一条的列表 */
const lines = (k: 'figures' | 'issues') =>
    computed({
        get: () => o.value?.[k].join('\n') ?? '',
        set: (v: string) => {
            if (o.value) o.value[k] = v.split('\n').map((s) => s.trim()).filter(Boolean);
        },
    });
const figures = lines('figures');
const issues = lines('issues');
/** 课后练习：一行一条，“（基础）”“（提高）”写在行尾 */
const exercises = computed({
    get: () => o.value?.exercises.map((e) => e.tests + (e.level ? `（${e.level}）` : '')).join('\n') ?? '',
    set: (v: string) => {
        if (!o.value) return;
        o.value.exercises = v
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => {
                const m = s.match(/^(.*?)（(基础|提高)）$/);
                return m ? { tests: m[1], level: m[2] } : { tests: s, level: '' };
            });
    },
});

function move(i: number, d: number) {
    const ps = o.value!.points;
    [ps[i], ps[i + d]] = [ps[i + d], ps[i]];
}

async function save(regen: boolean) {
    const t = props.target;
    if (!o.value || !t) return;
    const points = o.value.points.filter((p) => p.name.trim());
    if (!points.length) {
        message.warning('至少要有一个知识点');
        return;
    }
    const doSave = async () => {
        saving.value = true;
        try {
            await props.api.saveOutline(t.row, { ...o.value!, points });
            emit('update:show', false);
            if (regen) await props.api.make(t.unitId, t.lessonId, t.row.unit_title, t.row.lesson_title);
            else await props.api.load();
        } finally {
            saving.value = false;
        }
    };
    if (regen && t.row.status === 'done') {
        dialog.warning({
            title: '照拆解单重写故事',
            content: `现在的故事${t.row.confirmed ? '（已确认）' : ''}会被换掉，要重新预览、确认。`,
            positiveText: '保存并重写',
            negativeText: '取消',
            onPositiveClick: () => void doSave(),
        });
        return;
    }
    await doSave();
}
</script>

<style scoped>
.tip {
    margin-bottom: 12px;
}
.outline {
    display: flex;
    flex-direction: column;
    gap: 14px;
    max-height: 62vh;
    overflow-y: auto;
    padding-right: 4px;
}
.label {
    font-weight: 600;
    margin-bottom: 6px;
    display: flex;
    align-items: center;
    gap: 10px;
}
.point {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border-radius: 8px;
    background: var(--sb-fill, rgba(0, 0, 0, 0.03));
    margin-bottom: 8px;
}
.fit {
    display: flex;
    align-items: center;
    gap: 10px;
}
.muted.small {
    margin-top: 6px;
    font-size: 12px;
    opacity: 0.7;
}
.point-head {
    display: flex;
    align-items: center;
    gap: 6px;
}
.no {
    width: 22px;
    text-align: center;
    font-weight: 700;
    opacity: 0.6;
}
</style>
