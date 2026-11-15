<template>
    <n-card :bordered="false">
        <n-tabs v-model:value="tab" type="line" animated @update:value="onTab">
            <n-tab-pane name="list" tab="🎬 视频列表">
                <div class="toolbar">
                    <n-select v-model:value="query.subject" :options="videoSubjectOptions" clearable placeholder="学科" style="width: 130px" @update:value="search" />
                    <n-select v-model:value="query.source" :options="videoSourceOptions" clearable placeholder="来源" style="width: 130px" @update:value="search" />
                    <n-select v-model:value="query.series" :options="seriesOptions" clearable filterable placeholder="合集" style="width: 160px" @update:value="search" />
                    <n-input v-model:value="query.keyword" clearable placeholder="标题 / 简介" style="width: 180px" @keydown.enter="search" @clear="search" />
                    <n-button @click="search">查询</n-button>
                    <span class="spacer" />
                    <n-button v-permission="'video:manage:add'" type="primary" @click="openForm()">添加视频</n-button>
                </div>
                <n-alert type="default" :show-icon="false" class="copyright">
                    平台不抓取、不托管有版权的动画。请添加 <b>B 站上公开、允许外链播放</b> 的视频，或上传 <b>自己拥有版权</b> 的视频（自己录的讲解、孩子的作品等）。
                </n-alert>
                <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: VideoItem) => r.id" :scroll-x="1080" />
            </n-tab-pane>

            <n-tab-pane name="watches" tab="📊 观看记录">
                <div class="toolbar">
                    <span class="muted">按天汇总：孩子看了哪些视频、看了多久、答题成绩（顶部切换孩子）</span>
                </div>
                <n-data-table remote :columns="watchColumns" :data="watches" :loading="watchesLoading" :pagination="watchPagination" :row-key="(r: VideoWatch) => r.id" :scroll-x="760" />
            </n-tab-pane>

            <n-tab-pane name="setting" tab="⏳ 观看设置">
                <div v-if="!family.current" class="muted">请先在顶部选择一个孩子</div>
                <n-spin v-else :show="settingLoading">
                    <n-form label-placement="left" label-width="120" class="setting" :disabled="!store.can('video:setting:edit')">
                        <div class="setting-who">{{ family.current.avatar }} {{ family.current.nickname || family.current.name }} 的观看设置</div>
                        <n-form-item label="每天最多看">
                            <n-input-number v-model:value="setting.daily_minutes" :min="0" :max="240" :step="5" style="width: 150px"><template #suffix>分钟</template></n-input-number>
                            <span class="muted hint">0 表示不限制；到时间后视频暂停，已看完的视频仍然可以答题</span>
                        </n-form-item>
                        <n-form-item label="连续看多久休息">
                            <n-input-number v-model:value="setting.rest_minutes" :min="0" :max="60" style="width: 150px"><template #suffix>分钟</template></n-input-number>
                            <span class="muted hint">0 表示不提醒；到时间暂停，提醒孩子看看远处</span>
                        </n-form-item>
                        <n-form-item label="每次休息">
                            <n-input-number v-model:value="setting.rest_seconds" :min="5" :max="300" :step="5" style="width: 150px"><template #suffix>秒</template></n-input-number>
                            <span class="muted hint">休息结束后孩子点「继续看」（建议 20 秒以上，看 6 米外的地方）</span>
                        </n-form-item>
                        <n-form-item label="允许的来源">
                            <n-checkbox-group v-model:value="setting.sources">
                                <n-space>
                                    <n-checkbox v-for="o in videoSourceOptions" :key="o.value" :value="o.value" :label="o.label" />
                                </n-space>
                            </n-checkbox-group>
                        </n-form-item>
                        <n-alert type="warning" :show-icon="false" class="bili-tip">
                            B 站外链播放器播完后可能显示相关推荐，孩子点了会打开 B 站。如果不希望这样，可以只允许「上传文件」。
                        </n-alert>
                        <n-form-item label=" ">
                            <n-button v-permission="'video:setting:edit'" type="primary" :loading="settingSaving" @click="saveSetting">保存设置</n-button>
                        </n-form-item>
                    </n-form>
                </n-spin>
            </n-tab-pane>
        </n-tabs>
    </n-card>

    <!-- 编辑 -->
    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改视频' : '添加视频'" style="width: 880px; max-width: calc(100vw - 24px)" :mask-closable="false">
        <n-form label-placement="left" label-width="84" class="form">
            <n-form-item label="来源">
                <n-radio-group v-model:value="form.source">
                    <n-radio-button v-for="o in videoSourceOptions" :key="o.value" :value="o.value" :label="o.label" />
                </n-radio-group>
                <span class="muted hint">{{ VIDEO_SOURCES[form.source].tip }}</span>
            </n-form-item>

            <!-- B 站 -->
            <template v-if="form.source === 'bilibili'">
                <n-form-item label="B 站地址" required>
                    <n-input v-model:value="biliInput" placeholder="粘贴视频链接、BV 号或嵌入代码，如 https://www.bilibili.com/video/BV1xx411c7XX?p=2" @blur="applyBili" @keydown.enter="applyBili" />
                    <n-button style="margin-left: 8px" @click="applyBili">识别</n-button>
                </n-form-item>
                <div class="sub-row">
                    <template v-if="form.bvid">
                        <n-tag type="success" :bordered="false">{{ form.bvid }}</n-tag>
                        <span>第</span>
                        <n-input-number v-model:value="form.page" :min="1" :max="999" size="small" style="width: 90px" />
                        <span>P</span>
                        <a :href="bilibiliPage(form.bvid, form.page)" target="_blank" rel="noopener">在 B 站打开 ↗</a>
                        <n-button size="small" text type="primary" @click="biliPreview = !biliPreview">{{ biliPreview ? '收起预览' : '预览' }}</n-button>
                    </template>
                    <span v-else class="muted">还没有识别到 BV 号</span>
                </div>
                <div v-if="biliPreview && form.bvid" class="preview">
                    <iframe :src="bilibiliPlayer(form.bvid, form.page)" title="B 站预览" allowfullscreen allow="fullscreen" referrerpolicy="no-referrer-when-downgrade" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
                </div>
            </template>

            <!-- 上传 -->
            <template v-else>
                <n-form-item label="视频文件" required>
                    <div class="upload">
                        <n-button :loading="uploading" @click="fileRef?.click()">{{ form.file_url ? '重新上传' : '选择视频文件' }}</n-button>
                        <input ref="fileRef" type="file" :accept="ACCEPT_VIDEO" hidden @change="onFile" />
                        <span v-if="uploading" class="muted">上传中 {{ uploadPercent }}%</span>
                        <span v-else-if="form.file_url">📁 {{ form.file_name }} <span class="muted">· {{ fileSize(form.file_size) }}</span></span>
                        <span v-else class="muted">mp4 / webm，不超过 {{ fileSize(MAX_VIDEO_SIZE) }}</span>
                    </div>
                </n-form-item>
                <div v-if="form.file_url" class="preview">
                    <video :src="form.file_url" controls preload="metadata" />
                </div>
            </template>

            <div class="form-grid">
                <n-form-item label="标题" required>
                    <n-input v-model:value="form.title" :maxlength="40" placeholder="如：Short a：cat 和 hat" />
                </n-form-item>
                <n-form-item label="学科">
                    <n-select v-model:value="form.subject" :options="videoSubjectOptions" />
                </n-form-item>
                <n-form-item label="封面">
                    <n-input v-model:value="form.cover" :maxlength="4" placeholder="🎬" style="width: 70px" />
                    <n-input v-model:value="form.cover_url" placeholder="封面图片地址（可选）" style="margin-left: 8px" />
                </n-form-item>
                <n-form-item label="时长" required>
                    <n-input v-model:value="durationText" placeholder="如 4:05" style="width: 110px" @blur="applyDuration" />
                    <span class="muted hint">{{ form.source === 'upload' ? '上传后自动读取' : 'B 站读不到时长，请手动填写' }}；看到 80% 算看完</span>
                </n-form-item>
                <n-form-item label="合集">
                    <n-auto-complete v-model:value="form.series" :options="seriesOptions.map((o) => o.value).filter((s) => !form.series || s.includes(form.series))" placeholder="如：自然拼读入门（可选）" clearable />
                    <n-input-number v-model:value="form.episode" :min="0" :max="999" style="width: 110px; margin-left: 8px"><template #prefix>第</template><template #suffix>集</template></n-input-number>
                </n-form-item>
                <n-form-item label="适合">
                    <n-select v-model:value="form.grade_min" :options="GRADES" style="width: 100px" />
                    <span class="dash">~</span>
                    <n-select v-model:value="form.grade_max" :options="GRADES" style="width: 100px" />
                </n-form-item>
                <n-form-item label="积分">
                    <n-input-number v-model:value="form.points" :min="0" :max="100" style="width: 110px"><template #suffix>⭐</template></n-input-number>
                    <span class="muted hint">第一次看完（并答完题）获得</span>
                </n-form-item>
                <n-form-item label="状态">
                    <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0"><template #checked>上架</template><template #unchecked>下架</template></n-switch>
                </n-form-item>
            </div>
            <n-form-item label="简介">
                <n-input v-model:value="form.summary" :maxlength="80" placeholder="一句话简介，显示在视频卡片上" />
            </n-form-item>

            <div class="sec-head">
                <b>🔤 重点单词</b>
                <span class="muted">显示在视频下方，点一下就读；也是 AI 出题的依据</span>
            </div>
            <div class="rows">
                <div v-for="(w, i) in form.words" :key="i" class="row">
                    <n-input v-model:value="w.emoji" :maxlength="4" placeholder="🐱" style="width: 64px" />
                    <n-input v-model:value="w.word" placeholder="单词，如 cat" />
                    <n-input v-model:value="w.meaning" placeholder="释义，如 猫" />
                    <n-button quaternary size="small" @click="say(w.word)">🔊</n-button>
                    <n-button quaternary size="small" type="error" @click="form.words.splice(i, 1)">✕</n-button>
                </div>
                <n-button dashed size="small" @click="form.words.push({ word: '', meaning: '', emoji: '' })">+ 单词</n-button>
            </div>

            <div class="sec-head">
                <b>💬 重点句子</b>
                <span class="muted">填出现时间后，孩子点一下就能跳到那里（B 站会重新加载播放器）</span>
            </div>
            <div class="rows">
                <div v-for="(s, i) in form.sentences" :key="i" class="row">
                    <n-input :value="s.at === null ? '' : clock(s.at)" placeholder="1:05" style="width: 76px" @update:value="(v: string) => (s.at = parseClock(v))" />
                    <n-input v-model:value="s.text" placeholder="句子，如 The cat has a hat." />
                    <n-input v-model:value="s.meaning" placeholder="意思 / 说明（可选）" />
                    <n-button quaternary size="small" @click="say(s.text)">🔊</n-button>
                    <n-button quaternary size="small" type="error" @click="form.sentences.splice(i, 1)">✕</n-button>
                </div>
                <n-button dashed size="small" @click="form.sentences.push({ text: '', meaning: '', at: null })">+ 句子</n-button>
            </div>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="formShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="save">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 练习题 -->
    <n-modal v-model:show="questionShow" preset="card" :title="`练习题 · ${questionVideo?.title ?? ''}`" style="width: 820px; max-width: calc(100vw - 24px)" :mask-closable="false">
        <QuestionEditor v-if="questionShow && questionVideo" :video="questionVideo" @close="questionShow = false" @saved="onQuestionsSaved" />
    </n-modal>
