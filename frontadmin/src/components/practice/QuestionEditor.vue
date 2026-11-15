<template>
    <div class="editor">
        <div class="bar">
            <n-dropdown trigger="click" :options="addOptions" @select="(t: QuestionType) => add(t)">
                <n-button>+ 添加题目</n-button>
            </n-dropdown>
            <n-popover trigger="click" placement="bottom-start" :show="genShow" @update:show="(v: boolean) => (genShow = v)">
                <template #trigger>
                    <n-button type="warning">✨ AI 出题</n-button>
                </template>
                <div class="gen">
                    <div class="muted">{{ video ? `根据视频「${owner.title}」的重点单词和句子生成：` : `根据任务「${owner.title}」的内容生成：` }}</div>
                    <n-checkbox-group v-model:value="genTypes">
                        <n-space>
                            <n-checkbox v-for="o in genTypeOptions" :key="o.value" :value="o.value" :label="o.label" />
                        </n-space>
                    </n-checkbox-group>
                    <n-space align="center">
                        <span>题数</span>
                        <n-input-number v-model:value="genCount" :min="1" :max="15" size="small" style="width: 100px" />
                        <n-button type="primary" size="small" :loading="generating" :disabled="!genTypes.length" @click="generate">生成</n-button>
                    </n-space>
                </div>
            </n-popover>
            <span class="muted">共 {{ list.length }} 题 · 建议 3~8 题，10 分钟左右能做完</span>
        </div>

        <n-spin :show="loading">
            <div class="list">
                <div v-for="(q, i) in list" :key="q._key" class="q">
                    <div class="q-head">
                        <span class="no">{{ i + 1 }}</span>
                        <n-tag size="small" :bordered="false">{{ QUESTION_TYPES[q.type].emoji }} {{ QUESTION_TYPES[q.type].label }}</n-tag>
                        <span v-if="q._new" class="muted">新</span>
                        <span class="spacer" />
                        <n-button size="tiny" quaternary :disabled="i === 0" @click="move(i, -1)">↑</n-button>
                        <n-button size="tiny" quaternary :disabled="i === list.length - 1" @click="move(i, 1)">↓</n-button>
                        <n-button size="tiny" quaternary type="error" @click="list.splice(i, 1)">删除</n-button>
                    </div>

                    <!-- 单词卡 -->
                    <template v-if="q.type === 'word'">
                        <div class="row">
                            <n-input v-model:value="q.emoji" placeholder="🍎" style="width: 64px" :maxlength="4" />
                            <n-input v-model:value="q.stem" placeholder="单词，如 apple" />
                            <n-input v-model:value="q.phonetic" placeholder="音标，如 /ˈæpl/" />
                        </div>
                        <div class="row">
                            <n-input v-model:value="q.meaning" placeholder="释义，如 苹果" />
                            <n-input v-model:value="q.example" placeholder="例句，如 I like apples." />
                        </div>
                    </template>

                    <!-- 跟读 -->
                    <template v-else-if="q.type === 'read'">
                        <div class="row">
                            <n-radio-group v-model:value="q.lang" size="small">
                                <n-radio-button value="zh-CN" label="中文" />
                                <n-radio-button value="en-US" label="英文" />
                            </n-radio-group>
                            <n-button size="small" quaternary @click="speak(q.stem, { lang: q.lang })">🔊 试听</n-button>
                        </div>
                        <n-input v-model:value="q.stem" type="textarea" :autosize="{ minRows: 1, maxRows: 6 }" placeholder="跟读原文：单词、句子、古诗或课文段落" />
                        <n-input v-model:value="q.meaning" placeholder="提示 / 释义（可选），如：天门中断楚江开" />
                    </template>

                    <!-- 听写 -->
                    <template v-else-if="q.type === 'dictation'">
                        <div class="row">
                            <n-radio-group v-model:value="q.lang" size="small">
                                <n-radio-button value="zh-CN" label="中文" />
                                <n-radio-button value="en-US" label="英文" />
                            </n-radio-group>
                            <n-button size="small" quaternary @click="speak(q.lang === 'zh-CN' && q.example ? `${q.stem}，${q.example}` : q.stem, { lang: q.lang })">🔊 试听</n-button>
                        </div>
                        <div class="row">
                            <n-input v-model:value="q.stem" :placeholder="q.lang === 'en-US' ? '听写的单词，如 apple' : '听写的字词，如 荷花'" />
                            <n-input v-model:value="q.phonetic" :placeholder="q.lang === 'en-US' ? '音标（可选）' : '拼音（可选），如 hé huā'" />
                        </div>
                        <div class="row">
                            <n-input v-model:value="q.meaning" :placeholder="q.lang === 'en-US' ? '展示的提示，如 苹果' : '展示的提示（不要写出原词），如 夏天池塘里开的花'" />
                            <n-input v-if="q.lang === 'zh-CN'" v-model:value="q.example" placeholder="只读不显示的组词，如 荷叶的荷（区分同音字）" />
                        </div>
                        <div class="row">
                            <span>其他可接受的写法</span>
                            <n-dynamic-tags v-model:value="q.answer" />
                            <span class="muted">不填就以上面的字词为准</span>
                        </div>
                    </template>

                    <!-- 背诵 -->
                    <template v-else-if="q.type === 'recite'">
                        <div class="row">
                            <n-radio-group v-model:value="q.lang" size="small">
                                <n-radio-button value="zh-CN" label="中文" />
                                <n-radio-button value="en-US" label="英文" />
                            </n-radio-group>
                            <n-input v-model:value="q.meaning" placeholder="篇名 / 作者，如《望天门山》李白" />
                        </div>
                        <n-input v-model:value="q.stem" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" placeholder="背诵原文（孩子背诵时看不到），古诗、课文段落或英文对话" />
                        <span class="muted">孩子背诵时原文是盖住的，可以用「首字提示」（扣 10 分）或「看一眼原文」（扣 20 分），60 分以上算背过</span>
                    </template>

                    <!-- 听音选图 -->
                    <template v-else-if="q.type === 'listen'">
                        <div class="row">
                            <n-radio-group v-model:value="q.lang" size="small">
                                <n-radio-button value="zh-CN" label="中文" />
                                <n-radio-button value="en-US" label="英文" />
                            </n-radio-group>
                            <n-input v-model:value="q.stem" placeholder="朗读的内容（孩子看不到），如 a red apple" />
                            <n-button size="small" quaternary @click="speak(q.stem, { lang: q.lang })">🔊 试听</n-button>
                        </div>
                        <div class="opts">
                            <div v-for="(_, j) in q.options" :key="j" class="opt">
                                <n-radio :checked="q.answer[0] === String(j)" @update:checked="q.answer = [String(j)]" />
                                <n-input v-model:value="q.options[j]" size="small" placeholder="图片 emoji，如 🍎" style="max-width: 160px" />
                                <n-button size="tiny" quaternary :disabled="q.options.length <= 2" @click="removeOption(q, j)">✕</n-button>
                            </div>
                            <n-button v-if="q.options.length < 6" size="tiny" dashed @click="q.options.push('')">+ 图片</n-button>
                            <span class="muted">选中圆点即为正确答案</span>
                        </div>
                        <n-input v-model:value="q.meaning" size="small" placeholder="答完后展示的意思（可选），如 一个红苹果" />
                    </template>

                    <!-- 连连看 -->
                    <template v-else-if="q.type === 'match'">
                        <div v-for="(p, j) in q._pairs" :key="j" class="row">
                            <n-input v-model:value="p.left" size="small" placeholder="左边，如 apple" />
                            <span>—</span>
                            <n-input v-model:value="p.right" size="small" placeholder="右边，如 🍎 或 苹果" />
                            <n-button size="tiny" quaternary :disabled="(q._pairs?.length ?? 0) <= 2" @click="q._pairs?.splice(j, 1)">✕</n-button>
                        </div>
                        <n-space align="center">
                            <n-button v-if="(q._pairs?.length ?? 0) < 6" size="tiny" dashed @click="q._pairs?.push({ left: '', right: '' })">+ 一组</n-button>
                            <span class="muted">3~5 组最合适，孩子做题时右边会打乱</span>
                        </n-space>
                    </template>

                    <!-- 拼句子 -->
                    <template v-else-if="q.type === 'order'">
                        <div class="row">
                            <n-radio-group v-model:value="q.lang" size="small">
                                <n-radio-button value="en-US" label="英文" />
                                <n-radio-button value="zh-CN" label="中文" />
                            </n-radio-group>
                            <n-input :value="q.answer[0] ?? ''" placeholder="正确的句子，如 I like apples." @update:value="(v: string) => (q.answer = [v])" />
                        </div>
                        <div class="row">
                            <span>词块</span>
                            <n-dynamic-tags v-model:value="q.options" />
                            <span class="muted">{{ q.lang === 'en-US' ? '可不填，默认按空格拆分' : '中文请按顺序填写词块，如 荷叶 / 挨挨挤挤的' }}</span>
                        </div>
                        <n-input v-model:value="q.meaning" size="small" placeholder="中文意思提示（可选）" />
                    </template>

                    <!-- 情景对话 -->
                    <template v-else-if="q.type === 'dialog'">
                        <div class="row">
                            <n-input v-model:value="q.emoji" placeholder="🧑‍🍳" style="width: 64px" :maxlength="4" />
                            <n-input v-model:value="q.stem" placeholder="场景说明，如：你在水果店，想买两个苹果" />
                        </div>
                        <div v-for="(t, j) in q._turns" :key="j" class="turn">
                            <div class="row">
                                <span class="no small">{{ j + 1 }}</span>
                                <n-input v-model:value="t.line" size="small" placeholder="角色说：Hello! What would you like?" />
                                <n-button size="tiny" quaternary @click="speak(t.line, { lang: 'en-US' })">🔊</n-button>
                                <n-button size="tiny" quaternary :disabled="(q._turns?.length ?? 0) <= 1" @click="q._turns?.splice(j, 1)">✕</n-button>
                            </div>
                            <div class="row">
                                <span class="muted">关键词</span>
                                <n-dynamic-tags v-model:value="t.keywords" size="small" />
                            </div>
                            <n-input v-model:value="t.sample" size="small" placeholder="参考回答：I'd like two apples, please." />
                        </div>
                        <n-space align="center">
                            <n-button v-if="(q._turns?.length ?? 0) < 6" size="tiny" dashed @click="q._turns?.push({ line: '', keywords: [], sample: '' })">+ 一轮</n-button>
                            <span class="muted">孩子的回答里出现任一关键词就算通过（词组按单词匹配，单复数通用）</span>
                        </n-space>
                    </template>

                    <!-- 选择 / 判断 / 填空 -->
                    <template v-else>
                        <n-input v-model:value="q.stem" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="题干" />
                        <div v-if="q.type === 'choice'" class="opts">
                            <div v-for="(_, j) in q.options" :key="j" class="opt">
                                <n-radio :checked="q.answer[0] === String(j)" @update:checked="q.answer = [String(j)]" />
                                <span class="opt-label">{{ OPTION_LABELS[j] }}</span>
                                <n-input v-model:value="q.options[j]" size="small" :placeholder="`选项 ${OPTION_LABELS[j]}`" />
                                <n-button size="tiny" quaternary :disabled="q.options.length <= 2" @click="removeOption(q, j)">✕</n-button>
                            </div>
                            <n-button v-if="q.options.length < 6" size="tiny" dashed @click="q.options.push('')">+ 选项</n-button>
                            <span class="muted">选中圆点即为正确答案</span>
                        </div>
                        <div v-else-if="q.type === 'judge'" class="row">
                            <span>正确答案</span>
                            <n-radio-group :value="q.answer[0]" size="small" @update:value="(v: string) => (q.answer = [v])">
                                <n-radio-button value="1" label="对" />
                                <n-radio-button value="0" label="错" />
                            </n-radio-group>
                        </div>
                        <div v-else class="row">
                            <span>答案</span>
                            <n-dynamic-tags v-model:value="q.answer" />
                            <span class="muted">可填多个可接受的写法，如 1/2、0.5</span>
                        </div>
                    </template>
                    <n-input v-if="q.type !== 'word'" v-model:value="q.explain" size="small" placeholder="讲解（答完后展示，可选）" />
                </div>
                <n-empty v-if="!list.length && !loading" :description="video ? '还没有题目，孩子看完视频就算完成' : '还没有题目，孩子开始任务时会直接计时打卡'">
                    <template #extra>{{ video ? '添加题目或让 AI 出题后，孩子看完视频要答完题才算完成，答错的题进错题本' : '添加题目或让 AI 出题后，孩子就能在学习空间里答题，答完自动打卡并计分' }}</template>
                </n-empty>
            </div>
        </n-spin>

        <n-space justify="end" class="foot">
            <n-button @click="emit('close')">取消</n-button>
            <n-button type="primary" :loading="saving" @click="save">保存 {{ list.length }} 道题</n-button>
        </n-space>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { generateQuestions, listQuestions, saveQuestions, type Question, type QuestionType } from '@/api/practice';
