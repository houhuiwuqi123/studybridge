<template>
    <div class="mc">
        <SayInput v-if="stage === 'write'" v-model="plan" :rows="rows" :maxlength="maxlength" :placeholder="placeholder ?? (ethics ? '写下你的想法：你怎么看、为什么…' : '写下你的办法：怎么做、为什么这样做…')" />
        <p v-else class="my-plan">{{ plan }}</p>

        <div v-if="mentor" class="mentor" aria-live="polite">
            <div class="m-head">{{ ethics ? '🗣️ 辩友' : '🧑‍🚀 导师' }}</div>
            <p v-if="mentor.praise" class="m-praise">{{ mentor.praise }}</p>
            <div v-if="mentor.checks && !mentor.retry" class="m-checks">
                <span v-for="c in checkLabels" :key="c.key" :class="{ ok: mentor.checks[c.key] }">{{ mentor.checks[c.key] ? '✓' : '○' }} {{ c.label }}</span>
            </div>
            <p v-if="mentor.followup" class="m-ask"><b>{{ mentor.retry ? '提示' : '想一想' }}</b>{{ mentor.followup }}</p>
            <p v-if="stage === 'wrapped' && reply.trim()" class="my-plan">{{ reply }}</p>
            <p v-if="wrap" class="m-wrap">{{ wrap }}</p>
        </div>

        <n-button v-if="stage === 'write'" type="primary" block :disabled="plan.trim().length < 6" :loading="sending" @click="sendPlan">{{ ethics ? '说给辩友听 →' : '交给导师看看 →' }}</n-button>
        <template v-else-if="stage === 'reply'">
            <SayInput v-model="reply" :rows="2" :maxlength="500" placeholder="回答上面的问题…" />
            <n-button type="primary" block :disabled="reply.trim().length < 2" :loading="sending" @click="sendReply">回答 →</n-button>
        </template>
        <template v-else>
            <slot name="before-finish" />
            <n-button type="primary" block :loading="busy" @click="emit('finish', thought())">{{ finishLabel }}</n-button>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import SayInput from './SayInput.vue';
import type { MentorReply } from '@/api/lab';

/**
 * 导师（伦理课是“辩友”）：孩子写方案 → 导师具体肯定一处、看三点、追问最缺的那一点 → 孩子回应 → 导师收尾 → finish
 *   写得太敷衍（“不知道”）导师会请孩子再写，最多退两次，之后照样往下走；导师没回上来（网络等）也不卡住孩子
 * send：把方案（和第二轮的追问、回应）交给后端；finish 带上“方案 + 问答”的全文，记进点亮记录 / 综合任务
 */
const props = withDefaults(
    defineProps<{
        send: (body: { plan: string; followup?: string; reply?: string }) => Promise<MentorReply>;
        ethics?: boolean;
        knowledgeLabel: string;
        finishLabel: string;
        placeholder?: string;
        busy?: boolean;
        rows?: number;
        maxlength?: number;
    }>(),
    { ethics: false, busy: false, rows: 3, maxlength: 800, placeholder: undefined },
);
const emit = defineEmits<{ finish: [thought: string] }>();

type Stage = 'write' | 'reply' | 'wrapped';
const stage = ref<Stage>('write');
const plan = ref('');
const reply = ref('');
const mentor = ref<MentorReply | null>(null);
const wrap = ref('');
const retries = ref(0);
const sending = ref(false);

const checkLabels = computed<{ key: 'knowledge' | 'concrete' | 'risk'; label: string }[]>(() =>
    props.ethics
        ? [
              { key: 'knowledge', label: '说出了立场' },
              { key: 'concrete', label: '给出了理由' },
              { key: 'risk', label: '想到了反对的声音' },
          ]
        : [
              { key: 'knowledge', label: props.knowledgeLabel },
              { key: 'concrete', label: '办法具体能做' },
              { key: 'risk', label: '想到了可能出的问题' },
          ],
);

const sendPlan = async () => {
    sending.value = true;
    try {
        const r = await props.send({ plan: plan.value.trim() });
        mentor.value = r;
        wrap.value = '';
        if (r.retry && retries.value < 2) {
            retries.value++;
            return;
        }
        if (r.retry) mentor.value = { ...r, retry: false, followup: r.followup || '你觉得这个办法最可能在哪里出问题？' };
        stage.value = 'reply';
    } catch {
        stage.value = 'wrapped';
    } finally {
        sending.value = false;
    }
};
const sendReply = async () => {
    sending.value = true;
    try {
        const r = await props.send({ plan: plan.value.trim(), followup: mentor.value?.followup ?? '', reply: reply.value.trim() });
        wrap.value = r.wrap ?? '';
        if (r.retry && retries.value < 2) {
            retries.value++;
            return;
        }
        stage.value = 'wrapped';
    } catch {
        stage.value = 'wrapped';
    } finally {
        sending.value = false;
    }
};
const who = computed(() => (props.ethics ? '辩友' : '导师'));
/** 方案 + 问答，一行一段（家长端报告能看到） */
const thought = () =>
    [plan.value.trim(), mentor.value?.followup && `${who.value}问：${mentor.value.followup}`, reply.value.trim() && `我答：${reply.value.trim()}`, wrap.value && `${who.value}：${wrap.value}`].filter(Boolean).join('\n');
</script>

<style scoped>
.mc {
    display: grid;
    gap: 12px;
}
.my-plan {
    margin: 0;
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(248, 250, 252, 0.05);
    white-space: pre-wrap;
    line-height: 1.7;
    color: #e2e8f0;
}
.mentor {
    display: grid;
    gap: 8px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
    background: color-mix(in srgb, var(--c) 10%, transparent);
}
.m-head {
    font-size: 13px;
    font-weight: 600;
    color: var(--c);
}
.m-praise,
.m-wrap {
    margin: 0;
    line-height: 1.7;
    color: #f8fafc;
}
.m-wrap {
    color: #a7f3d0;
}
.m-checks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.m-checks span {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12px;
    border: 1px solid rgba(248, 250, 252, 0.16);
    color: #94a3b8;
}
.m-checks span.ok {
    border-color: rgba(52, 211, 153, 0.6);
    color: #6ee7b7;
}
.m-ask {
    margin: 0;
    display: grid;
    gap: 2px;
    line-height: 1.7;
    color: #fde68a;
}
.m-ask b {
    font-size: 12px;
    color: var(--c);
}
</style>
