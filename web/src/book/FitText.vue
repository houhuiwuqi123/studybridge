<template>
    <span ref="el" class="fit"><template v-for="(l, i) in lines" :key="i"><br v-if="i" />{{ l }}</template></span>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { breakText } from '@/utils/linebreak';

/**
 * 字幕里的一句话，按 STYLE 13.8 断行（设计总监 数一数第 1 轮：书页字幕卡、底部字幕、图画书浮条都用）：
 * 先断在标点后，再按词断，每行 ≥ 4 字，数字和量词不拆开；断不出来交给浏览器（keep-all 不在字中间断）。
 * 可用宽 = 外面那个块的内容宽（外框变宽变窄时重算）
 */
/** max：外框是按内容定宽的（图画书浮条），直接给能用的宽 */
const props = defineProps<{ text: string; max?: number }>();
const el = ref<HTMLElement | null>(null);
const lines = ref<string[]>([props.text]);
const ctx = document.createElement('canvas').getContext('2d');
let ro: ResizeObserver | null = null;

function fit() {
    const e = el.value;
    const box = e?.parentElement;
    if (!e || !box || !ctx) return (lines.value = [props.text]);
    const cs = getComputedStyle(e);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    let avail = props.max ?? 0;
    if (!props.max) {
        const bs = getComputedStyle(box);
        // 父块里除了这句还有别的（小手）：只算这句自己能用的宽
        avail = box.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight);
        for (const c of box.children) if (c !== e && getComputedStyle(c).display.startsWith('inline')) avail -= (c as HTMLElement).offsetWidth + 8;
    }
    if (avail < 40) return (lines.value = [props.text]);
    lines.value = breakText(props.text, avail - 2, 0, (s) => ctx.measureText(s).width) ?? [props.text];
}
watch(() => [props.text, props.max], fit, { flush: 'post' });
onMounted(() => {
    fit();
    if (el.value?.parentElement) {
        ro = new ResizeObserver(() => fit());
        ro.observe(el.value.parentElement);
    }
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<style scoped>
.fit {
    word-break: keep-all;
    overflow-wrap: anywhere;
}
</style>
