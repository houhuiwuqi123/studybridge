<template>
    <div class="make">
        <div class="brief">
            <div class="goal">🎯 {{ def.goal }}</div>
            <div class="cols">
                <div>
                    <b>🧰 可以用的东西</b>
                    <ul>
                        <li v-for="m in def.materials" :key="m">{{ m }}</li>
                    </ul>
                </div>
                <div>
                    <b>📏 规矩</b>
                    <ul>
                        <li v-for="r in def.rules" :key="r">{{ r }}</li>
                    </ul>
                    <b>🔬 怎么算做成</b>
                    <p>{{ def.test }}</p>
                </div>
            </div>
            <p class="no-how">这里不教你怎么做。先动手，卡住了再来要一张“工具卡”。</p>
        </div>

        <!-- 工具卡：自己来要才给 -->
        <div class="tools">
            <div class="tools-head">
                <b>🃏 工具卡</b>
                <span class="muted">要过 {{ log.tools.length }} / {{ def.tools.length }} 张 · 要卡不丢人，知道自己缺什么才会来要</span>
            </div>
            <div class="tool-list">
                <div v-for="(t, i) in def.tools" :key="i" class="tool" :class="{ open: log.tools.includes(i) }">
                    <template v-if="log.tools.includes(i)">
                        <b>{{ t.title }}</b>
                        <p>{{ t.text }}</p>
                    </template>
                    <button v-else type="button" :disabled="done" @click="takeTool(i)">🂠 我卡住了，翻开第 {{ i + 1 }} 张</button>
                </div>
            </div>
        </div>

        <!-- 这一次尝试 -->
        <div v-if="!done" class="form">
            <h4>第 {{ attempt.no }} 次尝试</h4>
            <label>动手之前：你打算怎么做？<small>（一句话就行）</small></label>
            <SayInput v-model="log.plan" placeholder="比如：我想把纸卷起来试试" :rows="1" />
            <p class="go">👉 现在去做吧。做完（或者做塌了）再回来，这个页面会等你。</p>
            <n-button v-if="!reporting" type="primary" secondary :loading="saving" @click="startReport">我试过了，来记一笔</n-button>

            <template v-if="reporting">
                <label>结果怎么样？</label>
                <div class="results">
                    <button v-for="(r, k) in MAKE_RESULTS" :key="k" type="button" class="result" :class="{ on: log.result === k }" :aria-pressed="log.result === k" @click="log.result = k">{{ r.emoji }} {{ r.label }}</button>
                </div>
                <template v-if="log.result">
                    <label>发生了什么？</label>
                    <SayInput v-model="log.what" placeholder="把你看到的说出来" />
                    <label>{{ log.result === 'ok' ? '哪里还不够好？' : '是从哪儿坏的？哪里没成？' }}</label>
                    <SayInput v-model="log.broke" :placeholder="log.result === 'ok' ? '比如：再放一本书就歪了' : '比如：中间先弯下去的'" :rows="1" />
                    <label>如果再做一次，你想改哪里？</label>
                    <SayInput v-model="log.next" placeholder="一次只改一个地方，才知道是什么起了作用" :rows="1" />
                    <label>给它拍张照<small>（可以不拍；塌掉的样子也值得拍）</small></label>
                    <div class="photo">
                        <img v-if="log.photo" :src="log.photo" alt="这一次做出来的样子" />
                        <label class="photo-btn" :class="{ busy: uploading }">
                            <input type="file" accept="image/*" capture="environment" :disabled="uploading" @change="onPhoto" />
                            {{ uploading ? '正在上传…' : log.photo ? '换一张' : '📷 拍照 / 选照片' }}
                        </label>
                    </div>
                    <div class="btns">
                        <n-button type="primary" :loading="saving" :disabled="!ready" @click="finish">记下这一次</n-button>
                    </div>
                </template>
            </template>
        </div>

        <div v-else class="after" :class="log.result">
            <span class="end-emoji" aria-hidden="true">{{ log.result ? MAKE_RESULTS[log.result].emoji : '' }}</span>
            <h3 v-if="log.result === 'ok'">做成了！这是你的第 {{ attempt.no }} 次尝试。</h3>
            <h3 v-else>第 {{ attempt.no }} 次尝试记下来了。{{ log.result === 'fail' ? '没成的这一次，比成了的更有用——你知道了哪里不行。' : '成了一半，说明方向对了一部分。' }}</h3>
            <p v-if="log.next">下一次你想改的是：<b>{{ log.next }}</b></p>
            <div class="btns">
                <n-button @click="emit('close')">收工</n-button>
                <n-button type="primary" @click="emit('again')">🔁 {{ log.result === 'ok' ? '做一个更好的' : '改一改再来' }}（第 {{ attempt.no + 1 }} 次）</n-button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useMessage } from 'naive-ui';
