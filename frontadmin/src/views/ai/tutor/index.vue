<template>
    <div class="tutor-page">
        <!-- 顶栏：标题 + 保存（滚动时一直在） -->
        <header class="bar">
            <div class="bar-title">
                <h2>{{ family.current ? `${family.current.avatar} ${family.current.nickname || family.current.name}的学习助手` : '学习助手' }}</h2>
                <span class="muted">每个孩子可以有自己的伙伴：长什么样、怎么说话、多久督促一次。在顶栏切换孩子，就是设置另一个孩子的助手</span>
            </div>
            <span v-if="dirty" class="dirty">● 有修改还没保存</span>
            <n-checkbox v-if="canSave && family.children.length > 1" v-model:checked="applyAll">同时用到所有孩子</n-checkbox>
            <n-button :disabled="!dirty || saving" @click="revert">撤销修改</n-button>
            <n-button v-if="canSave" type="primary" :loading="saving" :disabled="!dirty" @click="save">保存设置</n-button>
            <n-tag v-else :bordered="false">只能查看</n-tag>
        </header>

        <div class="body">
            <n-card :bordered="false" class="main" content-style="padding-top: 8px">
                <n-tabs v-model:value="tab" type="line" animated>
                    <!-- ================================================================ 形象 -->
                    <n-tab-pane name="look" tab="🧸 形象">
                        <section class="group">
                            <h3>选一个伙伴</h3>
                            <div class="presets">
                                <button v-for="p in presets" :key="p.value" type="button" class="preset" :class="{ on: form.avatar === p.value }" :aria-pressed="form.avatar === p.value" @click="form.avatar = p.value">
                                    <TutorAvatar :avatar="p.value" :url="form.avatar_url" :size="56" :state="form.avatar === p.value ? 'idle' : 'listening'" />
                                    <span>{{ p.label }}</span>
                                </button>
                            </div>
                            <div v-if="form.avatar === 'custom'" class="field">
                                <label>图片地址</label>
                                <n-input v-model:value="form.avatar_url" placeholder="https://… 建议 256×256 的透明背景 PNG" />
                                <p class="hint">自定义图片是平面的，不会有 3D 毛绒效果和肢体动作。</p>
                            </div>
                        </section>
                        <section class="group">
                            <h3>名字和问候</h3>
                            <div class="field">
                                <label>名字</label>
                                <n-input v-model:value="form.name" :maxlength="12" style="max-width: 260px" />
                            </div>
                            <div class="field">
                                <label>欢迎语</label>
                                <n-input v-model:value="form.greeting" type="textarea" :autosize="{ minRows: 2, maxRows: 3 }" :maxlength="100" show-count />
                            </div>
                        </section>
                    </n-tab-pane>

                    <!-- ================================================================ 对话 -->
                    <n-tab-pane name="chat" tab="💬 对话">
                        <section class="group">
                            <div class="field">
                                <label>每次回答最多</label>
                                <n-input-number v-model:value="form.max_chars" :min="40" :max="600" :step="10" style="width: 160px">
                                    <template #suffix>字</template>
                                </n-input-number>
                                <p class="hint">短一点，孩子才听得完。</p>
                            </div>
                            <div class="toggle">
                                <div>
                                    <b>留一个探索线索</b>
                                    <p class="hint">每次回答后，附带一个引导孩子继续思考的小问题。</p>
                                </div>
                                <n-switch v-model:value="form.follow_up" />
                            </div>
                            <div class="field">
                                <label>不聊的话题</label>
                                <n-input v-model:value="form.blocked_topics" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="每行一个，如：游戏充值&#10;恐怖故事" />
                            </div>
                        </section>
                        <section v-if="advanced" class="group">
                            <h3>高级 <small>只有管理员能看到</small></h3>
                            <div class="field">
                                <label>使用模型</label>
                                <n-select v-model:value="form.provider_id" :options="modelOptions" style="max-width: 340px" />
                            </div>
                            <div class="field">
                                <label>系统提示词</label>
                                <n-input v-model:value="form.system_prompt" type="textarea" :autosize="{ minRows: 10, maxRows: 22 }" :maxlength="6000" show-count />
                                <div class="vars">
                                    <span class="muted">可用变量（点击插入）：</span>
                                    <n-tag v-for="(desc, v) in VARS" :key="v" size="small" :bordered="false" class="var" :title="desc" @click="insertVar(v)">{{ varLabel(v) }}</n-tag>
                                    <n-button size="tiny" text type="primary" @click="form.system_prompt = DEFAULT_PROMPT">恢复默认</n-button>
                                </div>
                            </div>
                        </section>
                    </n-tab-pane>

                    <!-- ================================================================ 讲课（2026-12-21 验收 S7：讲座模式开关从孩子的书上挪到这里） -->
                    <n-tab-pane name="lesson" tab="📖 讲课">
                        <section class="group">
                            <div class="toggle">
                                <div>
                                    <b>讲座模式</b>
                                    <p class="hint">立体书自己讲完、替孩子做每一步，不用孩子动手。适合先完整听一遍；用讲座模式讲完的课不算学过。平时建议关着，让孩子自己动手。</p>
                                </div>
                                <n-switch v-model:value="form.lecture_mode" />
                            </div>
                        </section>
                    </n-tab-pane>
                </n-tabs>
            </n-card>

            <!-- ================================================================ 预览 -->
            <n-card :bordered="false" title="效果预览" class="preview-card" size="small">
                <div class="preview-avatar">
                    <!-- 和页面上悬浮的助手是同一个 3D 毛绒形象 -->
                    <Pet3D :key="form.avatar" :avatar="form.avatar" :url="form.avatar_url" :width="160" :height="192" mood="happy" :action="previewState === 'talking' ? 'wave' : previewState === 'thinking' ? 'glasses' : ''" />
                    <b>{{ form.name }}</b>
                    <div class="preview-bubble">{{ previewText || form.greeting }}</div>
                </div>
                <div class="muted try-tip">用现在的设置（不用先保存）试着问一句：</div>
                <div class="samples">
                    <n-button v-for="s in SAMPLES" :key="s" size="tiny" round secondary @click="(testText = s), test()">{{ s }}</n-button>
                </div>
                <n-input-group class="try-input">
                    <n-input v-model:value="testText" placeholder="输入一个问题" @keyup.enter="test" />
                    <n-button type="primary" :loading="testing" :disabled="!testText.trim()" @click="test">试聊</n-button>
                </n-input-group>
                <template v-if="testResult">
                    <div v-if="testResult.follow_up" class="clue">💡 {{ testResult.follow_up }}</div>
                    <template v-if="advanced">
                        <div class="muted try-tip">
                            耗时 {{ (testResult.ms / 1000).toFixed(1) }} 秒 · 动效 {{ testResult.effect }}<template v-if="testResult.points"> · 奖励 {{ testResult.points }} 积分</template>
                        </div>
                        <n-collapse>
                            <n-collapse-item title="实际发送的系统提示词" name="sys">
                                <pre class="sys">{{ testResult.system }}</pre>
                            </n-collapse-item>
                        </n-collapse>
                    </template>
                </template>
            </n-card>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { useMessage } from 'naive-ui';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import Pet3D from '@/components/tutor/Pet3D.vue';