</template>

<script setup lang="ts">
import { h, reactive, ref, watch } from 'vue';
import { NButton, NSpace, NSwitch, NTag, useDialog, useMessage, type DataTableColumns } from 'naive-ui';
import QuestionEditor from '@/components/practice/QuestionEditor.vue';
import {
    addVideo,
    editVideo,
    getVideoSetting,
    listVideoWatches,
    listVideos,
    removeVideo,
    saveVideoSetting,
    uploadVideoFile,
    videoDetail,
    videoSeries,
    type Video,
    type VideoItem,
    type VideoSetting,
    type VideoWatch,
} from '@/api/video';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { GRADES, subjectMeta } from '@/utils/study';
import { speak } from '@/utils/speech';
import {
    ACCEPT_VIDEO,
    MAX_VIDEO_SIZE,
    VIDEO_SOURCES,
    bilibiliPage,
    bilibiliPlayer,
    clock,
    fileSize,
    isShortLink,
    minutesText,
    parseBilibili,
    parseClock,
    readDuration,
    videoSourceOptions,
    videoSubjectOptions,
} from '@/utils/video';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();
const tab = ref('list');
const say = (text: string) => text.trim() && speak(text, { lang: /[一-龥]/.test(text) ? 'zh-CN' : 'en-US' });

