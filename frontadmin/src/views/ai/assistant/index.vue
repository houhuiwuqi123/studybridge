<template>
    <div class="assistant">
        <!-- 会话列表 -->
        <aside v-if="!narrow" class="chats">
            <n-button type="primary" block @click="newChat">新对话</n-button>
            <div class="chat-list">
                <div v-for="c in chats" :key="c.id" class="chat-item" :class="{ active: c.id === current?.id }" @click="openChat(c.id)">
                    <div class="chat-title">{{ c.title }}</div>
                    <div class="chat-meta">
                        <span>{{ formatTime(c.modified_on) }}</span>
                        <n-button size="tiny" text class="chat-remove" @click.stop="remove(c)">删除</n-button>
                    </div>
                </div>
                <div v-if="!chats.length" class="muted empty-list">还没有对话</div>
            </div>
        </aside>

        <section class="main">
            <header class="bar">
                <n-space align="center" :size="8" :wrap="false" class="bar-left">
                    <n-button v-if="narrow" size="small" @click="drawer = true">会话</n-button>
                    <b class="bar-title">{{ current?.title || 'AI 全能助手' }}</b>
                </n-space>
                <n-space align="center" :size="12">
                    <n-select v-model:value="modelId" :options="modelOptions" size="small" style="width: 210px" :disabled="running" @update:value="onModel" />
                    <n-tooltip>
                        <template #trigger>
                            <span class="write-switch">
                                <n-switch v-model:value="allowWrite" size="small" :disabled="running" @update:value="onWrite" />
                                <span :class="{ danger: allowWrite }">允许写操作</span>
                            </span>
                        </template>
                        开启后助手可以新增任务、发放勋章、填写周报等，操作会真实生效；只能执行你有权限的接口
                    </n-tooltip>
                    <n-popover trigger="click" placement="bottom-end" style="max-width: 420px">
                        <template #trigger>
                            <n-button size="small">工具 {{ tools.length }}</n-button>
                        </template>
                        <div class="muted" style="margin-bottom: 6px">按你的角色权限可用的工具（对应后台接口）</div>
                        <div class="tool-list">
                            <div v-for="t in tools" :key="t.name" class="tool-row">
                                <code>{{ t.name }}</code>
                                <n-tag v-if="t.write" size="tiny" type="warning" :bordered="false">写</n-tag>
                                <span>{{ t.description }}</span>
                            </div>
                        </div>
                    </n-popover>
                </n-space>
            </header>

            <div ref="scrollRef" class="messages">
                <n-alert v-if="!models.length" type="warning" :show-icon="false" style="margin-bottom: 16px">
                    还没有可用的模型，请先到「AI 中心 → 模型管理」添加 Claude / OpenAI / DeepSeek 等模型。
                </n-alert>

                <div v-if="!display.length" class="welcome">
                    <h3>有什么可以帮你？</h3>
                    <p class="muted">我会先思考，再调用后台接口查询或操作（权限与你的账号一致），也可以调用其他模型。</p>
                    <div class="prompts">
                        <n-button v-for="p in PROMPTS" :key="p" size="small" round secondary :disabled="!models.length" @click="send(p)">{{ p }}</n-button>
                    </div>
                </div>

                <template v-for="m in display" :key="m.id">
                    <div v-if="m.role === 'user'" class="row user">
                        <div class="bubble">{{ m.text }}</div>
                    </div>
                    <div v-else-if="m.role === 'notice'" class="notice">{{ m.text }}</div>
                    <div v-else class="row bot">
                        <div class="bot-body">
                            <n-collapse v-if="m.thinking" class="thinking">
                                <n-collapse-item title="思考过程" :name="m.id">
                                    <div class="thinking-text">{{ m.thinking }}</div>
                                </n-collapse-item>
                            </n-collapse>
                            <div v-if="m.text" class="md" v-html="renderMarkdown(m.text)" />
                            <div v-for="c in m.calls" :key="c.id" class="call" :class="{ fail: c.result && !c.result.ok }">
                                <div class="call-head" @click="toggle(c.id)">
                                    <n-tag size="small" :type="!c.result ? 'info' : c.result.ok ? 'success' : 'error'" :bordered="false">
                                        {{ !c.result ? '执行中' : c.result.ok ? '成功' : '失败' }}
                                    </n-tag>
                                    <code>{{ c.name }}</code>
                                    <span class="muted call-args">{{ brief(c.input) }}</span>
                                    <span class="muted">{{ opened.has(c.id) ? '收起' : '详情' }}</span>
                                </div>
                                <div v-if="opened.has(c.id)" class="call-detail">
                                    <div class="muted">参数</div>
                                    <pre>{{ pretty(c.input) }}</pre>
                                    <template v-if="c.result">
                                        <div class="muted">结果</div>
                                        <pre>{{ pretty(c.result.output) }}</pre>
                                    </template>
                                </div>
                            </div>
                            <div v-if="m.model" class="usage muted">{{ m.model }} · 输入 {{ m.usage[0] }} / 输出 {{ m.usage[1] }} tokens</div>
                        </div>
                    </div>
                </template>

                <div v-if="running" class="running">
                    <n-spin size="small" />
                    <span>{{ steps === 0 ? '思考中…' : `执行中…第 ${steps + 1} 步` }}</span>
                    <n-button size="tiny" @click="stopping = true">{{ stopping ? '将在本步结束后停止' : '停止' }}</n-button>
                </div>
            </div>

            <footer class="composer">
                <n-input
                    v-model:value="input"
                    type="textarea"
                    :autosize="{ minRows: 2, maxRows: 8 }"
                    :maxlength="8000"
                    placeholder="输入问题，Enter 发送，Shift + Enter 换行"
                    :disabled="running || !models.length"
                    @keydown="onKey"
                />
                <n-button type="primary" :disabled="running || !input.trim() || !models.length" @click="send()">发送</n-button>
            </footer>
        </section>

        <n-drawer v-model:show="drawer" placement="left" :width="260">
            <n-drawer-content title="会话">
                <n-button type="primary" block @click="newChat(), (drawer = false)">新对话</n-button>
                <div class="chat-list">
                    <div v-for="c in chats" :key="c.id" class="chat-item" :class="{ active: c.id === current?.id }" @click="openChat(c.id), (drawer = false)">
                        <div class="chat-title">{{ c.title }}</div>
                        <div class="chat-meta"><span>{{ formatTime(c.modified_on) }}</span></div>
                    </div>
                </div>
            </n-drawer-content>
        </n-drawer>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import {
    chatMessages,
    createChat,
    listChats,
    listTools,
    removeChat,
    sendMessage,
    stepChat,
    updateChat,
    type AssistantChat,
    type AssistantMessage,
    type AssistantModel,
    type AssistantTool,
} from '@/api/assistant';
import { formatTime } from '@/utils/format';
import { renderMarkdown } from '@/utils/markdown';

