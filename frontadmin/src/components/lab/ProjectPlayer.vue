<template>
    <div class="layer" role="dialog" aria-modal="true" :aria-label="`${course.name}综合任务`" @click.self="emit('close')">
        <div class="box" :style="{ '--c': course.color }">
            <header>
                <div>
                    <small class="muted">{{ course.icon }} {{ course.name }}</small>
                    <b>🏗️ 综合工程任务</b>
                </div>
                <button type="button" class="x" aria-label="关闭" @click="emit('close')">✕</button>
            </header>

            <div v-if="loading" class="wait"><span class="spinner" aria-hidden="true" />{{ making ? '导师正在按你点亮的星设计任务…' : '加载中…' }}</div>

            <!-- 还没解锁 -->
            <div v-else-if="!state?.unlocked" class="intro">
                <p>综合任务要同时用上好几颗星的知识，做一个完整的小项目。</p>
                <p class="muted">再点亮 {{ (state?.need ?? 4) - (state?.lit ?? 0) }} 颗星就能解锁（现在 {{ state?.lit ?? 0 }} / {{ state?.need ?? 4 }}）。</p>
            </div>

            <!-- 解锁了，还没开始 -->
            <div v-else-if="!project" class="intro">
                <p>你已经点亮了 {{ state.lit }} 颗星！现在把它们用起来：导师会按你学过的知识，设计一个贴近生活的小项目，1~3 天在家就能完成。</p>
                <button type="button" class="go" @click="make(false)">开始设计我的任务 →</button>
            </div>

            <template v-else>
                <section class="brief">
                    <h2>{{ project.brief.title }}</h2>
                    <p class="scene">{{ project.brief.scene }}</p>
                    <p class="goal"><b>任务</b>{{ project.brief.goal }}</p>
                    <div v-if="project.brief.uses.length" class="uses">
                        <span class="lk">要用到</span>
                        <span v-for="id in project.brief.uses" :key="id" class="use">✦ {{ nodeName(id) }}</span>
                    </div>
                    <ol class="steps">
                        <li v-for="(s, i) in project.brief.steps" :key="i" :class="{ ok: ticked.includes(i) }">
                            <label><input type="checkbox" :checked="ticked.includes(i)" :disabled="project.status === 1" @change="tick(i)" /> {{ s }}</label>
                        </li>
                    </ol>
                    <p v-if="project.brief.deliver" class="goal"><b>最后交</b>{{ project.brief.deliver }}</p>
                </section>

                <!-- 做完了 -->
                <section v-if="project.status === 1" class="done">
                    <b>🎉 完成了！{{ project.done_on ? formatDay(project.done_on) : '' }}</b>
                    <img v-if="project.photo" :src="project.photo" alt="做出来的样子" class="photo" />
                    <p class="plan">{{ project.plan }}</p>
                    <button type="button" class="ghost" @click="make(true)">再来一个新任务</button>
                </section>

                <!-- 做方案 → 导师 → 完成 -->
                <MentorChat
                    v-else
                    :key="project.id"
                    :send="(b) => askProjectMentor({ child_id: childId, id: project!.id, ...b })"
                    :ethics="course.key === 'ethics'"
                    knowledge-label="用上了好几颗星的知识"
                    finish-label="完成综合任务 ✦"
                    :placeholder="course.key === 'ethics' ? '写下你的公约 / 主张，以及每条的理由…' : '按上面的步骤写下你的方案：每一步怎么做、用到了哪颗星的知识…'"
                    :rows="5"
                    :maxlength="1500"
                    :busy="finishing"
                    @finish="finish"
                >
                    <template #before-finish>
                        <div class="photo-row">
                            <label class="pick">
                                📷 {{ photo ? '换一张照片' : '拍张做出来的照片（可以不拍）' }}
                                <input type="file" accept="image/*" capture="environment" @change="onFile" />
                            </label>
                            <img v-if="photo" :src="photo" alt="预览" class="thumb" />
                            <span v-if="uploading" class="muted">正在上传…</span>
                        </div>
                    </template>
                </MentorChat>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useMessage } from 'naive-ui';
import MentorChat from './MentorChat.vue';
import { askProjectMentor, finishProject, labProject, makeProject, uploadLabPhoto, type Project } from '@/api/lab';
import { GRAPHS, type Course, type CourseKey } from '@/utils/academy';
import { celebrate } from '@/utils/celebrate';

/**
 * 综合工程任务：一门课点亮 4 颗星后解锁。导师按孩子点亮的星设计一个 1~3 天能完成的小项目（没配大模型用每门课的模板），
 * 孩子按步骤做、写方案 → 导师肯定一处、追问一句 → 回应 → 拍照（可选）→ 完成；做完可以再来一个新的。
 */
