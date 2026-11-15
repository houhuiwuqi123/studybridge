<template>
    <section v-if="current" class="today-en">
        <div class="left">
            <span class="eyebrow">● READY, SET, LEARN!</span>
            <h2>今天，和{{ tutorName }}闯过这一课！</h2>
            <div class="muted">认一个词，懂一句话，离终点就近了一点。</div>
            <div class="actions">
                <n-button type="primary" round @click="go(`/english/read?text=${current.text.id}`)">{{ current.text.read_count ? '再读一遍' : '开始精读' }} →</n-button>
                <n-button round secondary :disabled="!stats.due" @click="go('/english/words?review=1')">↻ 复习生词 {{ stats.due }}</n-button>
            </div>
        </div>
        <button type="button" class="unit" @click="go(`/english/read?text=${current.text.id}`)">
            <span class="tags">
                <span class="tag">{{ bookTitle }}</span>
                <span class="unit-no">{{ current.unit.no.toUpperCase() }}</span>
            </span>
            <b class="unit-title en">{{ current.unit.title }}</b>
            <span class="text-line">
                {{ current.text.title }} · {{ current.text.sentence_count }} 句
                <template v-if="current.text.read_count"> · 读过 {{ current.text.read_count }} 遍</template>
            </span>
            <span class="muted">🕒 每次学一点，建议 10 分钟</span>
            <span class="art" aria-hidden="true">{{ ART[(current.unit.no.match(/\d+/)?.[0] ?? '0') as keyof typeof ART] ?? '📘' }}</span>
        </button>
    </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { listTexts, listWords, type EnTextItem, type WordStats } from '@/api/english';

const props = defineProps<{ childId: number; tutorName: string; /** 今天英语任务所在的单元，优先显示 */ unitHint?: number }>();
const router = useRouter();
const go = (path: string) => router.push(path);

/** 单元插画（emoji），按 Unit 序号 */
const ART = { '1': '🤝', '2': '👨‍👩‍👧', '3': '🐼', '4': '🌳', '5': '🌈', '6': '🔢' } as const;

const current = ref<{ unit: { id: number; no: string; title: string }; text: EnTextItem } | null>(null);
const bookTitle = ref('');
const stats = ref<WordStats>({ total: 0, due: 0, mastered: 0 });

const load = async () => {
    current.value = null;
    if (!props.childId) return;
    const [shelf, words] = await Promise.all([listTexts(props.childId).catch(() => null), listWords({ child_id: props.childId }).catch(() => null)]);
    if (words) stats.value = words.stats;
    if (!shelf) return;
    bookTitle.value = shelf.book_title;
    const units = shelf.units.filter((u) => u.texts.length);
    // 今天排到的单元 → 第一篇没读过的课文所在单元 → 第一个单元
    const unit = units.find((u) => u.id === props.unitHint) ?? units.find((u) => u.texts.some((t) => !t.read_count)) ?? units[0];
    if (!unit) return;
    const text = unit.texts.find((t) => !t.read_count) ?? unit.texts[0];
    current.value = { unit, text };
};
watch(() => [props.childId, props.unitHint], load, { immediate: true });
</script>

<style scoped>
.today-en {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    gap: 18px;
    align-items: stretch;
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: var(--sb-radius-lg);
    padding: 20px 22px;
}
.left {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 8px;
}
.eyebrow {
    font-size: 11px;
    letter-spacing: 2px;
    color: var(--sb-accent);
}
.left h2 {
    margin: 0;
    font-size: 24px;
}
.actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 6px;
}
.unit {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 6px;
    text-align: left;
    border: none;
    border-radius: calc(var(--sb-radius-lg) - 4px);
    background: linear-gradient(120deg, var(--sb-primary-soft), var(--sb-paper));
    padding: 18px 20px;
    cursor: pointer;
    font: inherit;
    color: inherit;
}
.unit:focus-visible {
    outline: 3px solid var(--sb-primary-border);
}
.tags {
    display: flex;
    align-items: center;
    gap: 8px;
}
.tag {
    font-size: 12px;
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: 8px;
    padding: 1px 8px;
}
.unit-no {
    font-size: 11px;
    letter-spacing: 2px;
    color: var(--sb-text-3);
}
.en {
    font-family: var(--sb-font-en);
}
.unit-title {
    font-size: 30px;
    font-weight: 500;
    color: var(--sb-text);
    position: relative;
    z-index: 1;
}
.text-line {
    font-size: 13px;
    color: var(--sb-text-2);
    position: relative;
    z-index: 1;
}
.art {
    position: absolute;
    right: 14px;
    bottom: -6px;
    font-size: 84px;
    opacity: 0.9;
    pointer-events: none;
}
@media (max-width: 760px) {
    .today-en {
        grid-template-columns: 1fr;
        padding: 16px;
    }
    .left h2 {
        font-size: 20px;
    }
    .unit {
        padding: 14px 16px;
    }
    .unit-title {
        font-size: 24px;
        padding-right: 52px;
    }
    .art {
        font-size: 40px;
        top: 10px;
        right: 12px;
        bottom: auto;
    }
}
</style>
