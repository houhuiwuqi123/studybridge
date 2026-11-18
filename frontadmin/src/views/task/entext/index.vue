<template>
    <n-card :bordered="false">
        <div class="toolbar">
            <div class="sum">
                <b>{{ total }}</b> 篇读物库 · <b>{{ withZh }}</b> 篇有整句翻译 · 词典 <b>{{ lib?.dict_words ?? 0 }}</b> 词 · 我家导入 <b>{{ lib?.mine.length ?? 0 }}</b> 篇
            </div>
            <span class="spacer" />
            <label v-if="canEdit" class="import-btn" :class="{ busy: importing }">
                <input ref="inputRef" type="file" accept=".txt,.pdf,text/plain,application/pdf" class="file-input" :disabled="importing" @change="onPick" />
                {{ importing ? '正在导入…' : '📥 导入读物（.txt / .pdf）' }}
            </label>
        </div>
        <n-alert type="default" :show-icon="false" class="tip">
            “英语精读”读的就是这里的内容。<b>读物库</b>是从公版、开源素材采集来的分级读物（由易到难），所有家庭可见，不需要录入；每个单词的释义和音标来自开源词典，自动匹配。 想读别的内容（比如孩子课本上的课文），把它存成
            <b>.txt 文件</b>导入：第一行是标题，后面一行一句；一行里用 <code>|</code> 隔开可以带上中文（<code>Hello! | 你好！</code>），<code>Tom: Hello!</code> 会识别成对话。也可以直接导入 <b>PDF</b>（英文绘本、分级读物的电子版）：自动读出里面的英文并拆成句子，太长的按每 40 句分成几篇；扫描成图片的 PDF 读不出文字。导入的只有自己家能看到。
        </n-alert>

        <n-spin :show="loading">
            <!-- 我家导入的 -->
            <div v-if="lib?.mine.length" class="series">
                <div class="s-head">
                    <b>🏠 我家的读物</b>
                    <span class="muted">只有自己家能看到</span>
                </div>
                <div class="rows">
                    <div v-for="t in lib.mine" :key="t.id" class="row">
                        <span class="r-title en">{{ t.title }}</span>
                        <span class="muted">{{ t.sentence_count }} 句{{ t.has_zh ? ' · 有翻译' : '' }}</span>
                        <span class="spacer" />
                        <n-button size="tiny" text type="primary" @click="preview(t.id)">预览</n-button>
                        <n-button v-if="canEdit" size="tiny" text type="error" @click="remove(t.id, t.title)">删除</n-button>
                    </div>
                </div>
            </div>

            <!-- 读物库 -->
            <div v-for="s in lib?.series ?? []" :key="s.key" class="series">
                <button type="button" class="s-head as-btn" :aria-expanded="open.has(s.key)" @click="toggle(s.key)">
                    <b>{{ s.title }}</b>
                    <span class="en muted">{{ s.en }}</span>
                    <n-tag size="tiny" :bordered="false" type="info">难度 {{ '★'.repeat(levelOf(s)) }}</n-tag>
                    <span class="muted">{{ s.texts.length }} 篇 · {{ s.texts.filter((t) => t.has_zh).length }} 篇有整句翻译</span>
                    <span class="spacer" />
                    <span class="muted">{{ open.has(s.key) ? '收起 ▲' : '看篇目 ▼' }}</span>
                </button>
                <div class="s-desc">{{ s.desc }} <span class="muted">来源：{{ s.license }}</span></div>
                <div v-if="open.has(s.key)" class="rows">
                    <div v-for="t in s.texts" :key="t.id" class="row">
                        <span class="r-title en">{{ t.title }}</span>
                        <span class="muted">{{ t.sentence_count }} 句</span>
                        <n-tag v-if="t.has_zh" size="tiny" :bordered="false" type="success">有翻译</n-tag>
                        <span class="spacer" />
                        <n-button size="tiny" text type="primary" @click="preview(t.id)">预览</n-button>
                    </div>
                </div>
            </div>
            <n-empty v-if="!loading && !lib?.series.length" description="读物库是空的，运行 scripts/en_collect.py 采集" />
        </n-spin>
    </n-card>

    <n-modal v-model:show="previewShow" preset="card" :title="current?.title" style="width: 640px; max-width: calc(100vw - 24px)">
        <div v-if="current" class="pv">
            <div class="muted">{{ current.origin || current.intro }}</div>
            <div v-for="(x, i) in current.sentences" :key="i" class="pv-s">
                <p class="en"><b v-if="x.speaker">{{ x.speaker }}: </b>{{ x.en }}</p>
                <p v-if="x.zh" class="muted">{{ x.zh }}</p>
            </div>
        </div>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import { listLibrary, previewText, removeText, saveText, type EnSentence, type EnText } from '@/api/english';