const message = useMessage();
const dialog = useDialog();

const PROMPTS = [
    '汇总一下本周各个孩子的任务完成情况',
    '把四年级数学下周的大纲拆成 10~15 分钟的微知识点',
    '为喜欢恐龙的孩子推荐 5 个历史 / 科学类兴趣盲盒任务',
    '看看哪个孩子连续打卡快断了，给家长写一条提醒',
    '根据最近的打卡记录，给家长写一段本周学习建议',
];

const chats = ref<AssistantChat[]>([]);
const models = ref<AssistantModel[]>([]);
const tools = ref<AssistantTool[]>([]);
const current = ref<AssistantChat | null>(null);
const messages = ref<AssistantMessage[]>([]);
const input = ref('');
const running = ref(false);
const stopping = ref(false);
const steps = ref(0);
const modelId = ref(0);
const allowWrite = ref(false);
const opened = reactive(new Set<string>());
const scrollRef = ref<HTMLElement | null>(null);
const drawer = ref(false);
const width = ref(window.innerWidth);
const narrow = computed(() => width.value < 900);
const onResize = () => (width.value = window.innerWidth);

const modelOptions = computed(() => [
    { label: '跟随默认模型', value: 0 },
    ...models.value.map((m) => ({ label: `${m.name}${m.is_default ? '（默认）' : ''}`, value: m.id })),
]);

