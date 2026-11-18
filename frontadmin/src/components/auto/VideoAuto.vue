<template>
    <n-spin :show="loading">
        <div v-if="state" class="auto">
            <section class="lead">
                <div>
                    <b>🤖 视频自动收录</b>
                    <p>订阅几个信得过的 B 站合集或 UP 主，以后有新视频就自动加进视频库：自动读标题、封面、时长和字幕，从字幕里挑出重点单词和句子，再自动出几道题。视频还是用 B 站的播放器播放，不下载、不搬运。</p>
                </div>
                <n-switch v-model:value="state.setting.enabled" :disabled="!canEdit" @update:value="save"><template #checked>开</template><template #unchecked>关</template></n-switch>
            </section>

            <!-- 订阅源 -->
            <section class="card">
                <div class="card-head">
                    <h4>订阅源</h4>
                    <span class="muted">只有家长自己挑的源才会自动收录</span>
                </div>
                <div v-for="src in state.sources" :key="src.id" class="src">
                    <n-switch v-model:value="src.enabled" size="small" :disabled="!canEdit" @update:value="saveSrc(src)" />
                    <div class="src-body">
                        <b>{{ src.name }}</b>
                        <span class="muted url">{{ src.url }}</span>
                        <span class="muted">{{ subjectMeta(src.subject).emoji }} {{ subjectMeta(src.subject).label }} · {{ src.grade_min }}~{{ src.grade_max }} 年级 · 已收录 {{ src.count }} 集{{ src.last_at ? ` · ${formatTime(src.last_at).slice(5, 16)} 检查过` : '' }}</span>
                    </div>
                    <template v-if="canEdit">
                        <n-button size="small" :loading="running === src.id" @click="run(src.id)">立即检查</n-button>
                        <n-button size="small" quaternary type="error" @click="removeSrc(src.id)">删除</n-button>
                    </template>
                </div>
                <div v-if="canEdit" class="add">
                    <n-input v-model:value="form.url" placeholder="粘贴 B 站合集、UP 主空间或收藏夹的链接" style="flex: 2; min-width: 240px" />
                    <n-input v-model:value="form.name" placeholder="起个名字，如：自然拼读动画" style="flex: 1; min-width: 160px" />
                    <n-select v-model:value="form.subject" :options="subjectSelect" style="width: 110px" />
                    <n-button type="primary" :disabled="!form.url.trim()" @click="addSrc">订阅</n-button>
                </div>
            </section>

            <div class="grid">
                <section class="card">
                    <h4>收进来以后</h4>
                    <n-checkbox v-model:checked="state.setting.extract" :disabled="!canEdit" @update:checked="save">读字幕，挑出重点单词和句子</n-checkbox>
                    <n-checkbox v-model:checked="state.setting.questions" :disabled="!canEdit" @update:checked="save">按重点单词和句子自动出题（看完才能答）</n-checkbox>
                    <div class="row">
                        <span>上架方式</span>
                        <n-radio-group v-model:value="state.setting.publish" size="small" :disabled="!canEdit" @update:value="save">
                            <n-radio-button value="review" label="先放进待审核" />
                            <n-radio-button value="auto" label="直接上架" />
                        </n-radio-group>
                    </div>
                    <p class="hint">演示模式里“新视频”是写好的示例，没有真实的 BV 号；接上后端以后，由服务器每天读一次订阅源的分集列表和字幕。</p>
                </section>

                <section class="card">
                    <h4>现在</h4>
                    <div class="stat-row">
                        <div><b>{{ state.pending }}</b><span>个待审核</span></div>
                        <div><b>{{ state.no_questions }}</b><span>个还没有题</span></div>
                        <div><b>{{ state.setting.enabled ? formatTime(state.next_at).slice(5, 16) : '—' }}</b><span>下次自动检查</span></div>
                    </div>
                    <div v-if="canEdit" class="btns">
                        <n-button type="primary" :loading="running === -1" :disabled="!state.sources.length" @click="run()">全部检查一遍</n-button>
                        <n-button v-if="state.no_questions" :loading="filling" @click="fill">没有题的一键出题</n-button>
                        <n-button v-if="state.pending" :loading="publishing" @click="publishAll">待审核的全部上架</n-button>
                    </div>
                    <h4 class="log-title">运行记录</h4>
                    <div v-for="r in state.runs" :key="r.id" class="log">
                        <span class="muted">{{ formatTime(r.at).slice(5, 16) }} · {{ r.by === 'manual' ? '手动' : '定时' }}</span>
                        <span>{{ r.note }}</span>
                    </div>
                </section>
            </div>
        </div>
    </n-spin>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import { fillVideoQuestions, publishVideos, removeVideoSource, runVideoAuto, saveVideoAuto, saveVideoSource, videoAuto, type VideoAutoState, type VideoSourceSub } from '@/api/auto';
import { listVideos } from '@/api/video';
import { subjectMeta } from '@/utils/study';
import { videoSubjectOptions } from '@/utils/video';
import { formatTime } from '@/utils/format';
import { useUserStore } from '@/store/user';

/** 视频管理 → 自动化：订阅 B 站合集 / UP 主，新视频自动收录、提取重点、出题 */
const emit = defineEmits<{ change: [] }>();
const message = useMessage();
const dialog = useDialog();
const store = useUserStore();
const canEdit = computed(() => store.can('video:manage:add'));
const subjectSelect = videoSubjectOptions;

const state = ref<VideoAutoState | null>(null);
const loading = ref(false);
const load = async () => {
    loading.value = true;
    try {
        state.value = await videoAuto();
    } finally {
        loading.value = false;
    }
};
onMounted(load);
const save = () => state.value && saveVideoAuto(state.value.setting).then(() => message.success('已保存'));

const form = reactive({ url: '', name: '', subject: 'english' });
const addSrc = async () => {
    await saveVideoSource({ url: form.url.trim(), name: form.name.trim(), subject: form.subject });
    Object.assign(form, { url: '', name: '' });
    message.success('订阅好了，可以点“立即检查”先收一次');
    load();
};
const saveSrc = (src: VideoSourceSub) => saveVideoSource(src);
const removeSrc = (id: number) =>
    dialog.warning({
        title: '删除订阅源',
        content: '以后不再从这里自动收录。已经收进来的视频不受影响。',
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeVideoSource(id);
            load();
        },
    });

const running = ref(0);
const run = async (id?: number) => {
    running.value = id ?? -1;
    try {
        const r = await runVideoAuto(id);
        message.success(r.run.note);
        await load();
        emit('change');
    } finally {
        running.value = 0;
    }
};
const filling = ref(false);
const fill = async () => {
    filling.value = true;
    try {
        const r = await fillVideoQuestions();
        message.success(r.count ? `给 ${r.count} 个视频出好了题` : '剩下的视频没有重点单词和句子，没法出题');
        await load();
        emit('change');
    } finally {
        filling.value = false;
    }
};
const publishing = ref(false);
const publishAll = async () => {
    publishing.value = true;
    try {
        const ids = (await listVideos({ status: 0, page: 1, page_size: 500 })).list.filter((x) => x.status === 0).map((x) => x.id);
        const r = await publishVideos(ids);
        message.success(`上架了 ${r.count} 个`);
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
.card-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
}
h4 {
    margin: 0;
    font-size: 15px;
}
.src {
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px dashed var(--sb-border-strong);
    padding-bottom: 8px;
}
.src-body {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
}
.url {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.add {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}
.row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.row > span:first-child {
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
    flex-wrap: wrap;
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
