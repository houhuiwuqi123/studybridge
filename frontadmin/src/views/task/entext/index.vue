<template>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-select v-model:value="bookId" :options="bookOptions" placeholder="英语教材" style="width: 220px" @update:value="loadUnits" />
            <n-select v-model:value="unitId" :options="unitOptions" placeholder="单元" style="width: 260px" @update:value="loadTexts" />
            <span class="spacer" />
            <n-button v-permission="'english:text:edit'" type="primary" :disabled="!unitId" @click="openForm()">录入课文</n-button>
        </div>
        <n-alert type="default" :show-icon="false" class="tip">
            对照孩子的课本录入课文，<b>只在自己家里使用</b>（同一个孩子的家长都能看到）。粘贴整段课文后会自动拆成句子并补上中文翻译草稿，请逐句核对。平台自带的是按单元主题编写的原创演示短文，不是教材原文。
        </n-alert>

        <n-spin :show="loading">
            <div class="texts">
                <div v-for="t in texts" :key="t.id" class="text">
                    <div class="text-head">
                        <b class="en">{{ t.title }}</b>
                        <n-tag size="small" :bordered="false" :type="t.source === 'family' ? 'success' : 'default'">{{ t.source === 'family' ? '家庭录入' : '原创演示' }}</n-tag>
                        <span class="muted">{{ t.sentences.length }} 句 · {{ t.intro }}</span>
                        <span class="spacer" />
                        <template v-if="canEditText(t)">
                            <n-button size="small" text type="primary" @click="openForm(t)">修改</n-button>
                            <n-button size="small" text type="error" @click="remove(t)">删除</n-button>
                        </template>
                    </div>
                    <div class="lines">
                        <div v-for="(s, i) in t.sentences.slice(0, expanded.has(t.id) ? undefined : 3)" :key="i" class="line">
                            <span class="en"><b v-if="s.speaker">{{ s.speaker }}: </b>{{ s.en }}</span>
                            <span class="muted">{{ s.zh }}</span>
                        </div>
                        <n-button v-if="t.sentences.length > 3" text size="small" @click="toggle(t.id)">{{ expanded.has(t.id) ? '收起' : `展开全部 ${t.sentences.length} 句` }}</n-button>
                    </div>
                </div>
                <n-empty v-if="!texts.length && !loading" description="这个单元还没有课文" />
            </div>
        </n-spin>
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改课文' : '录入课文'" style="width: 860px; max-width: calc(100vw - 24px)" :mask-closable="false">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="标题" required>
                <n-input v-model:value="form.title" placeholder="如：Part A Let's talk" />
            </n-form-item>
            <n-form-item label="导读">
                <n-input v-model:value="form.intro" :maxlength="60" placeholder="一句话说说课文讲了什么（中文）" />
            </n-form-item>
            <n-form-item label="粘贴课文">
                <div class="raw">
                    <n-input v-model:value="raw" type="textarea" :autosize="{ minRows: 3, maxRows: 8 }" placeholder="每行一句或一段；对话可以写成“Tom: Hello! What's your name?”，会自动识别说话人" />
                    <n-button :loading="annotating" :disabled="!raw.trim()" @click="annotate">✨ 拆句并补翻译</n-button>
                </div>
            </n-form-item>
        </n-form>
        <div class="sec-head">
            <b>逐句核对（{{ form.sentences.length }} 句）</b>
            <span class="muted">翻译是自动生成的草稿，请改成通顺的中文</span>
        </div>
        <div class="rows">
            <div v-for="(s, i) in form.sentences" :key="i" class="row">
                <span class="no">{{ i + 1 }}</span>
                <n-input v-model:value="s.speaker" placeholder="说话人" style="width: 90px" />
                <div class="row-main">
                    <n-input v-model:value="s.en" placeholder="英文句子" class="en" />
                    <n-input v-model:value="s.zh" placeholder="中文翻译" />
                </div>
                <div class="ops">
                    <n-button size="tiny" quaternary @click="say(s.en)">🔊</n-button>
                    <n-button size="tiny" quaternary :disabled="i === 0" @click="move(i, -1)">↑</n-button>
                    <n-button size="tiny" quaternary type="error" @click="form.sentences.splice(i, 1)">✕</n-button>
                </div>
            </div>
            <n-button dashed size="small" @click="form.sentences.push({ speaker: '', en: '', zh: '' })">+ 加一句</n-button>
        </div>
        <div class="sec-head">
            <b>词义补充</b>
            <span class="muted">词典里没有或意思不对的词，每行写“单词=中文”，如 crayon=蜡笔</span>
        </div>
        <n-input v-model:value="glossText" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="可选" />
        <template #footer>
            <n-space justify="end">
                <n-button @click="formShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="save">保存</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import { annotateText, removeText, saveText, textsForEdit, type EnSentence, type EnText } from '@/api/english';
import { bookDetail, listBooks, type CourseBookItem, type CourseUnitTree } from '@/api/course';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { speak } from '@/utils/speech';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();
const say = (t: string) => t.trim() && speak(t, { lang: 'en-US', rate: 0.85 });

