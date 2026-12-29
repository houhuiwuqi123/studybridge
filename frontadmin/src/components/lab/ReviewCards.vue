<template>
    <div class="layer" role="dialog" aria-modal="true" aria-label="复习卡" @click.self="emit('close')">
        <div class="box" :style="{ '--c': color }">
            <header>
                <b>🔁 今日复习</b>
                <span v-if="items.length" class="muted">第 {{ Math.min(i + 1, items.length) }} / {{ items.length }} 张</span>
                <button type="button" class="x" aria-label="关闭" @click="emit('close')">✕</button>
            </header>

            <div v-if="loading" class="muted">正在准备复习卡…</div>

            <template v-else-if="cur">
                <div class="star">
                    <!-- 孩子端换成星球小样（slot icon，设计总监 12-29：不用写实 🧠） -->
                    <span><slot name="icon" :course="cur.course">{{ courseOf(cur.course)?.icon }}</slot> {{ courseOf(cur.course)?.name }}</span>
                    <b>「{{ cur.name }}」</b>
                    <small class="muted">{{ cur.step ? `第 ${cur.step + 1} 次复习` : '学完以后第一次复习' }}</small>
                </div>
                <CheckQuestion :key="i" :check="cur.check" @answered="onAnswered" />
                <p v-if="nextText" class="next">{{ nextText }}</p>
                <div v-if="answered" class="btns">
                    <button type="button" class="go" @click="i++">{{ i < items.length - 1 ? '下一张 →' : '复习完了 ✓' }}</button>
                </div>
            </template>

            <div v-else class="end">
                <template v-if="items.length">
                    <div class="big" aria-hidden="true">🎉</div>
                    <b>今天的复习做完了！答对 {{ rights }} / {{ items.length }} 张</b>
                    <p class="muted">隔几天再复习一次，记得最牢。答错的那几颗，明天会再来。</p>
                </template>
                <!-- 取失败不能说成“没有”（产品 12-29：信封上写着 3、面板说没有，孩子会以为做完了） -->
                <template v-else-if="failed">
                    <div class="big" aria-hidden="true">📡</div>
                    <b>没取到，等一下再试</b>
                    <button type="button" class="go retry" @click="load">再试一次</button>
                </template>
                <template v-else>
                    <div class="big" aria-hidden="true">✨</div>
                    <b>今天没有要复习的</b>
                    <p class="muted">{{ nextAt ? `下一次复习在 ${formatDay(nextAt)}。` : '学完一颗星，2 天后会请你复习一次。' }}</p>
                </template>
                <!-- 取失败时“好的”是次按钮，主按钮是“再试一次”（设计总监 12-29） -->
                <button type="button" class="go ok" :class="{ minor: failed }" @click="emit('close')">好的</button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import CheckQuestion from './CheckQuestion.vue';
import { answerReview, reviewCards, type ReviewItem } from '@/api/lab';
import { courseOf } from '@/utils/academy';

/**
 * 复习卡（间隔重复）：学完一颗星 2 天后复习一次，答对一次往后推（7、21、60 天），答错 1 天后从头再来。
 * 每颗星出一道题（老师备课出的题库里随机一道），一天最多 5 张。
 */
const props = defineProps<{ childId: number }>();
const emit = defineEmits<{ close: []; done: [left: number] }>();

const loading = ref(true);
const items = ref<ReviewItem[]>([]);
const nextAt = ref(0);
const i = ref(0);
const answered = ref(false);
const nextText = ref('');
const rights = ref(0);
const cur = computed(() => items.value[i.value]);
const color = computed(() => courseOf(cur.value?.course ?? '')?.color ?? '#38BDF8');

const formatDay = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

const failed = ref(false);
async function load() {
    loading.value = true;
    failed.value = false;
    try {
        const r = await reviewCards(props.childId);
        if (!r) failed.value = true;
        items.value = r?.items ?? [];
        nextAt.value = r?.next_at ?? 0;
    } catch {
        failed.value = true;
    } finally {
        loading.value = false;
    }
}
onMounted(load);

const onAnswered = async (ok: boolean) => {
    const c = cur.value;
    if (!c) return;
    if (ok) rights.value++;
    answered.value = true;
    nextText.value = '';
    try {
        const r = await answerReview({ child_id: props.childId, course: c.course, node: c.node, right: ok });
        const days = Math.max(1, Math.round((r.next_at * 1000 - Date.now()) / 86400000));
        nextText.value = ok ? `记住了！${days} 天后再复习一次。` : '没关系，看看讲解。明天再复习一次。';
    } catch {
        /* 记不上也不影响继续复习 */
    }
    if (i.value === items.value.length - 1) emit('done', 0);
};

// 换到下一张时重置
watch(i, () => {
    answered.value = false;
    nextText.value = '';
});
</script>

<style scoped>
.layer {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(2, 6, 23, 0.6);
}
.box {
    width: min(620px, 100%);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    display: grid;
    gap: 14px;
    padding: 18px 22px 22px;
    border-radius: 20px;
    background: radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--c) 16%, transparent), transparent 60%), linear-gradient(160deg, #0b1036, #070b24);
    border: 1px solid color-mix(in srgb, var(--c) 35%, rgba(248, 250, 252, 0.08));
    color: var(--k-strong, #f8fafc);
}
header {
    display: flex;
    align-items: center;
    gap: 12px;
}
header b {
    font-size: 17px;
}
.x {
    margin-left: auto;
    border: none;
    background: transparent;
    color: var(--k-muted, #94a3b8);
    font-size: 18px;
    cursor: pointer;
}
.star {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    color: var(--c);
}
.muted {
    color: var(--k-muted, #94a3b8);
}
.next {
    margin: 0;
    color: #a7f3d0;
    font-size: 14px;
}
.btns {
    display: flex;
    justify-content: flex-end;
}
.go {
    padding: 8px 18px;
    border-radius: 10px;
    border: none;
    background: var(--c);
    color: #0b1036;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
}
.end {
    display: grid;
    justify-items: center;
    gap: 8px;
    text-align: center;
    padding: 12px 0;
}
.end p {
    margin: 0;
}
.big {
    font-size: 40px;
}
</style>
