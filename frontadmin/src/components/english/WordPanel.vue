<template>
    <div class="panel">
        <template v-if="word">
            <div class="panel-top">
                <span class="label">📇 单词小卡片</span>
                <span v-if="isKey" class="key-tag">本单元重点词</span>
            </div>
            <div class="word-row">
                <div>
                    <div class="word en">{{ word }}</div>
                    <div v-if="entry?.phonetic" class="phonetic">{{ entry.phonetic }}</div>
                </div>
                <button type="button" class="round" aria-label="听发音" @click="say(word)">🔊</button>
            </div>
            <div class="zh">{{ entry?.zh ? `意思：${entry.zh}` : '词典里还没有这个词，可以请爸爸妈妈帮忙查一查' }}</div>

            <div v-if="sentence" class="in-text">
                <span class="quote">“</span>
                <span class="en">{{ sentence.en }}</span>
                <button type="button" class="play" aria-label="朗读这句" @click="say(sentence.en)">▶</button>
                <div v-if="sentence.zh" class="muted in-zh">{{ sentence.zh }}</div>
            </div>

            <div class="ask">这个词，哪里需要再练练？</div>
            <div class="marks">
                <button v-for="(m, k) in WORD_MARKS" :key="k" type="button" class="mark" :class="[k, { on: mark === k }]" :disabled="saving" @click="emit('mark', k)">
                    <span class="mark-emoji">{{ m.emoji }}</span>
                    <span>{{ m.label }}</span>
                    <i v-if="mark === k" class="tick">✓</i>
                </button>
            </div>
            <div class="muted tip">↻ 标记后自动进入复习计划，再点一次可以取消</div>

            <template v-if="item">
                <div class="ask">✏️ 给自己留个小提示</div>
                <n-input v-model:value="note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :maxlength="100" placeholder="比如：和 she 一样读“嘘”开头，最后的 b 不发音……" @blur="saveNote" />
            </template>
        </template>
        <div v-else class="empty">
            <span class="empty-emoji">👆</span>
            <b>点一点课文里的单词</b>
            <span class="muted">这里会出现它的读音和意思；不会的词标记一下，系统会按时提醒你复习</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { saveWordNote, type DictEntry, type EnSentence, type WordItem, type WordMark } from '@/api/english';
import { WORD_MARKS } from '@/utils/english';
import { speak } from '@/utils/speech';

const props = defineProps<{
    word: string;
    entry: DictEntry | null;
    sentence: EnSentence | null;
    mark: WordMark | null;
    /** 生词本里的这一条（标记后才有，用来写小提示） */
    item: WordItem | null;
    isKey: boolean;
    saving?: boolean;
}>();
const emit = defineEmits<{ mark: [mark: WordMark] }>();

const say = (text: string) => speak(text, { lang: 'en-US', rate: 0.85 });
const note = ref(props.item?.note ?? '');
watch(
    () => props.item,
    (it) => (note.value = it?.note ?? ''),
);
const saveNote = async () => {
    if (!props.item || note.value === props.item.note) return;
    await saveWordNote(props.item.id, note.value.trim());
    props.item.note = note.value.trim();
};
</script>

<style scoped>
.panel {
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: var(--sb-radius-lg);
    padding: 18px;
    display: grid;
    gap: 12px;
}
.panel-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.label {
    font-size: 12px;
    color: var(--sb-text-3);
}
.key-tag {
    font-size: 12px;
    color: var(--sb-highlight-strong);
    background: var(--sb-highlight);
    border-radius: 8px;
    padding: 1px 8px;
}
.word-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
}
.en {
    font-family: var(--sb-font-en);
}
.word {
    font-size: 34px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--sb-text);
    word-break: break-word;
}
.phonetic {
    color: var(--sb-text-3);
    margin-top: 2px;
}
.round {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: none;
    background: var(--sb-accent-soft);
    cursor: pointer;
    font-size: 18px;
    flex-shrink: 0;
}
.zh {
    font-size: 15px;
}
.in-text {
    position: relative;
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 10px 36px 10px 26px;
    line-height: 1.6;
}
.quote {
    position: absolute;
    left: 10px;
    top: 4px;
    font-size: 22px;
    color: var(--sb-text-4);
}
.play {
    position: absolute;
    right: 8px;
    top: 10px;
    border: none;
    background: none;
    cursor: pointer;
    color: var(--sb-text-3);
}
.in-zh {
    margin-top: 4px;
}
.ask {
    font-size: 13px;
    color: var(--sb-text-2);
}
.marks {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
}
.mark {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    border: 2px solid transparent;
    border-radius: 12px;
    padding: 10px 4px;
    cursor: pointer;
    font: inherit;
    font-size: 13px;
    color: var(--sb-text-2);
}
.mark.meaning {
    background: #fff9db;
}
.mark.sound {
    background: #e7f5ff;
}
.mark.both {
    background: #fff0f0;
}
.mark.on {
    border-color: var(--sb-primary);
    color: var(--sb-text);
}
.mark:focus-visible {
    outline: 3px solid var(--sb-primary-border);
}
.mark-emoji {
    font-size: 18px;
}
.tick {
    position: absolute;
    top: 4px;
    right: 6px;
    font-style: normal;
    color: var(--sb-primary);
    font-weight: 700;
}
.tip {
    margin-top: -4px;
}
.empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
    padding: 24px 8px;
}
.empty-emoji {
    font-size: 36px;
}
</style>