import { getTutorConfig, listAi, saveTutorConfig, tutorPreview, type AiProvider, type TutorConfig, type TutorReply } from '@/api/ai';
import { DEFAULT_TUTOR, TUTOR_PRESETS, useTutorStore } from '@/store/tutor';
import { celebrate } from '@/utils/celebrate';
import { STRICT_TIPS } from '@/utils/assistant';

const DEFAULT_PROMPT = `你是「{{tutor_name}}」，{{child_name}}（{{grade}}）的 AI 学习伙伴。

【说话方式】
- 用小学生听得懂的短句和生活中的例子，一次只讲一个要点，不用专业术语。
- 多鼓励、多肯定：先夸孩子的想法或努力，再给提示；不说"错了""不对"，改说"差一点点""换个角度想想"。
- 回答不超过 {{max_chars}} 个字，适合朗读；可以用 1~2 个 emoji 增加趣味。

【引导而不是代做】
- 孩子问作业题时，不直接给答案，用 1~2 个小问题一步步引导 TA 自己想出来。
- 孩子答对时热情表扬，并给出一个稍难一点的挑战。
- 每次回答最后留一个引导继续探索的线索。

【参考信息】
- 孩子的兴趣：{{interests}}（举例时优先用这些）
- 今天的任务：{{today_tasks}}

【安全】
- 不讨论暴力、恐怖、成人话题；遇到不适合的问题，温和地把话题引回学习或兴趣。
- 孩子情绪低落时先安慰，建议 TA 和爸爸妈妈聊一聊。`;

