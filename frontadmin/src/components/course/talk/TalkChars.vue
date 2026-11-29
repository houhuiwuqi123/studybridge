<template>
    <div class="chars">
        <div class="char-row">
            <button v-for="(c, i) in items" :key="c.char + i" type="button" class="char ink" :style="{ animationDelay: `${i * 0.25}s` }" :aria-label="`${c.char}，${pys[i]}，点一下看笔顺`" @click="play(i)">
                <span class="py">{{ pys[i] }}</span>
                <span class="tzg">
                    <svg class="grid" viewBox="0 0 100 100" aria-hidden="true">
                        <rect x="1" y="1" width="98" height="98" />
                        <line x1="50" y1="1" x2="50" y2="99" />
                        <line x1="1" y1="50" x2="99" y2="50" />
                        <line x1="1" y1="1" x2="99" y2="99" />
                        <line x1="99" y1="1" x2="1" y2="99" />
                    </svg>
                    <span v-show="!drawn[i]" class="hz">{{ c.char }}</span>
                    <span :ref="(el) => (boxes[i] = el as HTMLElement)" class="writer" />
                </span>
                <span v-if="c.word" class="word">{{ c.word }}</span>
            </button>
        </div>
        <div class="hint">{{ tip }}</div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { pinyin } from 'pinyin-pro';
import { hanziStrokes } from '@/api/course';

/**
 * 生字：田字格里的字 + 拼音（按词注音，多音字不会注错）+ 课文里的词；点一下演示笔顺并读出来
 *   笔顺数据由后端给（常用字打包在程序里），画笔顺用 hanzi-writer，都是用到时才加载
 */
const props = defineProps<{ items: { char: string; word?: string }[] }>();
const emit = defineEmits<{ (e: 'say', text: string): void }>();

const pys = computed(() =>
    props.items.map((c) => {
        const i = c.word ? [...c.word].indexOf(c.char) : -1;
        if (c.word && i >= 0) return pinyin(c.word, { type: 'array' })[i] ?? pinyin(c.char);
        return pinyin(c.char);
    }),
);

const SIZE = 84;
const boxes = ref<HTMLElement[]>([]);
const drawn = ref<boolean[]>([]);
const tip = ref('点一下字，看看笔顺');
type Writer = { animateCharacter: (o?: { onComplete?: () => void }) => void };
const writers: (Writer | null)[] = [];

/** 笔顺数据：同一页的字一次取回来，记在这里 */
const cache = new Map<string, { strokes: string[]; medians: number[][][] } | null>();
const loadAll = async () => {
    const need = [...new Set(props.items.map((c) => c.char))].filter((c) => !cache.has(c));
    if (!need.length) return;
    const r = await hanziStrokes(need.join('')).catch(() => null);
    for (const c of need) cache.set(c, r?.chars[c] ?? null);
};

const play = async (i: number) => {
    const c = props.items[i];
    emit('say', c.word ? `${c.char}，${c.word}的${c.char}` : c.char);
    await loadAll();
    const data = cache.get(c.char);
    if (!data) {
        tip.value = `「${c.char}」暂时没有笔顺演示`;
        return;
    }
    tip.value = '跟着一笔一笔写';
    if (!writers[i]) {
        const HanziWriter = (await import('hanzi-writer')).default;
        writers[i] = HanziWriter.create(boxes.value[i], c.char, {
            width: SIZE,
            height: SIZE,
            padding: 6,
            showCharacter: false,
            showOutline: true,
            strokeColor: '#2b2b2b',
            outlineColor: '#e6dfcc',
            strokeAnimationSpeed: 1,
            delayBetweenStrokes: 220,
            charDataLoader: (_ch, onLoad) => onLoad(data),
        }) as unknown as Writer;
        drawn.value[i] = true;
    }
    writers[i]!.animateCharacter();
};
onBeforeUnmount(() => (writers.length = 0));
</script>

<style scoped>
.chars {
    display: grid;
    gap: 6px;
}
.char-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}
.char {
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: 4px;
    border: 0;
    border-radius: 10px;
    background: none;
    cursor: pointer;
    font: inherit;
}
.char:hover {
    background: rgba(0, 0, 0, 0.03);
}
.py {
    font-family: 'Segoe UI', 'Arial', sans-serif;
    font-size: 17px;
    color: var(--tk-blue, #2f6fd6);
    min-height: 22px;
}
.tzg {
    position: relative;
    width: 84px;
    height: 84px;
}
.grid {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}
.grid rect {
    fill: var(--tk-paper, #fff);
    stroke: var(--tk-red, #e0533d);
    stroke-width: 2;
}
.grid line {
    stroke: var(--tk-red, #e0533d);
    stroke-width: 1;
    stroke-dasharray: 4 4;
    opacity: 0.6;
}
.hz {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: 'KaiTi', 'STKaiti', '楷体', 'Kaiti SC', serif;
    font-size: 62px;
    line-height: 1;
    color: var(--tk-ink, #2b2b2b);
}
.writer {
    position: absolute;
    inset: 0;
}
.word {
    font-family: var(--talk-font);
    font-size: 15px;
    color: var(--tk-ink-2, #555);
}
.hint {
    font-size: 12px;
    color: var(--tk-muted, #9a8f74);
}
.ink {
    opacity: 0;
    animation: ink 0.6s ease-out forwards;
}
@keyframes ink {
    from {
        opacity: 0;
        transform: translateY(4px);
    }
    to {
        opacity: 1;
        transform: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .ink {
        animation: none;
        opacity: 1;
    }
}
</style>
