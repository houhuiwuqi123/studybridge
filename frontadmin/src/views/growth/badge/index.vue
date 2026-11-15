<template>
    <n-card :bordered="false">
        <n-tabs v-model:value="tab" type="line" animated @update:value="onTab">
            <n-tab-pane name="wall" :tab="`🏅 ${family.current ? (family.current.nickname || family.current.name) + '的' : ''}勋章墙`">
                <div class="wall-head">
                    已获得 <b>{{ earned.length }}</b> / {{ wall.length }} 枚勋章
                    <n-progress type="line" :percentage="wall.length ? Math.round((earned.length / wall.length) * 100) : 0" :show-indicator="false" color="#fab219" rail-color="#fff3bf" style="max-width: 240px" />
                </div>
                <n-spin :show="wallLoading">
                    <div class="wall">
                        <div v-for="b in wall" :key="b.id" class="medal" :class="{ locked: !b.earned_on }" :title="b.reason || b.description">
                            <span class="medal-icon" :style="{ borderColor: b.earned_on ? BADGE_LEVELS[b.level].color : '#dee2e6' }">{{ b.icon }}</span>
                            <b>{{ b.name }}</b>
                            <span class="medal-desc">{{ b.description }}</span>
                            <span v-if="b.earned_on" class="medal-date">{{ formatTime(b.earned_on).slice(0, 10) }} 获得</span>
                            <template v-else-if="b.rule !== 'manual'">
                                <n-progress type="line" :percentage="Math.min(100, Math.round((b.current / b.threshold) * 100))" :show-indicator="false" :height="6" color="#fab219" rail-color="#f1f3f5" />
                                <span class="medal-date">{{ b.current }}/{{ b.threshold }}{{ BADGE_RULES[b.rule].unit }}</span>
                            </template>
                            <span v-else class="medal-date">等待家长颁发</span>
                        </div>
                    </div>
                    <n-empty v-if="!wall.length && !wallLoading" description="还没有配置勋章" />
                </n-spin>
            </n-tab-pane>

            <n-tab-pane v-if="store.can('growth:badge:edit') || store.can('growth:badge:award')" name="manage" tab="勋章管理">
                <div class="toolbar">
                    <n-button v-permission="'growth:badge:edit'" type="primary" @click="openForm()">新增勋章</n-button>
                    <span class="muted" style="align-self: center">打卡后系统按规则自动颁发；「家长颁发」类勋章需要手动颁发</span>
                </div>
                <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: Badge) => r.id" :scroll-x="960" />
            </n-tab-pane>
        </n-tabs>
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改勋章' : '新增勋章'" style="width: 560px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
            <n-form-item label="图标" path="icon">
                <div class="icons">
                    <button v-for="i in ICONS" :key="i" type="button" :class="{ on: form.icon === i }" @click="form.icon = i">{{ i }}</button>
                </div>
            </n-form-item>
            <n-form-item label="名称" path="name">
                <n-input v-model:value="form.name" :maxlength="20" placeholder="如：坚持之星" />
            </n-form-item>
            <n-form-item label="说明">
                <n-input v-model:value="form.description" :maxlength="60" placeholder="如：连续打卡 7 天" />
            </n-form-item>
            <n-form-item label="等级">
                <n-radio-group v-model:value="form.level">
                    <n-radio-button v-for="(l, k) in BADGE_LEVELS" :key="k" :value="Number(k)" :label="l.label" />
                </n-radio-group>
            </n-form-item>
            <n-form-item label="获得条件">
                <n-select v-model:value="form.rule" :options="ruleOptions" style="width: 160px" />
                <n-select v-if="form.rule === 'subject'" v-model:value="form.subject" :options="subjectOptions" style="width: 120px; margin-left: 8px" />
                <n-input-number v-if="form.rule !== 'manual'" v-model:value="form.threshold" :min="1" :max="100000" style="width: 140px; margin-left: 8px">
                    <template #suffix>{{ BADGE_RULES[form.rule].unit }}</template>
                </n-input-number>
            </n-form-item>
            <n-form-item label="奖励积分">
                <n-input-number v-model:value="form.points" :min="0" :max="1000" />
            </n-form-item>
            <n-form-item label="启用">
                <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="formShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="save">确定</n-button>
            </n-space>
        </template>
    </n-modal>

    <n-modal v-model:show="awardShow" preset="card" :title="`颁发「${awardRow?.icon} ${awardRow?.name}」`" style="width: 480px; max-width: calc(100vw - 32px)">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="孩子">
                <n-select v-model:value="award.child_ids" multiple :options="childSelect" />
            </n-form-item>
            <n-form-item label="颁奖词">
                <n-input v-model:value="award.reason" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :maxlength="100" placeholder="如：今天主动帮奶奶做家务，真棒！" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="awardShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" :disabled="!award.child_ids.length" @click="saveAward">颁发</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue';
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import { addBadge, awardBadge, childBadges, editBadge, listBadge, removeBadge, type Badge } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { celebrate } from '@/utils/celebrate';
import { BADGE_LEVELS, BADGE_RULES, subjectMeta, subjectOptions } from '@/utils/study';

const ICONS = ['🏅', '🥇', '🏆', '🌟', '🔥', '📚', '🧮', '✍️', '🔤', '🎨', '🤖', '🚀', '🧭', '🌈', '💎', '🦉', '🌱', '🎯'];

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const tab = ref('wall');
const saving = ref(false);