/** 页面展示：工具结果并入发起调用的那条回复，不单独显示 */
const display = computed(() => {
    const results = new Map<string, AssistantMessage['results'][number]>();
    messages.value.filter((m) => m.role === 'tool').forEach((m) => m.results.forEach((r) => results.set(r.id, r)));
    return messages.value
        .filter((m) => m.role !== 'tool')
        .map((m) => ({ ...m, calls: m.tool_calls.map((c) => ({ ...c, result: results.get(c.id) })) }));
});

const loadChats = async () => {
    const res = await listChats();
    chats.value = res.list;
    models.value = res.models;
};

const scrollDown = () =>
    nextTick(() => {
        if (scrollRef.value) scrollRef.value.scrollTop = scrollRef.value.scrollHeight;
    });

const openChat = async (id: number) => {
    if (running.value) return;
    const res = await chatMessages(id);
    current.value = res.chat;
    messages.value = res.list;
    modelId.value = res.chat.provider_id;
    allowWrite.value = !!res.chat.allow_write;
    opened.clear();
    scrollDown();
};

const newChat = () => {
    if (running.value) return;
    current.value = null;
    messages.value = [];
    allowWrite.value = false;
};

const ensureChat = async (): Promise<AssistantChat> => {
    if (current.value) return current.value;
    const chat = await createChat(modelId.value);
    if (allowWrite.value) {
        await updateChat(chat.id, { allow_write: 1 });
        chat.allow_write = 1;
    }
    current.value = chat;
    return chat;
};

const send = async (text?: string) => {
    const content = (text ?? input.value).trim();
    if (!content || running.value) return;
    const chat = await ensureChat();
    const msg = await sendMessage(chat.id, content);
    input.value = '';
    messages.value.push(msg);
    scrollDown();
    await run(chat.id);
};

/** 循环步进，直到模型给出最终回答或手动停止 */
const run = async (id: number) => {
    running.value = true;
    stopping.value = false;
    steps.value = 0;
    try {
        while (current.value?.id === id) {
            const r = await stepChat(id);
            messages.value.push(...r.messages);
            steps.value++;
            scrollDown();
            if (r.done || stopping.value) break;
        }
    } finally {
        running.value = false;
        stopping.value = false;
        loadChats();
    }
};

const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
    }
};

const onModel = async (value: number) => {
    if (current.value) {
        await updateChat(current.value.id, { provider_id: value });
        current.value.provider_id = value;
    }
};

const onWrite = async (value: boolean) => {
    if (current.value) {
        await updateChat(current.value.id, { allow_write: value ? 1 : 0 });
        current.value.allow_write = value ? 1 : 0;
    }
    if (value) message.warning('已允许写操作：助手执行的新增任务、发放勋章等会真实生效');
};

