<template>
    <div class="monitor">
        <n-card :bordered="false" class="page-card head">
            <div class="head-row">
                <div>
                    <div class="overall" :class="overall.status">
                        <span class="dot" />
                        <b>{{ overall.text }}</b>
                    </div>
                    <div class="muted small">{{ snap ? `检查于 ${fmtTime(snap.checked_on)}` : '正在检查…' }}<template v-if="snap?.demo"> · 演示数据（没有连接后端）</template></div>
                </div>
                <n-space align="center">
                    <span class="muted small">自动刷新</span>
                    <n-switch v-model:value="auto" size="small" />
                    <n-button :loading="loading" @click="load">立即检查</n-button>
                </n-space>
            </div>
        </n-card>

        <template v-if="snap">
            <div class="gauges">
                <n-card v-for="g in gauges" :key="g.key" :bordered="false" class="gauge">
                    <n-progress type="dashboard" :percentage="g.percent ?? 0" :color="level(g.percent).color" :rail-color="'var(--sb-line, #eee)'" :stroke-width="9" gap-position="bottom">
                        <span class="gauge-num">{{ g.percent == null ? '—' : `${g.percent}%` }}</span>
                    </n-progress>
                    <div class="gauge-name">{{ g.name }}</div>
                    <div class="muted small">{{ g.sub }}</div>
                </n-card>
            </div>

            <n-card :bordered="false" title="服务" class="block">
                <div class="services">
                    <div v-for="s in snap.services" :key="s.key" class="svc" :class="s.status">
                        <div class="svc-head">
                            <span class="dot" />
                            <b>{{ s.name }}</b>
                            <n-tag size="small" round :bordered="false" :type="STATUS[s.status].tag">{{ STATUS[s.status].text }}</n-tag>
                            <span v-if="s.latency_ms" class="muted small latency">{{ s.latency_ms }} ms</span>
                        </div>
                        <div class="svc-detail">{{ s.detail }}</div>
                        <dl v-if="s.info.length" class="svc-info">
                            <template v-for="x in s.info" :key="x.label">
                                <dt>{{ x.label }}</dt>
                                <dd :title="x.value">{{ x.value }}</dd>
                            </template>
                        </dl>
                    </div>
                </div>
            </n-card>

            <n-card :bordered="false" title="服务器" class="block">
                <n-descriptions :column="descCols" label-placement="left" size="small" bordered>
                    <n-descriptions-item label="主机名">{{ snap.server.hostname || '—' }}</n-descriptions-item>
                    <n-descriptions-item label="系统">{{ snap.server.platform || snap.server.os || '—' }}（{{ snap.server.arch }}）</n-descriptions-item>
                    <n-descriptions-item label="CPU">{{ snap.server.cpu_model || '—' }} · {{ snap.server.cpus }} 核</n-descriptions-item>
                    <n-descriptions-item label="开机时长">{{ snap.server.uptime ? duration(snap.server.uptime) : '—' }}</n-descriptions-item>
                    <n-descriptions-item label="后端已运行">{{ duration(snap.server.app_uptime) }}（{{ fmtTime(snap.server.started_on) }} 启动）</n-descriptions-item>
                    <n-descriptions-item label="后端进程">PID {{ snap.server.pid }} · {{ snap.server.go_version }}</n-descriptions-item>
                    <n-descriptions-item label="进程内存">{{ snap.server.process?.rss ? bytes(snap.server.process.rss) : '—' }}</n-descriptions-item>
                    <n-descriptions-item label="协程">{{ snap.server.process?.goroutines ?? '—' }}</n-descriptions-item>
                    <n-descriptions-item label="进程 CPU">{{ snap.server.process?.cpu_percent != null ? `${snap.server.process.cpu_percent}%` : '—' }}</n-descriptions-item>
                </n-descriptions>
            </n-card>
        </template>
        <n-card v-else-if="error" :bordered="false"><n-result status="error" title="检查失败" :description="error" /></n-card>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { monitorServer, type MonitorSnapshot, type ServiceStatus } from '@/api/system';

const snap = ref<MonitorSnapshot | null>(null);
const loading = ref(false);
const error = ref('');
const auto = ref(true);

const STATUS: Record<ServiceStatus, { text: string; tag: 'success' | 'warning' | 'error' | 'default' }> = {
    ok: { text: '正常', tag: 'success' },
    warn: { text: '注意', tag: 'warning' },
    down: { text: '不可用', tag: 'error' },
    off: { text: '未启用', tag: 'default' },
};