import type { Task } from '@/api/study';
import { generateVideoQuestions, saveVideoQuestions, videoQuestions } from '@/api/video';
import { speak } from '@/utils/speech';
import { OPTION_LABELS, joinChunks, normalize, parsePairs, parseTurns, stringifyTurn, type DialogTurn } from '@/utils/practice';
import { QUESTION_TYPES, questionTypeOptions } from '@/utils/study';

/** 题目归属：任务（task）或视频（video），二选一 */
const props = defineProps<{ task?: Task; video?: { id: number; title: string; subject: string } }>();
const owner = props.video ?? { id: props.task!.id, title: props.task!.title, subject: props.task!.subject };
const api = props.video
    ? { load: () => videoQuestions(owner.id), save: (qs: Partial<Question>[]) => saveVideoQuestions(owner.id, qs), generate: (types: QuestionType[], count: number) => generateVideoQuestions({ id: owner.id, types, count }) }
    : { load: () => listQuestions(owner.id), save: (qs: Partial<Question>[]) => saveQuestions(owner.id, qs), generate: (types: QuestionType[], count: number) => generateQuestions({ task_id: owner.id, types, count }) };
const emit = defineEmits<{ close: []; saved: [count: number] }>();

/** 连连看配对与情景对话的轮次在编辑时拆成结构化字段，保存时再拼回 options */
type EditQuestion = Question & { _key: number; _new?: boolean; _pairs?: { left: string; right: string }[]; _turns?: DialogTurn[] };

