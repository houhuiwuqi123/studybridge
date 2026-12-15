import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { useMessage } from 'naive-ui';
import { exportStories, importStories, makeStory, saveStory, saveStoryOutline, storyBatch, storyBatchStop, storyGet, storyList, storyOutline, storyPreview, storyVoice, type CourseBookDetail, type CourseStory, type StoryBatch, type StoryFile, type StoryNote, type StoryOutline } from '@/api/course';
import { downloadText } from '@/utils/courseImport';

/**
 * 课程库里的图画书故事课（2026-12-07）：每一课生成 / 预览 / 改脚本 / 上线、下线，整本导出、导入。
 *   本地：导入教材表格 → 一课一课生成（写好直接上线，2026-12-15 起不用确认）→ 合成声音 → 导出文件
 *   生产：选同一本教材 → 导入文件（直接上线，孩子的课本里就能翻开）
 * 两边按 教材（版本|学科|年级|学期）+ 单元名 + 课名 对上同一课，所以单元名、课名两边要一样。
 */

/**
 * 孩子端的地址：生产是后台地址下的 kid/；本地开发孩子端是另一个 Vite（./local.sh 起在 5190），
 * 用同一个主机名（localhost、局域网 IP 都行，iPad 上也能打开）；端口不一样时用 VITE_KID_URL 指过去（如 http://192.168.1.5:5191/）
 */