const load = async () => {
    if (loading.value) return;
    loading.value = true;
    try {
        snap.value = await monitorServer();
        error.value = '';
    } catch (e) {
        error.value = (e as Error).message || '后端没有响应';
    } finally {
        loading.value = false;
    }
};

let timer: number | undefined;
const schedule = () => {
    window.clearInterval(timer);
    // 页面在后台时不刷新，省得白白占用服务器
    if (auto.value) timer = window.setInterval(() => document.visibilityState === 'visible' && load(), 10000);
};
watch(auto, schedule);
onMounted(() => {
    load();
    schedule();
});
onBeforeUnmount(() => window.clearInterval(timer));

/** 整体：有不可用的服务就是“有服务不可用”，有需要注意的就是“需要注意” */
const overall = computed(() => {
    const list = snap.value?.services ?? [];
    if (!snap.value) return { status: 'off', text: error.value ? '后端没有响应' : '检查中' };
    if (list.some((s) => s.status === 'down')) return { status: 'down', text: `${list.filter((s) => s.status === 'down').length} 项服务不可用` };
    if (list.some((s) => s.status === 'warn')) return { status: 'warn', text: '有服务需要注意' };
    return { status: 'ok', text: '所有服务运行正常' };
});

const bytes = (n: number) => {
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) (n /= 1024), i++;
    return `${n.toFixed(i >= 3 ? 1 : 0)} ${u[i]}`;
};
const duration = (sec: number) => {
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m} 分` : `${m} 分钟`;
};
const fmtTime = (t: number) => new Date(t * 1000).toLocaleString('zh-CN', { hour12: false });

const level = (p?: number) => (p == null ? { color: 'var(--sb-text-3, #999)' } : p >= 90 ? { color: '#d03050' } : p >= 75 ? { color: '#f0a020' } : { color: '#18a058' });
const gauges = computed(() => {
    const s = snap.value?.server;
    if (!s) return [];
    return [
        { key: 'cpu', name: 'CPU', percent: s.cpu_percent, sub: `${s.cpus} 核` },
        { key: 'mem', name: '内存', percent: s.mem?.percent, sub: s.mem ? `${bytes(s.mem.used)} / ${bytes(s.mem.total)}` : '—' },
        { key: 'disk', name: `磁盘 ${s.disk?.path ?? ''}`, percent: s.disk?.percent, sub: s.disk ? `${bytes(s.disk.used)} / ${bytes(s.disk.total)}` : '—' },
    ];
});
const descCols = computed(() => (window.innerWidth < 700 ? 1 : window.innerWidth < 1200 ? 2 : 3));
</script>

<style scoped>
.monitor {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.head-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}
.overall {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 18px;
    margin-bottom: 2px;
}
.dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #c2c2c2;
    flex: none;
}
.ok > .dot,
.ok .svc-head .dot {
    background: #18a058;
    box-shadow: 0 0 0 4px rgba(24, 160, 88, 0.15);
}
.warn > .dot,
.warn .svc-head .dot {
    background: #f0a020;
    box-shadow: 0 0 0 4px rgba(240, 160, 32, 0.15);
}
.down > .dot,
.down .svc-head .dot {
    background: #d03050;
    box-shadow: 0 0 0 4px rgba(208, 48, 80, 0.15);
}
.small {
    font-size: 12px;
}
.gauges {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
}
.gauge :deep(.n-card__content) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
}
.gauge-num {
    font-size: 20px;
    font-weight: 600;
}
.gauge-name {
    font-weight: 600;
}
.services {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 12px;
}
.svc {
    border: 1px solid var(--sb-line, #eee);
    border-radius: 10px;
    padding: 12px 14px;
    background: var(--sb-bg-soft, transparent);
    min-width: 0;
}
.svc.down {
    border-color: rgba(208, 48, 80, 0.4);
}
.svc.warn {
    border-color: rgba(240, 160, 32, 0.45);
}
.svc-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
}
.latency {
    margin-left: auto;
}
.svc-detail {
    font-size: 13px;
    margin-bottom: 8px;
    word-break: break-all;
}
.svc-info {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 2px 10px;
    margin: 0;
    font-size: 12px;
}
.svc-info dt {
    color: var(--sb-text-3, #999);
}
.svc-info dd {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
@media (max-width: 700px) {
    .gauges {
        grid-template-columns: 1fr;
    }
}
</style>