// ---------------------------------------------------------------- 勋章墙
const wall = ref<(Badge & { earned_on: number; current: number; reason: string })[]>([]);
const wallLoading = ref(false);
const earned = computed(() => wall.value.filter((b) => b.earned_on));
const loadWall = async (id: number) => {
    wallLoading.value = true;
    try {
        // 已获得的排在前面
        wall.value = (await childBadges(id)).list.sort((a, b) => (b.earned_on ? 1 : 0) - (a.earned_on ? 1 : 0));
    } finally {
        wallLoading.value = false;
    }
};
const { family } = useCurrentChild(loadWall);
const childSelect = computed(() => family.children.map((c) => ({ label: `${c.avatar} ${c.nickname || c.name}`, value: c.id })));

// ---------------------------------------------------------------- 管理
const { list, loading, pagination, load } = usePagedTable<Badge>((p) => listBadge(p));
let managed = false;
const onTab = (v: string) => {
    if (v === 'manage' && !managed) {
        managed = true;
        load();
    }
};

const ruleText = (b: Badge) => {
    if (b.rule === 'manual') return '家长颁发';
    const r = BADGE_RULES[b.rule];
    return `${b.rule === 'subject' ? subjectMeta(b.subject).label : ''}${r.label} ${b.threshold} ${r.unit}`;
};

const columns: DataTableColumns<Badge> = [
    { title: '勋章', key: 'name', width: 180, render: (r) => h('span', null, [h('span', { style: 'font-size:22px;margin-right:6px' }, r.icon), r.name]) },
    { title: '等级', key: 'level', width: 70, render: (r) => h('span', { style: { color: BADGE_LEVELS[r.level].color, fontWeight: 600 } }, BADGE_LEVELS[r.level].label) },
    { title: '说明', key: 'description', minWidth: 160 },
    { title: '获得条件', key: 'rule', width: 180, render: ruleText },
    { title: '奖励积分', key: 'points', width: 90 },
    { title: '已颁发', key: 'awarded_count', width: 80 },
    { title: '状态', key: 'status', width: 70, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '启用' : '停用')) },
    {
        title: '操作',
        key: 'actions',
        width: 150,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('growth:badge:award') && h(NButton, { size: 'small', text: true, type: 'warning', onClick: () => openAward(r) }, () => '颁发'),
                store.can('growth:badge:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('growth:badge:edit') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

const ruleOptions = Object.entries(BADGE_RULES).map(([value, r]) => ({ label: r.label, value }));
const formShow = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({ id: 0, name: '', icon: '🏅', description: '', rule: 'streak' as Badge['rule'], subject: 'math', threshold: 7, points: 20, level: 1, status: 1 });
const form = reactive(emptyForm());
const rules: FormRules = { name: { required: true, message: '请输入名称', trigger: 'blur' } };
const openForm = (row?: Badge) => {
    Object.assign(form, emptyForm(), row ?? {});
    formShow.value = true;
};
const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            await (form.id ? editBadge(form) : addBadge(form));
            message.success('保存成功');
            formShow.value = false;
            load();
            if (family.currentId) loadWall(family.currentId);
        } finally {
            saving.value = false;
        }
    });
const remove = (row: Badge) =>
    dialog.warning({
        title: '删除勋章',
        content: `确定删除「${row.name}」吗？孩子已获得的这枚勋章也会一并移除。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeBadge([row.id]);
            message.success('已删除');
            load();
        },
    });

const awardShow = ref(false);
const awardRow = ref<Badge | null>(null);
const award = reactive({ child_ids: [] as number[], reason: '' });
const openAward = (row: Badge) => {
    awardRow.value = row;
    award.child_ids = family.currentId ? [family.currentId] : [];
    award.reason = '';
    awardShow.value = true;
};
const saveAward = async () => {
    if (!awardRow.value) return;
    saving.value = true;
    try {
        const r = await awardBadge({ badge_id: awardRow.value.id, ...award });
        message.success(r.awarded ? `已颁发给 ${r.awarded} 个孩子` : '所选孩子都已获得过这枚勋章');
        if (r.awarded) celebrate('badge', awardRow.value.icon);
        awardShow.value = false;
        load();
        if (family.currentId) loadWall(family.currentId);
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.wall-head {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
}
.wall {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 16px;
}
.medal {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
    padding: 16px 10px;
    border-radius: 14px;
    background: var(--sb-paper);
    border: 1px solid #fff3bf;
}
.medal.locked {
    background: var(--sb-fill-2);
    border-color: var(--sb-fill);
}
.medal.locked .medal-icon {
    filter: grayscale(1);
    opacity: 0.45;
}
.medal-icon {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    border: 5px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 36px;
    background: var(--sb-surface);
    margin-bottom: 4px;
}
.medal-desc {
    font-size: 12px;
    color: var(--sb-text-2);
}
.medal-date {
    font-size: 12px;
    color: var(--sb-text-3);
}
.medal .n-progress {
    width: 80%;
}
.icons {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.icons button {
    width: 38px;
    height: 38px;
    font-size: 20px;
    border-radius: 8px;
    border: 2px solid var(--sb-border);
    background: var(--sb-surface);
    cursor: pointer;
}
.icons button.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
</style>