import SayInput from './SayInput.vue';
import { saveLabAttempt, uploadLabPhoto, type LabAttempt, type LabChallenge, type MakeLog } from '@/api/lab';
import { MAKE_RESULTS } from '@/utils/lab';

/**
 * 造物挑战：先见问题再学工具。不给做法，孩子先动手；卡住了自己来翻“工具卡”（只给一个可以去试的问题，不给答案）
 * 每一次尝试都记下：打算怎么做 → 结果 → 从哪儿坏的 → 下次改什么
 */
const props = defineProps<{ challenge: LabChallenge; attempt: LabAttempt }>();
const emit = defineEmits<{ update: [LabAttempt]; again: []; close: [] }>();
const message = useMessage();
const def = computed(() => props.challenge.make!);

const blank = (): MakeLog => ({ plan: '', tools: [], result: '', what: '', broke: '', next: '', photo: '' });
const log = ref<MakeLog>({ ...blank(), ...JSON.parse(JSON.stringify(props.attempt.make ?? {})) });
const done = computed(() => props.attempt.status === 'done');
const reporting = ref(!!log.value.result);

const saving = ref(false);
const save = async (status: 'doing' | 'done') => {
    saving.value = true;
    try {
        emit('update', await saveLabAttempt({ id: props.attempt.id, status, make: log.value }));
    } finally {
        saving.value = false;
    }
};
const takeTool = (i: number) => {
    log.value.tools = [...log.value.tools, i];
    save('doing');
};
/** 去动手之前先存一下打算，回来还在 */
const startReport = async () => {
    reporting.value = true;
    await save('doing');
};
const ready = computed(() => !!log.value.result && log.value.what.trim().length >= 2);
const finish = () => save('done');

const uploading = ref(false);
const onPhoto = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return message.warning('请选一张照片');
    if (file.size > 10 * 1024 * 1024) return message.warning('照片太大了，请选 10MB 以内的');
    uploading.value = true;
    try {
        log.value.photo = (await uploadLabPhoto(props.attempt.child_id, file)).url;
    } finally {
        uploading.value = false;
    }
};
</script>

<style scoped>
.make {
    display: grid;
    gap: 14px;
}
.brief {
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 12px 16px;
    display: grid;
    gap: 8px;
}
.goal {
    font-size: 16px;
    font-weight: 600;
}
.cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px 24px;
}
ul {
    margin: 4px 0 8px;
    padding-left: 20px;
    line-height: 1.8;
}
.cols p {
    margin: 4px 0 0;
    line-height: 1.7;
}
.no-how {
    margin: 0;
    color: var(--sb-primary-strong);
    font-size: 13px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 13px;
}
.tools-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 8px;
}
.tool-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 8px;
}
.tool {
    border: 2px dashed var(--sb-border-strong);
    border-radius: 12px;
    min-height: 72px;
    display: grid;
}
.tool.open {
    border-style: solid;
    border-color: #ffd43b;
    background: #fff9db;
    padding: 10px 12px;
    align-content: start;
    gap: 4px;
}
.tool p {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: #5c4400;
}
.tool button {
    border: none;
    background: none;
    color: var(--sb-text-2);
    cursor: pointer;
    font-size: 14px;
    padding: 10px;
}
.tool button:disabled {
    cursor: default;
    opacity: 0.5;
}
.form {
    display: grid;
    gap: 8px;
}
h3,
h4 {
    margin: 0;
}
h4 {
    font-size: 16px;
}
.form > label {
    font-size: 14px;
    font-weight: 500;
    margin-top: 6px;
}
label small {
    font-weight: 400;
    color: var(--sb-text-3);
    margin-left: 4px;
}
.go {
    margin: 6px 0;
    line-height: 1.7;
}
.results {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.result {
    border: 2px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text);
    border-radius: 12px;
    padding: 8px 16px;
    cursor: pointer;
    font-size: 14px;
}
.result.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
    font-weight: 600;
}
.photo {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}
.photo img {
    width: 140px;
    height: 105px;
    object-fit: cover;
    border-radius: 10px;
}
.photo-btn {
    position: relative;
    border: 1px dashed var(--sb-border-strong);
    border-radius: 10px;
    padding: 8px 14px;
    cursor: pointer;
    font-size: 14px;
}
.photo-btn.busy {
    opacity: 0.6;
}
.photo-btn input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
}
.btns {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
    margin-top: 6px;
}
.after {
    display: grid;
    gap: 8px;
    border-radius: 14px;
    padding: 16px;
    background: #fff4e6;
}
.after.ok {
    background: var(--sb-accent-soft);
}
.after p {
    margin: 0;
    line-height: 1.7;
}
.end-emoji {
    font-size: 40px;
    line-height: 1;
}
</style>
