<template>
    <div ref="boxRef" class="pdf-book">
        <div class="bar">
            <button type="button" class="nav" :disabled="page <= 1" aria-label="上一页" @click="turn(-1)">‹</button>
            <span class="where">
                第
                <input class="page-input" type="number" :value="page" min="1" :max="pageCount" aria-label="页码" @change="onInput" />
                / {{ pageCount || '…' }} 页
            </span>
            <button type="button" class="nav" :disabled="page >= pageCount" aria-label="下一页" @click="turn(1)">›</button>
            <span class="spacer" />
            <button type="button" class="tool" aria-label="缩小" :disabled="zoom <= 1" @click="zoom = Math.max(1, zoom - 0.25)">－</button>
            <button type="button" class="tool" aria-label="放大" :disabled="zoom >= 2.5" @click="zoom = Math.min(2.5, zoom + 0.25)">＋</button>
            <slot name="tools" />
        </div>
        <div class="stage" :class="{ zoomed: zoom > 1 }">
            <canvas ref="canvasRef" :aria-label="`课本第 ${page} 页`" />
            <div v-if="loading" class="state">正在打开课本…</div>
            <div v-else-if="error" class="state error">{{ error }}</div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { fetchFile } from '@/utils/filestore';
import { loadPdfLib, pdfOptions } from '@/utils/pdf';

/**
 * 电子课本阅读器：用 pdf.js 把 PDF 的一页画到 canvas 上（按容器宽度自适应，可放大）
 *   v-model:page 当前页（从 1 开始）
 */
const props = defineProps<{ url: string; page: number }>();
const emit = defineEmits<{ 'update:page': [n: number]; loaded: [pages: number] }>();

const boxRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const doc = shallowRef<any>(null);
const pageCount = ref(0);
const loading = ref(false);
const error = ref('');
const zoom = ref(1);

const open = async () => {
    doc.value?.destroy?.();
    doc.value = null;
    pageCount.value = 0;
    error.value = '';
    if (!props.url) return;
    loading.value = true;
    try {
        const [lib, data] = await Promise.all([loadPdfLib(), fetchFile(props.url)]);
        const d = await lib.getDocument({ data, ...pdfOptions() }).promise;
        doc.value = d;
        pageCount.value = d.numPages;
        emit('loaded', d.numPages);
        await render();
    } catch (e: any) {
        error.value = e?.message || '课本打不开，请重新上传';
    } finally {
        loading.value = false;
    }
};

let task: any = null;
let seq = 0;
const render = async () => {
    const d = doc.value;
    const canvas = canvasRef.value;
    const box = boxRef.value;
    if (!d || !canvas || !box) return;
    const n = Math.min(Math.max(1, props.page), d.numPages);
    const my = ++seq;
    task?.cancel?.();
    const pg = await d.getPage(n);
    if (my !== seq) return;
    const width = Math.max(240, box.clientWidth) * zoom.value;
    const base = pg.getViewport({ scale: 1 });
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = pg.getViewport({ scale: (width / base.width) * ratio });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    canvas.style.width = `${Math.round(viewport.width / ratio)}px`;
    task = pg.render({ canvasContext: canvas.getContext('2d')!, viewport });
    try {
        await task.promise;
    } catch {
        /* 翻页太快时上一页的绘制被取消 */
    }
};

const turn = (d: number) => emit('update:page', Math.min(Math.max(1, props.page + d), pageCount.value || 1));
const onInput = (e: Event) => {
    const n = Number((e.target as HTMLInputElement).value);
    if (n >= 1 && n <= pageCount.value) emit('update:page', Math.round(n));
    else (e.target as HTMLInputElement).value = String(props.page);
};

watch(() => props.url, open);
watch([() => props.page, zoom], render);
let observer: ResizeObserver | null = null;
let lastWidth = 0;
onMounted(() => {
    open();
    observer = new ResizeObserver(() => {
        const w = boxRef.value?.clientWidth ?? 0;
        if (Math.abs(w - lastWidth) < 8) return;
        lastWidth = w;
        render();
    });
    if (boxRef.value) observer.observe(boxRef.value);
});
onBeforeUnmount(() => {
    observer?.disconnect();
    task?.cancel?.();
    doc.value?.destroy?.();
});
</script>

<style scoped>
.pdf-book {
    display: grid;
    gap: 8px;
    min-width: 0;
}
.bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--sb-text-2);
}
.spacer {
    flex: 1;
}
.nav,
.tool {
    border: 1px solid var(--sb-border);
    background: var(--sb-surface);
    color: var(--sb-text);
    border-radius: 10px;
    min-width: 34px;
    height: 34px;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
}
.tool {
    font-size: 14px;
}
.nav:disabled,
.tool:disabled {
    opacity: 0.4;
    cursor: default;
}
.nav:focus-visible,
.tool:focus-visible,
.page-input:focus-visible {
    outline: 2px solid var(--sb-primary);
}
.page-input {
    width: 52px;
    height: 30px;
    text-align: center;
    border: 1px solid var(--sb-border);
    border-radius: 8px;
    background: var(--sb-surface);
    color: var(--sb-text);
    font: inherit;
}
.stage {
    position: relative;
    min-height: 240px;
    border: 1px solid var(--sb-border);
    border-radius: 10px;
    background: var(--sb-fill-2);
    overflow: hidden;
}
.stage.zoomed {
    overflow: auto;
    max-height: 80vh;
}
canvas {
    display: block;
    margin: 0 auto;
    background: #fff;
}
.state {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--sb-text-3);
    background: var(--sb-fill-2);
}
.state.error {
    color: #e03131;
}
</style>