const VARS: Record<string, string> = {
    tutor_name: '学习助手名字',
    child_name: '孩子昵称',
    grade: '年级',
    interests: '兴趣标签',
    today_tasks: '今天未完成的任务',
    max_chars: '回复字数上限',
};

const SAMPLES = ['为什么天空是蓝色的？', '3/4 和 2/3 哪个大？', '我不想写作业了', '我今天的任务都完成啦！'];

const message = useMessage();
const store = useUserStore();
const canSave = computed(() => store.can('ai:tutor:edit'));
/** 模型、系统提示词这些只给管理员看，家长不需要碰 */
const advanced = computed(() => store.can('ai:model:list'));
const tab = ref('look');
const tutor = useTutorStore();
const presets = [...TUTOR_PRESETS, { value: 'custom', label: '自定义图片' }];

const form = reactive<TutorConfig>({ ...DEFAULT_TUTOR, system_prompt: DEFAULT_PROMPT });
const models = ref<AiProvider[]>([]);
const modelOptions = computed(() => [{ label: '跟随默认模型', value: 0 }, ...models.value.map((m) => ({ label: `${m.name}${m.is_default ? '（默认）' : ''}`, value: m.id }))]);

// 有没有改动：和上次保存的内容比
const saved = ref('');
const dirty = computed(() => saved.value !== '' && JSON.stringify(form) !== saved.value);
const revert = () => Object.assign(form, JSON.parse(saved.value));

const saving = ref(false);
const applyAll = ref(false);
const save = async () => {
    if (!family.currentId) return message.warning('请先在顶栏选择一个孩子');
    saving.value = true;
    try {
        await saveTutorConfig(family.currentId, { ...form }, applyAll.value);
        if (tutor.childId === family.currentId) tutor.apply({ ...form });
        saved.value = JSON.stringify(form);
        message.success(applyAll.value ? '已保存，所有孩子都用这个助手' : `已保存，${family.current?.nickname || '孩子'}那边立即生效`);
        applyAll.value = false;
    } finally {
        saving.value = false;
    }
};

const varLabel = (v: string) => '{' + '{' + v + '}' + '}';
const insertVar = (v: string) => (form.system_prompt += varLabel(v));

const previewState = ref<'idle' | 'thinking' | 'talking'>('idle');
const previewText = ref('');

const testText = ref('');
const testing = ref(false);
const testResult = ref<(TutorReply & { system: string; ms: number }) | null>(null);
const test = async () => {
    if (!testText.value.trim()) return;
    testing.value = true;
    previewState.value = 'thinking';
    try {
        const r = await tutorPreview({ config: { ...form }, text: testText.value.trim(), child_id: family.currentId });
        testResult.value = r;
        previewText.value = r.reply;
        if (r.effect !== 'none') celebrate(r.effect);
        previewState.value = 'idle';
    } catch {
        previewState.value = 'idle';
    } finally {
        testing.value = false;
    }
};

/** 读出某个孩子的助手设置放进表单 */
const loadFor = async (id: number) => {
    const c = id ? await getTutorConfig(id).catch(() => ({})) : {};
    Object.assign(form, { ...DEFAULT_TUTOR, system_prompt: DEFAULT_PROMPT }, c);
    if (!form.system_prompt) form.system_prompt = DEFAULT_PROMPT;
    saved.value = JSON.stringify(form);
    previewText.value = '';
    testResult.value = null;
};
const { family } = useCurrentChild(loadFor);
onMounted(async () => {
    listAi()
        .then((r) => (models.value = r.list.filter((m) => m.status)))
        .catch(() => undefined);
});
</script>