const remove = (c: AssistantChat) =>
    dialog.warning({
        title: '删除对话',
        content: `确定删除「${c.title}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeChat(c.id);
            if (current.value?.id === c.id) newChat();
            loadChats();
        },
    });

const toggle = (id: string) => (opened.has(id) ? opened.delete(id) : opened.add(id));
const brief = (input: Record<string, any> | null) => {
    const s = input ? JSON.stringify(input) : '';
    return s === '{}' || s === '[]' ? '' : s.length > 80 ? s.slice(0, 80) + '…' : s;
};
const pretty = (v: unknown) => {
    if (typeof v === 'string') {
        try {
            return JSON.stringify(JSON.parse(v), null, 2);
        } catch {
            return v;
        }
    }
    return JSON.stringify(v, null, 2);
};

onMounted(async () => {
    window.addEventListener('resize', onResize);
    await loadChats();
    tools.value = await listTools();
    if (chats.value.length) openChat(chats.value[0].id);
});
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
</script>

<style scoped>
.assistant {
    display: flex;
    gap: 16px;
    height: calc(100vh - 56px - 32px);
    min-height: 480px;
}
.chats {
    width: 240px;
    flex-shrink: 0;
    background: var(--sb-surface);
    border-radius: 3px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.chat-list {
    overflow-y: auto;
    flex: 1;
    margin-top: 10px;
}
.chat-item {
    padding: 8px 10px;
    border-radius: 6px;
    cursor: pointer;
}
.chat-item:hover {
    background: var(--sb-fill-2);
}
.chat-item.active {
    background: #e8f5ee;
}
.chat-title {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.chat-meta {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--sb-text-3);
    margin-top: 2px;
}
.chat-remove {
    visibility: hidden;
}
.chat-item:hover .chat-remove {
    visibility: visible;
}
.empty-list {
    text-align: center;
    margin-top: 24px;
}
.main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--sb-surface);
    border-radius: 3px;
}
.bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--sb-border);
}
.bar-left {
    min-width: 0;
}
.bar-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 320px;
}
.write-switch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
}
.write-switch .danger {
    color: #d03b3b;
}
.tool-list {
    max-height: 360px;
    overflow-y: auto;
}
.tool-row {
    display: flex;
    gap: 6px;
    align-items: baseline;
    font-size: 12px;
    padding: 4px 0;
    border-bottom: 1px dashed var(--sb-border);
}
.tool-row code {
    flex-shrink: 0;
}
.messages {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px;
}
.welcome {
    text-align: center;
    margin: 8vh auto 0;
    max-width: 640px;
}
.prompts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: center;
    margin-top: 16px;
}
.row {
    display: flex;
    margin-bottom: 16px;
}
.row.user {
    justify-content: flex-end;
}
.bubble {
    max-width: 75%;
    background: #18a058;
    color: #fff;
    padding: 8px 12px;
    border-radius: 12px 12px 2px 12px;
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.6;
}
.bot-body {
    max-width: 88%;
    min-width: 0;
}
.thinking {
    margin-bottom: 6px;
}
.thinking-text {
    white-space: pre-wrap;
    color: var(--sb-text-3);
    font-size: 13px;
    line-height: 1.7;
    border-left: 3px solid var(--sb-border);
    padding-left: 10px;
}
.md {
    line-height: 1.75;
    word-break: break-word;
}
.md :deep(p) {
    margin: 0 0 8px;
}
.md :deep(h3),
.md :deep(h4),
.md :deep(h5),
.md :deep(h6) {
    margin: 12px 0 6px;
}
.md :deep(ul),
.md :deep(ol) {
    margin: 0 0 8px;
    padding-left: 22px;
}
.md :deep(code) {
    background: var(--sb-fill-2);
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 12.5px;
}
.md :deep(pre) {
    background: var(--sb-fill-2);
    padding: 10px 12px;
    border-radius: 6px;
    overflow-x: auto;
}
.md :deep(pre code) {
    background: none;
    padding: 0;
}
.md :deep(table) {
    border-collapse: collapse;
    margin: 6px 0 10px;
    display: block;
    overflow-x: auto;
}
.md :deep(th),
.md :deep(td) {
    border: 1px solid var(--sb-border);
    padding: 5px 10px;
    text-align: left;
    font-size: 13px;
}
.md :deep(th) {
    background: #f7f8fa;
}
.md :deep(blockquote) {
    margin: 0 0 8px;
    padding-left: 10px;
    border-left: 3px solid var(--sb-border);
    color: var(--sb-text-3);
}
.call {
    border: 1px solid var(--sb-border);
    border-radius: 6px;
    margin: 6px 0;
    font-size: 13px;
}
.call.fail {
    border-color: #f3c7c7;
}
.call-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    cursor: pointer;
}
.call-args {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.call-detail {
    padding: 0 10px 8px;
}
.call-detail pre {
    margin: 4px 0 8px;
    background: var(--sb-fill-2);
    padding: 8px 10px;
    border-radius: 4px;
    max-height: 280px;
    overflow: auto;
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-all;
}
.usage {
    margin-top: 4px;
}
.notice {
    text-align: center;
    color: var(--sb-text-3);
    font-size: 12px;
    margin: 8px 0 16px;
}
.running {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--sb-text-3);
    font-size: 13px;
}
.composer {
    display: flex;
    gap: 10px;
    align-items: flex-end;
    padding: 12px 16px;
    border-top: 1px solid var(--sb-border);
}
@media (max-width: 900px) {
    .assistant {
        height: calc(100vh - 56px - 32px);
    }
    .bar-title {
        max-width: 160px;
    }
    .bubble,
    .bot-body {
        max-width: 100%;
    }
}
</style>