export function kidUrl(hash: string) {
    const dev = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:5190/` : '';
    const base = (import.meta.env.VITE_KID_URL as string | undefined) || dev || new URL('kid/', location.href.split('#')[0]).href;
    return base.replace(/#.*$/, '').replace(/\/?$/, '/') + hash;
}

export const STORY_STATE: Record<string, { label: string; type: 'default' | 'info' | 'success' | 'warning' | 'error' }> = {
    none: { label: '还没有故事', type: 'default' },
    working: { label: '正在写故事…', type: 'info' },
    failed: { label: '没写成', type: 'error' },
    board: { label: '建议用白板课', type: 'default' },
    // 写好默认就上线（2026-12-15：故事都是 AI 写的，不用一课课确认）；下线的孩子看不到
    draft: { label: '已下线', type: 'warning' },
    confirmed: { label: '已上线', type: 'success' },
};
/** 程序核对数学的结果 */
export function storyNotes(row: CourseStory | null): StoryNote[] {
    try {
        const v = JSON.parse(row?.notes || '[]');
        return Array.isArray(v) ? v.filter((n) => n && typeof n.text === 'string') : [];
    } catch {
        return [];
    }
}
export const storyState = (row: CourseStory | null) => (!row ? 'none' : row.status === 'done' ? (row.confirmed ? 'confirmed' : 'draft') : row.status);

export function useCourseStory(book: Ref<CourseBookDetail | null>, enabled: Ref<boolean>) {
    const message = useMessage();
    const list = ref<CourseStory[]>([]);
    const modelReady = ref(false);
    /** 这台电脑能提前合成故事课的声音（本地语音服务装了 CosyVoice） */
    const cosyReady = ref(false);
    const editable = ref(false);
    /** 一键任务的进度（没做过是 null） */
    const batch = ref<{ story: StoryBatch | null; voice: StoryBatch | null }>({ story: null, voice: null });
    const busy = ref<Record<string, boolean>>({});
    const keyOf = (unitTitle: string, lessonTitle: string) => `${unitTitle}\u0000${lessonTitle}`;
    const rows = computed(() => new Map(list.value.map((r) => [keyOf(r.unit_title, r.lesson_title), r])));
    const rowOf = (unitTitle: string, lessonTitle = '') => rows.value.get(keyOf(unitTitle, lessonTitle)) ?? null;
    const confirmedCount = computed(() => list.value.filter((r) => r.status === 'done' && r.confirmed).length);

    let timer = 0;
    let alive = true;
    async function load() {
        clearTimeout(timer);
        const b = book.value;
        if (!b || !enabled.value) {
            list.value = [];
            return;
        }
        const res = await storyList(b.id).catch(() => null);
        if (!alive || book.value?.id !== b.id || !enabled.value) return;
        if (res) {
            list.value = res.list;
            modelReady.value = res.model_ready;
            cosyReady.value = res.cosy_ready;
            editable.value = res.editable;
            batch.value = { story: res.batch?.story ?? null, voice: res.batch?.voice ?? null };
        }
        // 有正在写的：过一会儿再看（写一课要一两分钟）；这次没取到也再试，不然一直显示“正在写”。在合成声音的：一句几十秒，慢一点看
        clearTimeout(timer);
        if (list.value.some((r) => r.status === 'working') || batch.value.story?.running) timer = window.setTimeout(load, 6000);
        else if (list.value.some((r) => r.voice_stat?.working || r.voice_stat?.queued) || batch.value.voice?.running) timer = window.setTimeout(load, 15000);
    }
    watch([() => book.value?.id, enabled], load, { immediate: true });
    onBeforeUnmount(() => {
        alive = false;
        clearTimeout(timer);
    });

    /** 生成 / 重新生成：先拆课本再写故事；redo 重新拆课本（默认沿用已有的拆解单） */
    async function make(unitId: number, lessonId: number, unitTitle: string, lessonTitle: string, redo = false, force = false) {
        const b = book.value;
        if (!b) return;
        const k = keyOf(unitTitle, lessonTitle);
        busy.value = { ...busy.value, [k]: true };
        try {
            const reuse = !redo && !!rowOf(unitTitle, lessonTitle)?.has_outline;
            await makeStory({ book_id: b.id, unit_id: unitId, lesson_id: lessonId, redo_outline: redo || undefined, force: force || undefined });
            message.info(reuse ? '照拆解单写故事了，一两分钟后好' : '先拆课本、再写故事，两三分钟后好');
            await load();
        } finally {
            busy.value = { ...busy.value, [k]: false };
        }
    }
    async function confirm(row: CourseStory, on: boolean) {
        await saveStory({ id: row.id, confirmed: on });
        message.success(on ? `已上线：孩子的课本里能翻开了${cosyReady.value ? '；声音在后台合成（一句几十秒，可以先做别的）' : ''}` : '已下线：孩子的课本里看不到这一课了');
        await load();
    }
    /** 合成声音（CosyVoice 3）：开始合成这本书上线的课（后端另起进程，一句一句合成） */
    async function voice(row: CourseStory) {
        await storyVoice(row.id);
        message.info('排上队了：声音在后台一句一句合成（一句几十秒）');
        await load();
    }
    /** 一键生成故事 / 一键合成声音：后端另起命令行进程整本书做，网页照常用；做过的跳过，停了再点接着做 */
    async function startBatch(what: 'story' | 'voice') {
        const b = book.value;
        if (!b) return;
        await storyBatch(b.id, what);
        message.info(what === 'story' ? '开始一键生成：一课一课写（一课两三分钟），写好直接上线，可以去合成声音' : '开始一键合成：上线的课一句一句合成（一句几十秒，一课半小时到一个半小时）');
        await load();
    }
    async function stopBatch(what: 'story' | 'voice') {
        const b = book.value;
        if (!b) return;
        await storyBatchStop(b.id, what);
        message.info(what === 'story' ? '写完手上这一课就停' : '合成完手上这一句就停');
        await load();
    }
    /** 预览：后台签一个限时令牌（孩子端登录的是孩子 / 体验账号，下线的稿子要令牌才给看）。先开窗口再填地址，免得被拦截弹窗 */
    async function preview(row: CourseStory) {
        const w = window.open('', '_blank');
        try {
            const { token } = await storyPreview(row.id);
            const url = kidUrl(`#/sample?story=${row.id}&t=${encodeURIComponent(token)}`);
            if (w) w.location.href = url;
            else window.open(url, '_blank');
        } catch {
            w?.close();
        }
    }
    /** 改脚本：取完整脚本（列表里不带） */
    async function script(row: CourseStory) {
        const r = await storyGet(row.id);
        try {
            return JSON.stringify(JSON.parse(r.script || '{}'), null, 2);
        } catch {
            return r.script || '';
        }
    }
    async function saveScript(row: CourseStory, text: string) {
        try {
            JSON.parse(text);
        } catch (e) {
            message.error('不是正确的 JSON：' + (e as Error).message);
            return false;
        }
        await saveStory({ id: row.id, script: text });
        message.success('已保存');
        await load();
        return true;
    }
    /** 拆解单（JSON 坏了返回 null） */
    async function outline(row: CourseStory): Promise<StoryOutline | null> {
        const r = await storyOutline(row.id);
        try {
            return JSON.parse(r.outline) as StoryOutline;
        } catch {
            return null;
        }
    }
    async function saveOutline(row: CourseStory, o: StoryOutline) {
        await saveStoryOutline(row.id, o);
        message.success('拆解单已保存');
    }
    async function exportFile() {
        const b = book.value;
        if (!b) return;
        const f = await exportStories(b.id);
        if (!f.stories.length) {
            message.warning('这本教材还没有上线的故事课');
            return;
        }
        downloadText(`故事课-${b.title}（${b.edition}）.json`, JSON.stringify(f, null, 1), 'application/json;charset=utf-8');
        // 声音没合成完的课导出去，孩子端没合成的句子不出声
        const short = list.value.filter((r) => r.status === 'done' && r.confirmed && r.voice_stat && r.voice_stat.ready < r.voice_stat.total);
        const voices = Object.keys(f.voice ?? {}).length;
        if (short.length) message.warning(`导出了 ${f.stories.length} 课（带 ${voices} 句声音）；有 ${short.length} 课的声音还没合成完，没合成的句子孩子端不出声`, { duration: 10000 });
        else message.success(`导出了 ${f.stories.length} 课${voices ? `，带 ${voices} 句声音` : ''}`);
    }
    async function importFile(file: File) {
        const b = book.value;
        if (!b) return;
        let data: StoryFile;
        try {
            data = JSON.parse(await file.text());
        } catch {
            message.error('这个文件打不开（不是导出的故事课文件）');
            return;
        }
        const res = await importStories(b.id, data);
        if (res.renamed?.length) message.info(`按文件改了课名：${res.renamed.join('、')}`, { duration: 10000 });
        if (res.busy?.length) message.warning(`这些课正在生成，没有导入（写完再导一次）：${res.busy.join('、')}`, { duration: 10000 });
        if (res.unmatched.length) message.warning(`导入了 ${res.saved} 课；这些课在这本教材里没找到（单元名、课名对不上，改成一样就能用）：${res.unmatched.join('、')}`, { duration: 10000 });
        else message.success(`导入了 ${res.saved} 课${res.arts ? `、${res.arts} 张素材图` : ''}${res.voices ? `、${res.voices} 句声音` : ''}${res.skipped ? `，${res.skipped} 课脚本有问题跳过了` : ''}`);
        await load();
    }
    return { list, modelReady, cosyReady, editable, batch, startBatch, stopBatch, busy, keyOf, rowOf, confirmedCount, load, make, confirm, voice, preview, script, saveScript, outline, saveOutline, exportFile, importFile };
}

export type CourseStoryApi = ReturnType<typeof useCourseStory>;
