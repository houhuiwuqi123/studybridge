<template>
    <div class="fv">
        <div class="fv-head">
            <b>👪 家人的声音</b>
            <span class="hint">录一段爸爸妈妈的话，学习助手和讲一讲的老师就能用这个声音说话（只在自己家里可见）。</span>
        </div>

        <p v-if="!ready" class="hint">要先在服务器上装好本地语音服务（部署时自动安装），才能录家人的声音。</p>
        <template v-else>
            <div v-if="voices.length" class="fv-list">
                <div v-for="v in voices" :key="v.id" class="fv-item" :class="{ on: modelValue === `clone:${v.id}` }">
                    <b>{{ v.name }}</b>
                    <small>{{ Math.round(v.duration_ms / 1000) }} 秒</small>
                    <button type="button" class="mini" :disabled="trying === v.id" @click="tryVoice(v)">{{ trying === v.id ? '合成中…' : '▶ 试听' }}</button>
                    <button type="button" class="mini" :class="{ primary: modelValue !== `clone:${v.id}` }" @click="emit('update:modelValue', `clone:${v.id}`)">{{ modelValue === `clone:${v.id}` ? '✔ 正在用' : '用这个' }}</button>
                    <button type="button" class="mini danger" @click="remove(v)">删除</button>
                </div>
            </div>

            <div class="fv-rec">
                <div class="fv-step">
                    <span class="num">1</span>
                    在安静的地方，用平时说话的语气把这段话读一遍（5~15 秒）：
                </div>
                <div class="fv-text">
                    {{ sentence }}
                    <button type="button" class="mini" :disabled="recording" @click="nextSentence">换一句</button>
                </div>
                <div class="fv-step">
                    <span class="num">2</span>
                    <button v-if="!recording" type="button" class="rec" :disabled="!canRecord || saving" @click="start">🎙 {{ wav ? '重新录' : '开始录音' }}</button>
                    <button v-else type="button" class="rec on" @click="stop">⏹ 读完了（{{ secs }} 秒）</button>
                    <audio v-if="previewUrl" :src="previewUrl" controls class="preview" />
                    <span v-if="!canRecord" class="hint warn">这个浏览器不能录音（要 HTTPS 或 localhost，并允许使用麦克风）</span>
                </div>
                <div v-if="wav" class="fv-step">
                    <span class="num">3</span>
                    <n-input v-model:value="name" size="small" maxlength="20" placeholder="叫什么，比如“妈妈”" style="width: 180px" />
                    <n-button size="small" type="primary" :loading="saving" :disabled="!name.trim()" @click="save">保存这个声音</n-button>
                </div>
                <p class="hint">声音只用来给自己家的孩子朗读。克隆用的是服务器本地的模型，录音不会发到任何外部服务。</p>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import { listFamilyVoices, removeFamilyVoice, uploadFamilyVoice, type FamilyVoice } from '@/api/tts';
import { canRecord, startRecording, toWav, type Recording } from '@/utils/recorder';
import { speak, ttsStatus } from '@/utils/speech';

/** 家人的声音：录音（照着读一段话）→ 保存 → 选为学习助手的声音（clone:<id>） */
defineProps<{ modelValue: string }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const message = useMessage();
const dialog = useDialog();

const SENTENCES = [
    '宝贝，今天的作业做完了吗？做完我们一起去公园散散步，好不好？',
    '小朋友你好，我们一起来读一读课文，读完以后说说你最喜欢哪一段。',
    '今天天气真好，我们先把这道题想一想，想不出来也没关系，慢慢来。',
];
const idx = ref(0);
const sentence = ref(SENTENCES[0]);
const nextSentence = () => {
    idx.value = (idx.value + 1) % SENTENCES.length;
    sentence.value = SENTENCES[idx.value];
    reset();
};

const ready = ref(false);
const voices = ref<FamilyVoice[]>([]);
const load = async () => (voices.value = await listFamilyVoices().catch(() => []));
onMounted(async () => {
    ready.value = (await ttsStatus()).clone;
    if (ready.value) load();
});