<style scoped>
.tutor-page {
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.bar {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 10px 12px;
    flex-wrap: wrap;
    background: var(--sb-surface);
    border-radius: 14px;
    padding: 12px 18px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
}
.bar-title {
    margin-right: auto;
    min-width: 0;
}
.bar-title h2 {
    margin: 0;
    font-size: 18px;
}
.dirty {
    color: var(--sb-highlight-strong);
    font-size: 13px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
}
.body {
    display: grid;
    /* 预览栏跟着页面宽度变：窄屏 300px，宽屏最多 440px */
    grid-template-columns: minmax(0, 1fr) clamp(300px, 30%, 440px);
    gap: 16px;
    align-items: start;
}
.main {
    border-radius: 14px;
    min-width: 0;
}
.group {
    padding: 8px 0 4px;
    display: grid;
    gap: 16px;
}
.group + .group {
    margin-top: 12px;
    padding-top: 20px;
    border-top: 1px solid var(--sb-border);
}
.group h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--sb-text-2);
}
.group h3 small {
    font-weight: 400;
    color: var(--sb-text-3);
    margin-left: 6px;
}
.field {
    display: grid;
    gap: 6px;
    max-width: 760px;
}
.field.wide {
    max-width: none;
}
.styles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
}
.style {
    display: grid;
    justify-items: start;
    gap: 2px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 2px solid var(--sb-border);
    background: var(--sb-surface);
    color: var(--sb-text);
    cursor: pointer;
    text-align: left;
}
.style:hover {
    border-color: var(--sb-primary-border);
}
.style.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.style-emoji {
    font-size: 22px;
    line-height: 1.2;
}
.style b {
    font-size: 14px;
}
.style small {
    font-size: 12px;
    color: var(--sb-text-3);
}
.field label,
.two label {
    font-size: 14px;
    font-weight: 500;
}
.field label em,
.two label em {
    font-style: normal;
    font-weight: 400;
    color: var(--sb-text-3);
    margin-left: 6px;
    font-variant-numeric: tabular-nums;
}
.hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--sb-text-3);
}
.hint.warn {
    color: #8a5a00;
    background: var(--sb-highlight);
    border-radius: 8px;
    padding: 6px 10px;
}
.hint.ok {
    color: #1d7a55;
    background: #e8f7ef;
    border-radius: 8px;
    padding: 6px 10px;
}
.toggle {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    max-width: 760px;
}
.toggle b {
    font-size: 14px;
    font-weight: 500;
}
.toggle .hint {
    margin-top: 2px;
}
.indent {
    margin-left: 4px;
    padding-left: 14px;
    border-left: 2px solid var(--sb-primary-border);
}
.two {
    grid-template-columns: 1fr 1fr;
    gap: 20px;
}
.two > div {
    display: grid;
    gap: 6px;
}
.inline {
    display: flex;
    align-items: center;
    gap: 10px;
}
.inline > :first-child {
    flex: 1;
    min-width: 0;
}
.notice {
    margin-bottom: 12px;
}
.presets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 10px;
}
.preset {
    padding: 12px 6px 8px;
    border-radius: 14px;
    border: 2px solid var(--sb-border);
    background: var(--sb-surface);
    color: var(--sb-text);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    font-size: 13px;
}
.preset:hover {
    border-color: var(--sb-primary-border);
}
.preset.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
    font-weight: 600;
}
.vars {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.var {
    cursor: pointer;
}
.preview-card {
    position: sticky;
    top: 84px;
    border-radius: 14px;
}
.preview-avatar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px;
    background: linear-gradient(160deg, var(--sb-primary-soft), #fff9db);
    border-radius: 14px;
}
.preview-bubble {
    background: var(--sb-surface);
    border: 2px solid var(--sb-primary-border);
    border-radius: 16px;
    padding: 8px 12px;
    font-size: 14px;
    line-height: 1.7;
    white-space: pre-wrap;
    max-width: 100%;
}
.try-tip {
    margin: 14px 0 8px;
}
.samples {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.try-input {
    margin-top: 8px;
}
.clue {
    margin-top: 12px;
    border: 1.5px dashed var(--sb-primary-light);
    background: #fff9db;
    color: var(--sb-primary-strong);
    border-radius: 12px;
    padding: 6px 10px;
    font-size: 14px;
}
.sys {
    white-space: pre-wrap;
    font-size: 12px;
    background: var(--sb-fill-2);
    padding: 8px 10px;
    border-radius: 6px;
    max-height: 300px;
    overflow: auto;
}
@media (max-width: 1100px) {
    .body {
        grid-template-columns: 1fr;
    }
    .preview-card {
        position: static;
    }
}
@media (max-width: 640px) {
    .two {
        grid-template-columns: 1fr;
    }
}
</style>