const toEdit = (q: Question, extra: Partial<EditQuestion> = {}): EditQuestion => ({
    ...q,
    options: [...q.options],
    answer: [...q.answer],
    _key: ++key,
    _pairs: q.type === 'match' ? parsePairs(q) : undefined,
    _turns: q.type === 'dialog' ? parseTurns(q) : undefined,
    ...extra,
});
const fromEdit = ({ _key, _new, _pairs, _turns, ...q }: EditQuestion): Question => ({
    ...q,
    options: _pairs ? _pairs.map((p) => `${p.left.trim()}|${p.right.trim()}`) : _turns ? _turns.map(stringifyTurn) : q.options,
});

const message = useMessage();
const list = ref<EditQuestion[]>([]);
const loading = ref(false);
const saving = ref(false);
let key = 0;

const isEnglish = owner.subject === 'english';
const EN_TYPES: QuestionType[] = ['word', 'listen', 'dialog'];
const blank = (type: QuestionType): EditQuestion => ({
    id: 0,
    task_id: props.video ? 0 : owner.id,
    video_id: props.video?.id,
    type,
    stem: '',
    options: type === 'choice' ? ['', '', '', ''] : type === 'listen' ? ['', '', ''] : [],
    answer: type === 'choice' || type === 'listen' ? ['0'] : type === 'judge' ? ['1'] : [],
    explain: '',
    lang: EN_TYPES.includes(type) || isEnglish ? 'en-US' : 'zh-CN',
    phonetic: '',
    meaning: '',
    example: '',
    emoji: '',
    sort: 0,
    _key: ++key,
    _new: true,
    _pairs: type === 'match' ? [0, 1, 2].map(() => ({ left: '', right: '' })) : undefined,
    _turns: type === 'dialog' ? [{ line: '', keywords: [], sample: '' }] : undefined,
});