// ---------------------------------------------------------------- 录音
const recording = ref(false);
const secs = ref(0);
const wav = ref<Blob | null>(null);
const previewUrl = ref('');
const name = ref('');
const saving = ref(false);
let rec: Recording | null = null;
let timer: number | undefined;
const reset = () => {
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = '';
    wav.value = null;
};
const start = async () => {
    reset();
    try {
        rec = await startRecording();
    } catch {
        return message.warning('拿不到麦克风：请在浏览器地址栏允许使用麦克风');
    }
    recording.value = true;
    secs.value = 0;
    timer = window.setInterval(() => {
        secs.value++;
        if (secs.value >= 30) stop();
    }, 1000);
};
const stop = async () => {
    window.clearInterval(timer);
    recording.value = false;
    if (!rec) return;
    const blob = await rec.stop();
    rec = null;
    try {
        const r = await toWav(blob);
        if (r.seconds < 3) return message.warning('录得太短了，请把整段话读完');
        wav.value = r.wav;
        previewUrl.value = URL.createObjectURL(r.wav);
    } catch {
        message.error('录音处理失败，请再录一次');
    }
};
const save = async () => {
    if (!wav.value) return;
    saving.value = true;
    try {
        const v = await uploadFamilyVoice({ name: name.value.trim(), text: sentence.value, wav: wav.value });
        message.success(`保存好了：「${v.name}」的声音。第一次用它朗读要多等一会儿`);
        name.value = '';
        reset();
        await load();
        emit('update:modelValue', `clone:${v.id}`);
    } finally {
        saving.value = false;
    }
};

// ---------------------------------------------------------------- 试听、删除
const trying = ref(0);
const tryVoice = (v: FamilyVoice) => {
    trying.value = v.id;
    speak(`你好呀，我是${v.name}。今天我们一起好好学习，加油！`, { voice: `clone:${v.id}`, onEnd: () => (trying.value = 0) });
};
const remove = (v: FamilyVoice) =>
    dialog.warning({
        title: '删除家人的声音',
        content: `确定删除「${v.name}」的声音吗？录音会一起删掉。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeFamilyVoice(v.id);
            await load();
        },
    });
onBeforeUnmount(() => {
    window.clearInterval(timer);
    rec?.cancel();
    reset();
});
</script>

<style scoped>
.fv {
    display: grid;
    gap: 10px;
    padding: 12px 14px;
    border: 1px dashed var(--sb-border-strong);
    border-radius: 12px;
    background: var(--sb-surface);
}
.fv-head {
    display: grid;
    gap: 2px;
}
.hint {
    margin: 0;
    font-size: 12px;
    color: var(--sb-text-3);
}
.hint.warn {
    color: #8a5a00;
}
.fv-list {
    display: grid;
    gap: 6px;
}
.fv-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border: 1px solid var(--sb-border);
    border-radius: 10px;
}
.fv-item.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.fv-item b {
    margin-right: auto;
}
.fv-item small {
    color: var(--sb-text-3);
}
.mini {
    padding: 2px 10px;
    border: 1px solid var(--sb-border-strong);
    border-radius: 999px;
    background: var(--sb-surface);
    font-size: 12px;
    cursor: pointer;
}
.mini.primary {
    border-color: var(--sb-primary);
    color: var(--sb-primary-strong);
}
.mini.danger {
    color: #b4402f;
}
.mini:disabled {
    opacity: 0.5;
    cursor: default;
}
.fv-rec {
    display: grid;
    gap: 8px;
}
.fv-step {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 13px;
}
.num {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 12px;
    font-weight: 600;
}
.fv-text {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--sb-fill-2);
    font-family: 'KaiTi', 'STKaiti', serif;
    font-size: 17px;
    line-height: 1.7;
}
.rec {
    padding: 6px 16px;
    border: 0;
    border-radius: 999px;
    background: var(--sb-primary);
    color: #fff;
    font-size: 14px;
    cursor: pointer;
}
.rec.on {
    background: #e0533d;
    animation: pulse 1.2s infinite;
}
.rec:disabled {
    opacity: 0.5;
    cursor: default;
}
.preview {
    height: 32px;
}
@keyframes pulse {
    50% {
        box-shadow: 0 0 0 6px rgba(224, 83, 61, 0.2);
    }
}
</style>
