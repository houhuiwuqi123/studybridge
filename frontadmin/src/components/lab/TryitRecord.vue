<template>
    <div class="tryit">
        <span class="lk">🛠️ 课后动手做</span>
        <p class="what">{{ text }}</p>

        <div v-if="saved && !editing" class="done">
            <img v-if="saved.photo" :src="saved.photo" alt="做出来的样子" class="photo" />
            <div>
                <b>✓ 你做过了</b>
                <p v-if="saved.text">{{ saved.text }}</p>
                <button type="button" class="link" @click="edit">再记一次</button>
            </div>
        </div>

        <button v-else-if="!editing" type="button" class="go" @click="edit">我做了！记下结果</button>

        <div v-else class="form">
            <SayInput v-model="result" :rows="2" :maxlength="500" placeholder="你看到了什么？结果和你想的一样吗？" />
            <div class="row">
                <label class="pick">
                    📷 {{ photo ? '换一张照片' : '拍张照片（可以不拍）' }}
                    <input type="file" accept="image/*" capture="environment" @change="onFile" />
                </label>
                <img v-if="photo" :src="photo" alt="预览" class="thumb" />
                <span v-if="uploading" class="muted">正在上传…</span>
            </div>
            <div class="row end">
                <button type="button" class="ghost" @click="editing = false">先不记</button>
                <button type="button" class="go" :disabled="(!result.trim() && !photo) || uploading || saving" @click="save">{{ saving ? '保存中…' : '记下来' }}</button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useMessage } from 'naive-ui';
import SayInput from './SayInput.vue';
import { saveTryit, uploadLabPhoto, type GameProgress } from '@/api/lab';

/**
 * 课后动手做：在家做完小实验 / 小游戏，说一句结果、拍张照片（可以不拍），家长端报告里能看到。
 * 学完以后什么时候做都行：探索舱的“想一想”和“点亮”页都有这张卡。
 */
const props = defineProps<{ childId: number; course: string; node: string; text: string; saved?: { text: string; photo: string; at: number } }>();
const emit = defineEmits<{ saved: [GameProgress] }>();
const message = useMessage();

const editing = ref(false);
const result = ref('');
const photo = ref('');
const uploading = ref(false);
const saving = ref(false);

const edit = () => {
    result.value = props.saved?.text ?? '';
    photo.value = props.saved?.photo ?? '';
    editing.value = true;
};

const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    uploading.value = true;
    try {
        photo.value = (await uploadLabPhoto(props.childId, f)).url;
    } finally {
        uploading.value = false;
    }
};

const save = async () => {
    saving.value = true;
    try {
        const g = await saveTryit({ child_id: props.childId, course: props.course, node: props.node, text: result.value.trim(), photo: photo.value || undefined });
        emit('saved', g);
        editing.value = false;
        message.success('记下来了！动手做过，才是真的懂了 👍');
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.tryit {
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
    display: grid;
    gap: 8px;
}
.lk {
    font: 600 11px ui-monospace, Consolas, monospace;
    letter-spacing: 0.2em;
    color: var(--c);
}
.what {
    margin: 0;
    line-height: 1.7;
    color: #e2e8f0;
}
.done {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    color: #a7f3d0;
}
.done p {
    margin: 4px 0;
    color: #e2e8f0;
    white-space: pre-wrap;
}
.photo {
    width: 96px;
    height: 96px;
    object-fit: cover;
    border-radius: 10px;
}
.form {
    display: grid;
    gap: 10px;
}
.row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
}
.row.end {
    justify-content: flex-end;
}
.pick {
    position: relative;
    padding: 6px 12px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.2);
    color: #e2e8f0;
    font-size: 13px;
    cursor: pointer;
}
.pick input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
}
.thumb {
    width: 48px;
    height: 48px;
    object-fit: cover;
    border-radius: 8px;
}
.go,
.ghost,
.link {
    font: inherit;
    cursor: pointer;
}
.go {
    justify-self: start;
    padding: 8px 16px;
    border-radius: 10px;
    border: none;
    background: var(--c);
    color: #0b1036;
    font-weight: 600;
}
.go:disabled {
    opacity: 0.45;
    cursor: default;
}
.ghost {
    padding: 8px 16px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: transparent;
    color: #f8fafc;
}
.link {
    padding: 0;
    border: none;
    background: none;
    color: var(--c);
    font-size: 13px;
}
.muted {
    color: #94a3b8;
    font-size: 13px;
}
</style>