const addOptions = questionTypeOptions.map((o) => ({ label: o.label, key: o.value }));
const add = (t: QuestionType) => list.value.push(blank(t));
const move = (i: number, d: number) => {
    const [x] = list.value.splice(i, 1);
    list.value.splice(i + d, 0, x);
};
const removeOption = (q: EditQuestion, j: number) => {
    q.options.splice(j, 1);
    const a = Number(q.answer[0]);
    if (a === j) q.answer = ['0'];
    else if (a > j) q.answer = [String(a - 1)];
};

// ---------------------------------------------------------------- AI 出题
const genShow = ref(false);
const genTypes = ref<QuestionType[]>(isEnglish ? ['word', 'listen', 'dialog', 'order', 'match', 'dictation'] : owner.subject === 'math' ? ['choice', 'fill'] : owner.subject === 'chinese' ? ['choice', 'dictation', 'recite', 'match'] : ['choice', 'judge', 'read']);
const genTypeOptions = questionTypeOptions.filter((o) => isEnglish || !EN_TYPES.includes(o.value as QuestionType));
const genCount = ref(5);
const generating = ref(false);
const generate = async () => {
    generating.value = true;
    try {
        const r = await api.generate(genTypes.value, genCount.value);
        list.value.push(...r.questions.map((q) => toEdit(q, { id: 0, _new: true })));
        genShow.value = false;
        message.success(`已生成 ${r.questions.length} 道题，检查后记得保存`);
    } finally {
        generating.value = false;
    }
};

