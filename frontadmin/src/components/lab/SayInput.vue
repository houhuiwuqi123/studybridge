<template>
    <div class="say">
        <n-input :value="modelValue" type="textarea" :autosize="{ minRows: rows, maxRows: 6 }" :placeholder="placeholder" :maxlength="maxlength" @update:value="(v: string) => emit('update:modelValue', v)" />
        <button v-if="canRecognize" type="button" class="mic" :class="{ on: listening }" :aria-label="listening ? '说完了' : '用说的'" :title="listening ? '说完了' : '不想打字？用说的'" @click="toggle">
            <n-icon :size="20"><stop v-if="listening" /><mic-outline v-else /></n-icon>
        </button>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { MicOutline, Stop } from '@vicons/ionicons5';
import { canRecognize, createRecognizer, stopSpeak, type Recognizer } from '@/utils/speech';

/** 孩子说想法的输入框：可以打字，也可以按话筒用说的（语音转成文字） */
const props = withDefaults(defineProps<{ modelValue: string; placeholder?: string; rows?: number; maxlength?: number }>(), { placeholder: '', rows: 2, maxlength: 300 });
const emit = defineEmits<{ 'update:modelValue': [string] }>();
const message = useMessage();

const listening = ref(false);
let rec: Recognizer | null = null;
const toggle = () => {
    if (listening.value) {
        rec?.stop();
        return;
    }
    stopSpeak();
    const before = props.modelValue;
    rec = createRecognizer({
        onText: (t) => emit('update:modelValue', `${before}${t}`.slice(0, props.maxlength)),
        onEnd: () => (listening.value = false),
        onError: (msg) => message.warning(msg),
    });
    if (!rec) return;
    listening.value = true;
    rec.start();
};
onBeforeUnmount(() => rec?.abort());
</script>

<style scoped>
.say {
    display: flex;
    gap: 8px;
    align-items: flex-end;
}
.mic {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: none;
    cursor: pointer;
    background: var(--sb-primary-soft);
    color: var(--sb-primary);
    display: grid;
    place-items: center;
}
.mic.on {
    background: #fa5252;
    color: #fff;
}
</style>
