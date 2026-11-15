<template>
    <n-grid cols="1 l:5" responsive="screen" :x-gap="16" :y-gap="16">
        <n-gi span="1 l:3">
            <n-card :bordered="false" title="导师形象">
                <div class="presets">
                    <button v-for="p in presets" :key="p.value" type="button" class="preset" :class="{ on: form.avatar === p.value }" @click="form.avatar = p.value">
                        <TutorAvatar :avatar="p.value" :url="form.avatar_url" :size="64" :state="form.avatar === p.value ? 'idle' : 'listening'" />
                        <span>{{ p.label }}</span>
                    </button>
                </div>
                <n-form label-placement="left" label-width="96" style="margin-top: 16px">
                    <n-form-item v-if="form.avatar === 'custom'" label="图片地址">
                        <n-input v-model:value="form.avatar_url" placeholder="https://… 建议 256×256 的透明背景 PNG" />
                    </n-form-item>
                    <n-form-item label="导师名字">
                        <n-input v-model:value="form.name" :maxlength="12" style="max-width: 240px" />
                    </n-form-item>
                    <n-form-item label="欢迎语">
                        <n-input v-model:value="form.greeting" type="textarea" :autosize="{ minRows: 2, maxRows: 3 }" :maxlength="100" />
                    </n-form-item>
                    <n-form-item label="常驻入口">
                        <n-switch v-model:value="form.floating" />
                        <span class="muted tip">开启后在每个页面右下角显示导师，关闭后只在「学习空间」出现</span>
                    </n-form-item>
                </n-form>
            </n-card>

            <n-card :bordered="false" title="语音" style="margin-top: 16px">
                <n-alert v-if="!canSpeak" type="warning" :show-icon="false" style="margin-bottom: 12px">当前浏览器不支持语音朗读</n-alert>
                <n-form label-placement="left" label-width="96">
                    <n-form-item label="语音朗读">
                        <n-switch v-model:value="form.tts_enabled" />
                        <span class="muted tip">回复以气泡展示，同时朗读出来；孩子可以随时静音</span>
                    </n-form-item>
                    <template v-if="form.tts_enabled">
                        <n-form-item label="声音">
                            <n-select v-model:value="form.tts_voice" :options="voiceOptions" placeholder="跟随系统默认中文语音" clearable style="max-width: 320px" />
                        </n-form-item>
                        <n-form-item label="语速">
                            <n-slider v-model:value="form.tts_rate" :min="0.6" :max="1.4" :step="0.05" style="max-width: 320px" :format-tooltip="(v: number) => `${v}×`" />
                        </n-form-item>
                        <n-form-item label="音调">
                            <n-slider v-model:value="form.tts_pitch" :min="0.6" :max="1.6" :step="0.05" style="max-width: 320px" />
                        </n-form-item>
                        <n-form-item label=" ">
                            <n-button size="small" @click="tryVoice">🔊 试听</n-button>
                        </n-form-item>
                    </template>
                </n-form>
            </n-card>

            <n-card :bordered="false" title="对话风格与提示词" style="margin-top: 16px">
                <n-form label-placement="left" label-width="96">
                    <n-form-item label="使用模型">
                        <n-select v-model:value="form.provider_id" :options="modelOptions" style="max-width: 320px" />
                    </n-form-item>
                    <n-form-item label="回复字数上限">
                        <n-input-number v-model:value="form.max_chars" :min="40" :max="600" :step="10" style="width: 160px">
                            <template #suffix>字</template>
                        </n-input-number>
                        <span class="muted tip">短一点，孩子才听得完</span>
                    </n-form-item>
                    <n-form-item label="探索线索">
                        <n-switch v-model:value="form.follow_up" />
                        <span class="muted tip">每次回答后附带一个引导孩子继续思考的小问题</span>
                    </n-form-item>
                    <n-form-item label="系统提示词">
                        <div style="width: 100%">
                            <n-input v-model:value="form.system_prompt" type="textarea" :autosize="{ minRows: 10, maxRows: 22 }" :maxlength="6000" show-count />
                            <div class="vars">
                                <span class="muted">可用变量（点击插入）：</span>
                                <n-tag v-for="(desc, v) in VARS" :key="v" size="small" :bordered="false" class="var" :title="desc" @click="insertVar(v)">{{ varLabel(v) }}</n-tag>
                                <n-button size="tiny" text type="primary" @click="form.system_prompt = DEFAULT_PROMPT">恢复默认</n-button>
                            </div>
                        </div>
                    </n-form-item>
                    <n-form-item label="禁止话题">
                        <n-input v-model:value="form.blocked_topics" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="每行一个，如：游戏充值&#10;恐怖故事" />
                    </n-form-item>
                </n-form>
                <n-space justify="end">
                    <n-button v-permission="'ai:tutor:edit'" type="primary" :loading="saving" @click="save">保存设置</n-button>
                </n-space>
            </n-card>
        </n-gi>

        <n-gi span="1 l:2">
            <n-card :bordered="false" title="效果预览" class="preview-card">
                <div class="preview-avatar">
                    <TutorAvatar :avatar="form.avatar" :url="form.avatar_url" :size="120" :state="previewState" />
                    <div class="preview-bubble">{{ previewText || form.greeting }}</div>
                </div>
                <div class="muted" style="margin: 16px 0 8px">用当前（未保存的）设置试聊，模拟一个孩子的提问：</div>
                <div class="samples">
                    <n-button v-for="s in SAMPLES" :key="s" size="tiny" round secondary @click="(testText = s), test()">{{ s }}</n-button>
                </div>
                <n-input-group style="margin-top: 8px">
                    <n-input v-model:value="testText" placeholder="输入一个问题" @keyup.enter="test" />
                    <n-button type="primary" :loading="testing" :disabled="!testText.trim()" @click="test">试聊</n-button>
                </n-input-group>
                <template v-if="testResult">
                    <div v-if="testResult.follow_up" class="clue">💡 {{ testResult.follow_up }}</div>
                    <div class="muted" style="margin-top: 8px">
                        耗时 {{ (testResult.ms / 1000).toFixed(1) }} 秒 · 动效 {{ testResult.effect }}<template v-if="testResult.points"> · 奖励 {{ testResult.points }} 积分</template>
                    </div>
                    <n-collapse style="margin-top: 8px">
                        <n-collapse-item title="实际发送的系统提示词" name="sys">
                            <pre class="sys">{{ testResult.system }}</pre>
                        </n-collapse-item>
                    </n-collapse>
                </template>
            </n-card>
        </n-gi>
    </n-grid>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useMessage } from 'naive-ui';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import { listAi, saveTutorConfig, tutorPreview, type AiProvider, type TutorConfig, type TutorReply } from '@/api/ai';