// ---------------------------------------------------------------- 保存
const invalid = (q: EditQuestion) => {
    if (q.type === 'match') return q._pairs!.some((p) => !p.left.trim() || !p.right.trim()) ? '每组配对的左右两边都要填写' : '';
    if (q.type === 'order') {
        if (!(q.answer[0] ?? '').trim()) return '请填写正确的句子';
        // 判分时比较拼好的句子，词块按顺序拼起来必须和句子一致（忽略空格、大小写和末尾标点）
        if (q.options.length && normalize(joinChunks(q.options, q.lang)) !== normalize(q.answer[0])) return '词块按顺序拼起来要和句子一致';
        return '';
    }
    if (!q.stem.trim()) return '题干 / 单词不能为空';
    if (q.type === 'listen' && q.options.some((o) => !o.trim())) return '图片选项不能为空';
    if (q.type === 'dialog' && q._turns!.some((t) => !t.line.trim())) return '每一轮都要填写角色说的话';
    if (q.type === 'choice' && q.options.some((o) => !o.trim())) return '选项不能为空';
    if (q.type === 'fill' && !q.answer.length) return '请填写答案';
    if (q.type === 'word' && !q.meaning.trim()) return '请填写释义';
    if (q.type === 'dictation' && q.meaning.includes(q.stem.trim())) return '提示里不要直接写出要听写的字词';
    return '';
};
const save = async () => {
    for (let i = 0; i < list.value.length; i++) {
        const err = invalid(list.value[i]);
        if (err) {
            message.warning(`第 ${i + 1} 题：${err}`);
            return;
        }
    }
    saving.value = true;
    try {
        const r = await api.save(
            list.value.map((x, i) => {
                const q = fromEdit(x);
                return { ...q, stem: q.stem.trim(), sort: i };
            }),
        );
        message.success(`已保存 ${r.saved} 道题`);
        emit('saved', r.saved);
    } finally {
        saving.value = false;
    }
};

onMounted(async () => {
    loading.value = true;
    try {
        list.value = (await api.load()).map((q) => toEdit(q));
    } finally {
        loading.value = false;
    }
});
</script>

<style scoped>
.bar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
}
.gen {
    display: grid;
    gap: 10px;
    max-width: 360px;
}
.list {
    max-height: 60vh;
    overflow-y: auto;
    display: grid;
    gap: 12px;
    padding-right: 4px;
}
.q {
    border: 1px solid var(--sb-border);
    border-radius: 10px;
    padding: 10px 12px;
    display: grid;
    gap: 8px;
}
.q-head {
    display: flex;
    align-items: center;
    gap: 8px;
}
.no {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.spacer {
    flex: 1;
}
.row {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
}
.row > .n-input {
    flex: 1;
    min-width: 140px;
}
.opts {
    display: grid;
    gap: 6px;
}
.opt {
    display: flex;
    align-items: center;
    gap: 6px;
}
.opt-label {
    width: 16px;
    font-weight: 600;
}
.turn {
    display: grid;
    gap: 6px;
    border-left: 3px solid #e5dbff;
    padding-left: 10px;
}
.no.small {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
}
.foot {
    margin-top: 16px;
}
</style>