const props = defineProps<{ childId: number; course: Course }>();
const emit = defineEmits<{ close: []; done: [] }>();
const message = useMessage();

const loading = ref(true);
const making = ref(false);
const state = ref<{ lit: number; need: number; unlocked: boolean } | null>(null);
const project = ref<Project | null>(null);
const photo = ref('');
const uploading = ref(false);
const finishing = ref(false);
/** 孩子自己勾的“这一步做完了”（只存在这台设备上） */
const ticked = ref<number[]>([]);
const tickKey = () => `sb_project_${props.childId}_${project.value?.id}`;
const loadTicks = () => {
    try {
        ticked.value = JSON.parse(localStorage.getItem(tickKey()) ?? '[]');
    } catch {
        ticked.value = [];
    }
};
const tick = (i: number) => {
    ticked.value = ticked.value.includes(i) ? ticked.value.filter((x) => x !== i) : [...ticked.value, i];
    try {
        localStorage.setItem(tickKey(), JSON.stringify(ticked.value));
    } catch {
        /* 隐私模式 */
    }
};

const nodeName = (id: string) => GRAPHS[props.course.key as CourseKey]?.find((n) => n.id === id)?.name ?? id;
const formatDay = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

onMounted(async () => {
    try {
        const r = await labProject(props.childId, props.course.key);
        state.value = r;
        project.value = r?.project ?? null;
        loadTicks();
    } finally {
        loading.value = false;
    }
});

const make = async (again: boolean) => {
    loading.value = making.value = true;
    try {
        project.value = await makeProject({ child_id: props.childId, course: props.course.key, again });
        photo.value = '';
        loadTicks();
    } finally {
        loading.value = making.value = false;
    }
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

const finish = async (plan: string) => {
    if (!project.value) return;
    finishing.value = true;
    try {
        project.value = await finishProject({ child_id: props.childId, id: project.value.id, plan, photo: photo.value || undefined });
        celebrate();
        message.success('综合任务完成！你把好几颗星的知识用到了一起 🎉');
        emit('done');
    } finally {
        finishing.value = false;
    }
};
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
    width: min(760px, 100%);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    display: grid;
    gap: 16px;
    padding: 18px 24px 24px;
    border-radius: 20px;
    background: radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--c) 16%, transparent), transparent 60%), linear-gradient(160deg, #0b1036, #070b24);
    border: 1px solid color-mix(in srgb, var(--c) 35%, rgba(248, 250, 252, 0.08));
    color: #f8fafc;
}
header {
    display: flex;
    align-items: flex-start;
}
header div {
    display: grid;
    gap: 2px;
}
header b {
    font-size: 18px;
}
.x {
    margin-left: auto;
    border: none;
    background: transparent;
    color: #94a3b8;
    font-size: 18px;
    cursor: pointer;
}
.muted {
    color: #94a3b8;
}
.wait {
    display: flex;
    gap: 10px;
    align-items: center;
    color: #cbd5e1;
}
.spinner {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--c) 30%, transparent);
    border-top-color: var(--c);
    animation: spin 0.8s linear infinite;
}
.intro {
    display: grid;
    gap: 10px;
    line-height: 1.8;
}
.intro p {
    margin: 0;
}
.brief {
    display: grid;
    gap: 10px;
}
.brief h2 {
    margin: 0;
    font-size: 22px;
    color: var(--c);
}
.scene {
    margin: 0;
    font-size: 16px;
    line-height: 1.9;
}
.goal {
    margin: 0;
    display: grid;
    gap: 2px;
    font-size: 14px;
    line-height: 1.7;
    color: #cbd5e1;
}
.goal b,
.lk {
    font-size: 12px;
    color: var(--c);
}
.uses {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
}
.use {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 13px;
    background: color-mix(in srgb, var(--c) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
}
.steps {
    margin: 0;
    padding-left: 22px;
    display: grid;
    gap: 6px;
    line-height: 1.7;
}
.steps li.ok {
    color: #94a3b8;
    text-decoration: line-through;
}
.steps input {
    accent-color: var(--c);
}
.done {
    display: grid;
    gap: 10px;
    justify-items: start;
    color: #a7f3d0;
}
.plan {
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.7;
    color: #e2e8f0;
}
.photo {
    max-width: 260px;
    border-radius: 12px;
}
.photo-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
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
.ghost {
    justify-self: start;
    padding: 8px 18px;
    border-radius: 10px;
    font: inherit;
    cursor: pointer;
}
.go {
    border: none;
    background: var(--c);
    color: #0b1036;
    font-weight: 600;
}
.ghost {
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: transparent;
    color: #f8fafc;
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
</style>