// ---------------------------------------------------------------- 列表
const query = reactive<{ subject: string | null; source: string | null; series: string | null; keyword: string }>({ subject: null, source: null, series: null, keyword: '' });
const seriesOptions = ref<{ label: string; value: string }[]>([]);
const loadSeries = async () => (seriesOptions.value = (await videoSeries()).map((s) => ({ label: s, value: s })));
const { list, loading, pagination, load, search } = usePagedTable<VideoItem>((p) => listVideos({ ...p, ...query }));
load();
loadSeries();

const toggleStatus = async (r: VideoItem, v: number) => {
    await editVideo({ ...(await videoDetail(r.id)), status: v as 0 | 1 });
    r.status = v as 0 | 1;
    message.success(v ? '已上架' : '已下架');
};
const sourceCell = (r: VideoItem) => {
    if (r.source === 'bilibili') return r.bvid ? h('a', { href: bilibiliPage(r.bvid, r.page), target: '_blank', rel: 'noopener' }, `📺 ${r.bvid}${r.page > 1 ? ` P${r.page}` : ''}`) : h('span', { style: 'color:#e03131' }, '📺 未填 BV 号');
    return r.file_url ? h('span', null, `📁 ${fileSize(r.file_size)}`) : h('span', { style: 'color:#e03131' }, '📁 未上传文件');
};