import { DEFAULT_TUTOR, TUTOR_PRESETS, useTutorStore } from '@/store/tutor';
import { canSpeak, onVoicesReady, speak, zhVoices } from '@/utils/speech';
import { celebrate } from '@/utils/celebrate';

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
    tutor_name: '导师名字',
    child_name: '孩子昵称',
    grade: '年级',
    interests: '兴趣标签',
    today_tasks: '今天未完成的任务',
    max_chars: '回复字数上限',
};

const SAMPLES = ['为什么天空是蓝色的？', '3/4 和 2/3 哪个大？', '我不想写作业了', '我今天的任务都完成啦！'];

const message = useMessage();
const tutor = useTutorStore();
const presets = [...TUTOR_PRESETS, { value: 'custom', label: '自定义图片' }];

const form = reactive<TutorConfig>({ ...DEFAULT_TUTOR, system_prompt: DEFAULT_PROMPT });
const models = ref<AiProvider[]>([]);
const modelOptions = computed(() => [{ label: '跟随默认模型', value: 0 }, ...models.value.map((m) => ({ label: `${m.name}${m.is_default ? '（默认）' : ''}`, value: m.id }))]);
const voiceOptions = ref<{ label: string; value: string }[]>([]);

const saving = ref(false);
const save = async () => {
    saving.value = true;
    try {
        await saveTutorConfig({ ...form });
        tutor.apply({ ...form });
        message.success('已保存，孩子端立即生效');
    } finally {
        saving.value = false;
    }
};

const varLabel = (v: string) => '{' + '{' + v + '}' + '}';
const insertVar = (v: string) => (form.system_prompt += varLabel(v));

const previewState = ref<'idle' | 'thinking' | 'talking'>('idle');
const previewText = ref('');
const sayPreview = (text: string) => {
    if (!canSpeak || !form.tts_enabled) return;
    previewState.value = 'talking';
    speak(text, { voice: form.tts_voice, rate: form.tts_rate, pitch: form.tts_pitch, onEnd: () => (previewState.value = 'idle') });
};
const tryVoice = () => sayPreview(form.greeting || `你好，我是${form.name}`);

const testText = ref('');
const testing = ref(false);
const testResult = ref<(TutorReply & { system: string; ms: number }) | null>(null);
const test = async () => {
    if (!testText.value.trim()) return;
    testing.value = true;
    previewState.value = 'thinking';
    try {
        const r = await tutorPreview({ config: { ...form }, text: testText.value.trim() });
        testResult.value = r;
        previewText.value = r.reply;
        if (r.effect !== 'none') celebrate(r.effect);
        previewState.value = 'idle';
        sayPreview(r.reply);
    } catch {
        previewState.value = 'idle';
    } finally {
        testing.value = false;
    }
};

onMounted(async () => {
    await tutor.load().catch(() => undefined);
    Object.assign(form, tutor.config);
    if (!form.system_prompt) form.system_prompt = DEFAULT_PROMPT;
    onVoicesReady(() => (voiceOptions.value = zhVoices().map((v) => ({ label: `${v.name}（${v.lang}）`, value: v.name }))));
    listAi()
        .then((r) => (models.value = r.list.filter((m) => m.status)))
        .catch(() => undefined);
});
</script>

<style scoped>
.presets {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}
.preset {
    width: 112px;
    padding: 12px 6px 8px;
    border-radius: 14px;
    border: 2px solid var(--sb-border);
    background: var(--sb-surface);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    font-size: 13px;
}
.preset.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.tip {
    margin-left: 10px;
}
.vars {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
}
.var {
    cursor: pointer;
}
.preview-card {
    position: sticky;
    top: 0;
}
.preview-avatar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 20px;
    background: linear-gradient(160deg, var(--sb-primary-soft), #fff9db);
    border-radius: 16px;
}
.preview-bubble {
    background: var(--sb-surface);
    border: 2px solid var(--sb-primary-border);
    border-radius: 18px;
    padding: 10px 14px;
    font-size: 15px;
    line-height: 1.7;
    white-space: pre-wrap;
    max-width: 100%;
}
.samples {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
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
</style>