const books = ref<CourseBookItem[]>([]);
const bookId = ref<number | null>(null);
const units = ref<CourseUnitTree[]>([]);
const unitId = ref<number | null>(null);
const texts = ref<EnText[]>([]);
const loading = ref(false);
const expanded = ref(new Set<number>());
const bookOptions = computed(() => books.value.map((b) => ({ label: `${b.cover} ${b.title}`, value: b.id })));
const unitOptions = computed(() => units.value.map((u) => ({ label: [u.no, u.title].filter(Boolean).join(' · '), value: u.id })));
const toggle = (id: number) => {
    const s = new Set(expanded.value);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    expanded.value = s;
};
const canEditText = (t: EnText) => store.can('english:text:edit') && (t.source === 'family' ? t.created_by === store.user?.id : store.isSuper);

const loadUnits = async () => {
    units.value = bookId.value ? (await bookDetail(bookId.value)).units : [];
    unitId.value = units.value[0]?.id ?? null;
    await loadTexts();
};
const loadTexts = async () => {
    if (!unitId.value) {
        texts.value = [];
        return;
    }
    loading.value = true;
    try {
        texts.value = await textsForEdit(unitId.value);
    } finally {
        loading.value = false;
    }
};
(async () => {
    await family.load().catch(() => undefined);
    books.value = await listBooks({ subject: 'english' });
    bookId.value = (books.value.find((b) => b.grade === family.current?.grade) ?? books.value[0])?.id ?? null;
    await loadUnits();
})();

// ---------------------------------------------------------------- 编辑
const formShow = ref(false);
const saving = ref(false);
const annotating = ref(false);
const form = ref<{ id: number; title: string; intro: string; sentences: EnSentence[] }>({ id: 0, title: '', intro: '', sentences: [] });
const raw = ref('');
const glossText = ref('');
const openForm = (t?: EnText) => {
    form.value = t ? { id: t.id, title: t.title, intro: t.intro, sentences: t.sentences.map((s) => ({ ...s })) } : { id: 0, title: '', intro: '', sentences: [] };
    glossText.value = t ? Object.entries(t.glossary).map(([k, v]) => `${k}=${v}`).join('\n') : '';
    raw.value = '';
    formShow.value = true;
};
const annotate = async () => {
    annotating.value = true;
    try {
        const r = await annotateText(raw.value);
        form.value.sentences.push(...r.sentences);
        raw.value = '';
        message.success(`拆出 ${r.sentences.length} 句，请核对翻译`);
    } finally {
        annotating.value = false;
    }
};
const move = (i: number, d: number) => {
    const [x] = form.value.sentences.splice(i, 1);
    form.value.sentences.splice(i + d, 0, x);
};
const save = async () => {
    const f = form.value;
    const sentences = f.sentences.map((s) => ({ speaker: s.speaker.trim(), en: s.en.trim(), zh: s.zh.trim() })).filter((s) => s.en);
    if (!f.title.trim()) return message.warning('请填写标题');
    if (!sentences.length) return message.warning('课文至少要有一句');
    if (sentences.some((s) => !s.zh)) return message.warning('还有句子没有中文翻译');
    const glossary: Record<string, string> = {};
    for (const line of glossText.value.split('\n')) {
        const [k, ...v] = line.split('=');
        if (k?.trim() && v.join('=').trim()) glossary[k.trim().toLowerCase()] = v.join('=').trim();
    }
    saving.value = true;
    try {
        await saveText({ id: f.id || undefined, unit_id: unitId.value!, title: f.title.trim(), intro: f.intro.trim(), sentences, glossary });
        message.success('已保存');
        formShow.value = false;
        loadTexts();
    } finally {
        saving.value = false;
    }
};
const remove = (t: EnText) =>
    dialog.warning({
        title: '删除课文',
        content: `确定删除「${t.title}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeText(t.id);
            message.success('已删除');
            loadTexts();
        },
    });
</script>

<style scoped>
.toolbar {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    margin-bottom: 12px;
}
.spacer {
    flex: 1;
}
.tip {
    margin-bottom: 12px;
    font-size: 13px;
}
.en {
    font-family: var(--sb-font-en);
}
.texts {
    display: grid;
    gap: 12px;
}
.text {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.text-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.text-head b {
    font-size: 16px;
}
.lines {
    display: grid;
    gap: 4px;
}
.line {
    display: flex;
    flex-direction: column;
    background: var(--sb-fill-2);
    border-radius: 8px;
    padding: 6px 10px;
}
.raw {
    width: 100%;
    display: grid;
    gap: 8px;
    justify-items: start;
}
.sec-head {
    display: flex;
    gap: 10px;
    align-items: baseline;
    flex-wrap: wrap;
    margin: 4px 0 8px;
}
.rows {
    display: grid;
    gap: 8px;
    max-height: 40vh;
    overflow-y: auto;
    margin-bottom: 14px;
}
.row {
    display: flex;
    gap: 8px;
    align-items: flex-start;
}
.no {
    width: 22px;
    margin-top: 6px;
    color: var(--sb-text-3);
    font-size: 12px;
    text-align: right;
}
.row-main {
    flex: 1;
    display: grid;
    gap: 4px;
}
.ops {
    display: flex;
}
</style>