const columns: DataTableColumns<VideoItem> = [
    {
        title: '视频',
        key: 'title',
        width: 270,
        render: (r) =>
            h('div', { class: 'cell-video' }, [
                h('span', { class: 'cell-cover', style: { background: `${subjectMeta(r.subject).color}1f` } }, r.cover),
                h('div', null, [h('b', null, r.title), h('div', { class: 'cell-sum' }, r.series ? `${r.series}${r.episode ? ` · 第 ${r.episode} 集` : ''}` : r.summary)]),
            ]),
    },
    { title: '学科', key: 'subject', width: 90, render: (r) => h('span', { style: { color: subjectMeta(r.subject).color } }, `${subjectMeta(r.subject).emoji} ${subjectMeta(r.subject).label}`) },
    { title: '来源', key: 'source', width: 150, render: sourceCell },
    { title: '时长', key: 'duration', width: 70, render: (r) => clock(r.duration) },
    { title: '年级', key: 'grade', width: 90, render: (r) => `${r.grade_min}~${r.grade_max} 年级` },
    { title: '内容', key: 'words', width: 130, render: (r) => `${r.words.length} 词 · ${r.sentences.length} 句 · ${r.question_count} 题` },
    { title: '观看', key: 'view_count', width: 60 },
    {
        title: '状态',
        key: 'status',
        width: 80,
        render: (r) =>
            store.can('video:manage:edit')
                ? h(NSwitch, { size: 'small', value: r.status, checkedValue: 1, uncheckedValue: 0, onUpdateValue: (v: number) => toggleStatus(r, v) })
                : h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '上架' : '下架')),
    },
    {
        title: '操作',
        key: 'actions',
        width: 150,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('video:manage:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('video:manage:edit') && h(NButton, { size: 'small', text: true, onClick: () => openQuestions(r) }, () => '练习题'),
                store.can('video:manage:remove') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

const remove = (r: VideoItem) =>
    dialog.warning({
        title: '删除视频',
        content: `确定删除「${r.title}」吗？它的练习题会一起删除，孩子的观看记录会保留。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeVideo(r.id);
            message.success('已删除');
            load();
        },
    });

// ---------------------------------------------------------------- 编辑
type Form = Omit<Video, 'view_count' | 'created_on'>;
const empty = (): Form => ({
    id: 0,
    title: '',
    cover: '🎬',
    cover_url: '',
    summary: '',
    subject: 'english',
    source: 'bilibili',
    bvid: '',
    page: 1,
    file_url: '',
    file_name: '',
    file_size: 0,
    duration: 0,
    series: '',
    episode: 0,
    grade_min: 1,
    grade_max: 6,
    points: 5,
    words: [],
    sentences: [],
    status: 1,
});
const formShow = ref(false);
const saving = ref(false);
const form = ref<Form>(empty());
const biliInput = ref('');
const biliPreview = ref(false);
const durationText = ref('');

const openForm = async (r?: VideoItem) => {
    form.value = empty();
    if (r) form.value = JSON.parse(JSON.stringify(await videoDetail(r.id)));
    biliInput.value = form.value.bvid ? bilibiliPage(form.value.bvid, form.value.page) : '';
    biliPreview.value = false;
    durationText.value = form.value.duration ? clock(form.value.duration) : '';
    formShow.value = true;
};
const applyBili = () => {
    const s = biliInput.value.trim();
    if (!s) return;
    const r = parseBilibili(s);
    if (r) Object.assign(form.value, r);
    else message.warning(isShortLink(s) ? 'b23.tv 短链接无法识别，请在浏览器打开后复制地址栏里的完整链接' : '没有找到 BV 号，请检查链接');
};
const applyDuration = () => {
    const v = parseClock(durationText.value);
    if (v === null) {
        if (durationText.value.trim()) message.warning('时长格式如 4:05 或 1:02:30');
        return;
    }
    form.value.duration = v;
    durationText.value = clock(v);
};

// 上传文件
const fileRef = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const uploadPercent = ref(0);
const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) return message.warning('请选择视频文件');
    if (file.size > MAX_VIDEO_SIZE) return message.warning(`文件太大了，不能超过 ${fileSize(MAX_VIDEO_SIZE)}`);
    uploading.value = true;
    uploadPercent.value = 0;
    try {
        const r = await uploadVideoFile(file, (p) => (uploadPercent.value = p));
        Object.assign(form.value, { file_url: r.url, file_name: r.name, file_size: r.size });
        if (!form.value.title) form.value.title = r.name.replace(/\.[^.]+$/, '').slice(0, 40);
        const d = await readDuration(r.url);
        if (d) {
            form.value.duration = d;
            durationText.value = clock(d);
        }
        message.success(import.meta.env.VITE_MOCK === 'true' ? '已上传（演示模式：文件只在当前页面有效，刷新后失效）' : '已上传');
    } finally {
        uploading.value = false;
    }
};
watch(
    () => form.value.source,
    () => (biliPreview.value = false),
);

const invalid = () => {
    const f = form.value;
    if (f.source === 'bilibili' && !f.bvid) return '请填写 B 站视频地址';
    if (f.source === 'upload' && !f.file_url) return '请上传视频文件';
    if (!f.title.trim()) return '请填写标题';
    if (!f.duration) return '请填写视频时长（用来判断孩子看完没有）';
    if (f.grade_min > f.grade_max) return '适合年级的范围不对';
    if (f.words.some((w) => !w.word.trim())) return '有空的单词，请填写或删除';
    if (f.sentences.some((s) => !s.text.trim())) return '有空的句子，请填写或删除';
    if (f.sentences.some((s) => s.at !== null && s.at > f.duration)) return '句子的出现时间超过了视频时长';
    return '';
};
const save = async () => {
    applyDuration();
    const err = invalid();
    if (err) return message.warning(err);
    saving.value = true;
    try {
        const f = form.value;
        // 只保存当前来源的字段
        const data = { ...f, title: f.title.trim(), series: (f.series ?? '').trim(), ...(f.source === 'bilibili' ? { file_url: '', file_name: '', file_size: 0 } : { bvid: '', page: 1 }) };
        if (data.id) await editVideo(data);
        else await addVideo(data);
        message.success('已保存');
        formShow.value = false;
        load();
        loadSeries();
    } finally {
        saving.value = false;
    }
};

// ---------------------------------------------------------------- 练习题
const questionShow = ref(false);
const questionVideo = ref<{ id: number; title: string; subject: string } | null>(null);
const openQuestions = (r: VideoItem) => {
    questionVideo.value = { id: r.id, title: r.title, subject: r.subject };
    questionShow.value = true;
};
const onQuestionsSaved = () => {
    questionShow.value = false;
    load();
};

// ---------------------------------------------------------------- 观看记录
const watchColumns: DataTableColumns<VideoWatch> = [
    { title: '日期', key: 'date', width: 110 },
    { title: '孩子', key: 'child_name', width: 80 },
    { title: '视频', key: 'video_title', width: 220, render: (r) => h('span', null, [h('span', { style: { color: subjectMeta(r.subject).color } }, `${subjectMeta(r.subject).emoji} `), r.video_title]) },
    { title: '观看', key: 'seconds', width: 100, render: (r) => minutesText(r.seconds) },
    { title: '完成', key: 'completed', width: 80, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.completed ? 'success' : 'default' }, () => (r.completed ? '看完' : '没看完')) },
    { title: '答题', key: 'score', width: 110, render: (r) => (r.score === null ? '—' : `${r.score} 分（${r.correct}/${r.total}）`) },
    { title: '积分', key: 'points', width: 70, render: (r) => (r.points ? `+${r.points}` : '—') },
    { title: '最后观看', key: 'modified_on', width: 160, render: (r) => formatTime(r.modified_on) },
];
const {
    list: watches,
    loading: watchesLoading,
    pagination: watchPagination,
    search: searchWatches,
} = usePagedTable<VideoWatch>((p) => listVideoWatches({ ...p, child_id: family.currentId || undefined }));

// ---------------------------------------------------------------- 观看设置
const setting = ref<VideoSetting>({ child_id: 0, daily_minutes: 30, rest_minutes: 15, rest_seconds: 20, sources: ['bilibili', 'upload'] });
const settingLoading = ref(false);
const settingSaving = ref(false);
const loadSetting = async () => {
    if (!family.currentId) return;
    settingLoading.value = true;
    try {
        setting.value = await getVideoSetting(family.currentId);
    } finally {
        settingLoading.value = false;
    }
};
const saveSetting = async () => {
    if (!setting.value.sources.length) return message.warning('至少允许一种视频来源');
    settingSaving.value = true;
    try {
        await saveVideoSetting({ ...setting.value, child_id: family.currentId });
        message.success('已保存');
    } finally {
        settingSaving.value = false;
    }
};

const onTab = async (v: string) => {
    await family.load().catch(() => undefined);
    if (v === 'watches') searchWatches();
    if (v === 'setting') loadSetting();
};
watch(
    () => family.currentId,
    () => onTab(tab.value),
);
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
.copyright {
    margin-bottom: 12px;
    font-size: 13px;
}
:deep(.cell-video) {
    display: flex;
    gap: 10px;
    align-items: center;
}
:deep(.cell-cover) {
    width: 52px;
    height: 36px;
    border-radius: 8px;
    font-size: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}
:deep(.cell-sum) {
    font-size: 12px;
    color: var(--sb-text-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 190px;
}
.hint {
    margin-left: 10px;
    font-size: 12px;
}
.sub-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin: -12px 0 14px 84px;
}
.preview {
    margin: 0 0 16px 84px;
    max-width: 560px;
    aspect-ratio: 16 / 9;
    background: #111;
    border-radius: 10px;
    overflow: hidden;
}
.preview iframe,
.preview video {
    width: 100%;
    height: 100%;
    border: 0;
}
.upload {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 16px;
}
.dash {
    margin: 0 6px;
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
    margin-bottom: 16px;
}
.row {
    display: flex;
    gap: 8px;
    align-items: center;
}
.setting {
    max-width: 720px;
}
.setting-who {
    font-size: 16px;
    font-weight: 600;
    margin-bottom: 16px;
}
.bili-tip {
    margin: 0 0 16px 120px;
    font-size: 13px;
}
@media (max-width: 640px) {
    .form-grid {
        grid-template-columns: 1fr;
    }
    .sub-row,
    .preview,
    .bili-tip {
        margin-left: 0;
    }
    .row {
        flex-wrap: wrap;
    }
}
</style>