import { useUserStore } from '@/store/user';
import { pdfTextPages } from '@/utils/pdf';

/**
 * 英语读物：“英语精读”的内容来源
 *   读物库由 scripts/en_collect.py 从公版 / 开源素材采集，这里只读；家长自己的读物用 .txt / .pdf 文件导入，不手动录入
 */
const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const canEdit = computed(() => store.can('english:text:edit'));

type Lib = Awaited<ReturnType<typeof listLibrary>>;
const lib = ref<Lib | null>(null);
const loading = ref(false);
const total = computed(() => lib.value?.series.reduce((n, s) => n + s.texts.length, 0) ?? 0);
const withZh = computed(() => lib.value?.series.reduce((n, s) => n + s.texts.filter((t) => t.has_zh).length, 0) ?? 0);
const levelOf = (s: Lib['series'][number]) => s.texts[0]?.level || 1;
const open = ref(new Set<string>());
const toggle = (key: string) => {
    const s = new Set(open.value);
    if (s.has(key)) s.delete(key);
    else s.add(key);
    open.value = s;
};
const load = async () => {
    loading.value = true;
    try {
        lib.value = await listLibrary();
    } finally {
        loading.value = false;
    }
};

const previewShow = ref(false);
const current = ref<EnText | null>(null);
const preview = async (id: number) => {
    current.value = await previewText(id);
    previewShow.value = true;
};
const remove = (id: number, title: string) =>
    dialog.warning({
        title: '删除读物',
        content: `确定删除「${title}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeText(id);
            message.success('已删除');
            load();
        },
    });

// ---------------------------------------------------------------- 从 .txt / .pdf 导入
const inputRef = ref<HTMLInputElement | null>(null);
const importing = ref(false);
/** 文本 → 标题 + 句子：一行一句；一行有好几句的自动断开；“英文 | 中文”带翻译；“Tom: Hello!”识别说话人 */
const parseTxt = (raw: string, fileName: string) => {
    const lines = raw
        .replace(/^﻿/, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    let title = fileName.replace(/\.[^.]+$/, '');
    // 第一行不像一句话（没有句末标点、不带翻译）就当标题
    if (lines.length > 1 && !/[.!?。！？"”]$/.test(lines[0]) && !/[|\t]/.test(lines[0])) title = lines.shift()!;
    const sentences: EnSentence[] = [];
    for (const line of lines) {
        const [enPart, zhPart = ''] = line.split(/\s*[|\t]\s*/);
        if (!/[A-Za-z]/.test(enPart)) continue;
        const m = enPart.match(/^([A-Z][A-Za-z .']{0,18}):\s+(.+)$/);
        const speaker = m ? m[1] : '';
        const en = m ? m[2] : enPart;
        // 不带翻译的长行：按句末标点断成几句
        const parts = zhPart ? [en] : (en.match(/[^.!?]+[.!?]+["”']?|[^.!?]+$/g) ?? [en]).map((x) => x.trim()).filter(Boolean);
        parts.forEach((x, i) => sentences.push({ speaker: i ? '' : speaker, en: x, zh: zhPart }));
    }
    return { title, sentences };
};
/** 一篇最多多少句；PDF 太长时按这个数分成几篇 */
const PART_SIZE = 40;
const MAX_PARTS = 12;
/** PDF 每页的文字 → 英文句子：去掉页码和没有英文的行，把断开的行接起来，再按句末标点断句 */
const parsePdf = (pages: string[][]) => {
    const text = pages
        .flat()
        .filter((l) => /[A-Za-z]{2}/.test(l) && !/^(page\s*)?\d+$/i.test(l))
        .join('\n')
        // 行尾连字符断开的单词接回去，其余换行当空格
        .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
        .replace(/\n/g, ' ')
        .replace(/\s+/g, ' ');
    return (text.match(/[^.!?]+[.!?]+["”’']?|[^.!?]+$/g) ?? [])
        .map((x) => x.trim())
        // 太短的碎片（页眉、编号）和不含英文单词的不要
        .filter((x) => /[A-Za-z]{2}/.test(x) && x.length >= 4 && x.length <= 300)
        .map((en): EnSentence => ({ speaker: '', en, zh: '' }));
};
const importPdf = async (file: File) => {
    const pages = await pdfTextPages(file).catch(() => {
        throw new Error('这个文件打不开，请确认是 PDF');
    });
    const sentences = parsePdf(pages);
    if (!sentences.length) throw new Error('没有读到英文句子。扫描成图片的 PDF 读不出文字，请换成文字版');
    const name = file.name.replace(/\.[^.]+$/, '');
    const parts: EnSentence[][] = [];
    for (let i = 0; i < sentences.length && parts.length < MAX_PARTS; i += PART_SIZE) parts.push(sentences.slice(i, i + PART_SIZE));
    let firstId = 0;
    for (const [i, part] of parts.entries()) {
        const r = await saveText({ title: parts.length > 1 ? `${name}（${i + 1}/${parts.length}）` : name, intro: '', sentences: part, glossary: {}, unit_id: 0, origin: file.name });
        firstId ||= r.id;
    }
    const cut = sentences.length > PART_SIZE * MAX_PARTS;
    message.success(`导入了「${name}」：${parts.length} 篇，共 ${parts.reduce((n, x) => n + x.length, 0)} 句${cut ? `（文件太长，只导入了前 ${PART_SIZE * MAX_PARTS} 句）` : ''}`);
    await load();
    preview(firstId);
};
const onPick = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    importing.value = true;
    try {
        if (/\.pdf$/i.test(file.name)) {
            await importPdf(file);
            return;
        }
        if (!/\.txt$/i.test(file.name)) throw new Error('请选择 .txt 或 .pdf 文件（Word 里可以“另存为 → 纯文本”或“导出为 PDF”）');
        const buf = await file.arrayBuffer();
        let raw: string;
        try {
            raw = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch {
            raw = new TextDecoder('gbk').decode(buf);
        }
        const { title, sentences } = parseTxt(raw, file.name);
        if (!sentences.length) throw new Error('文件里没有读到英文句子');
        if (sentences.length > 80) throw new Error('一篇最多 80 句，太长的请分成几个文件');
        const r = await saveText({ title, intro: '', sentences, glossary: {}, unit_id: 0, origin: file.name });
        message.success(`导入了「${title}」，共 ${sentences.length} 句`);
        await load();
        preview(r.id);
    } catch (err) {
        message.error((err as Error).message || '导入失败');
    } finally {
        importing.value = false;
        if (inputRef.value) inputRef.value.value = '';
    }
};

load();
</script>

<style scoped>
.toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
}
.sum b {
    color: var(--sb-primary-strong);
    font-size: 16px;
}
.spacer {
    flex: 1;
}
.import-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    padding: 7px 16px;
    border-radius: 8px;
    background: var(--sb-primary);
    color: #fff;
    cursor: pointer;
    font-size: 14px;
}
.import-btn:hover,
.import-btn:focus-within {
    background: var(--sb-primary-strong);
}
.import-btn.busy {
    opacity: 0.6;
    cursor: progress;
}
.file-input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: inherit;
}
.tip {
    margin-bottom: 14px;
    font-size: 13px;
    line-height: 1.8;
}
.tip code {
    background: var(--sb-fill);
    border-radius: 4px;
    padding: 0 4px;
}
.series {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    margin-bottom: 12px;
    overflow: hidden;
}
.s-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 12px 14px 4px;
    width: 100%;
}
.s-head b {
    font-size: 15px;
}
.as-btn {
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
}
.s-desc {
    padding: 0 14px 12px;
    font-size: 13px;
    color: var(--sb-text-2);
}
.rows {
    border-top: 1px solid var(--sb-border);
    max-height: 360px;
    overflow: auto;
}
.row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 14px;
    font-size: 13px;
}
.row:nth-child(even) {
    background: var(--sb-fill-2);
}
.r-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
}
.pv {
    display: grid;
    gap: 10px;
    max-height: 60vh;
    overflow: auto;
}
.pv-s p {
    margin: 0;
    line-height: 1.7;
}
.pv-s .en {
    font-size: 16px;
}
</style>
