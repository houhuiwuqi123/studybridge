<template>
    <n-spin :show="loading">
        <div class="stats">
            <div class="stat"><b>{{ stats.challenges }}</b><span>碰过的挑战</span></div>
            <div class="stat"><b>{{ stats.attempts }}</b><span>一共尝试</span></div>
            <div class="stat good"><b>{{ stats.retries }}</b><span>没成之后又来了一次</span></div>
            <div class="stat"><b>{{ stats.works }}</b><span>留下的作品和想法</span></div>
        </div>
        <p v-if="parent" class="tip">
            这里没有分数。值得看的是：孩子有没有在没成之后再试一次，以及每一次“下次想改什么”。想帮忙的话，问一句“它是从哪儿坏的”比告诉他怎么做更有用；造物挑战需要的材料，可以帮着准备。
        </p>

        <div class="groups">
            <div v-for="g in groups" :key="g.challenge.id" class="group">
                <button type="button" class="g-head" :aria-expanded="open === g.challenge.id" @click="open = open === g.challenge.id ? 0 : g.challenge.id">
                    <span class="cover" aria-hidden="true">{{ g.challenge.emoji }}</span>
                    <span class="g-title">
                        <b>{{ g.challenge.title }}</b>
                        <small :style="{ color: LAB_KINDS[g.challenge.kind].color }">{{ LAB_KINDS[g.challenge.kind].emoji }} {{ LAB_KINDS[g.challenge.kind].label }}</small>
                    </span>
                    <span class="pill">试了 {{ g.list.length }} 次</span>
                    <span class="muted">{{ md(ymd(new Date(g.list[0].modified_on * 1000))) }}</span>
                    <span aria-hidden="true">{{ open === g.challenge.id ? '▾' : '▸' }}</span>
                </button>
                <div v-if="open === g.challenge.id" class="g-body">
                    <div v-for="a in g.list" :key="a.id" class="attempt">
                        <div class="a-head">
                            <b>第 {{ a.no }} 次</b>
                            <span class="muted">{{ formatTime(a.modified_on) }}</span>
                        </div>
                        <LabRecord :challenge="g.challenge" :attempt="a" />
                    </div>
                </div>
            </div>
            <n-empty v-if="!groups.length && !loading" :description="parent ? '孩子还没有开始过挑战' : '这里会放你做过的每一次尝试，成没成都算'" />
        </div>
    </n-spin>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import LabRecord from './LabRecord.vue';
import { listLabAttempts, type LabAttemptItem, type LabChallenge, type LabStats } from '@/api/lab';
import { LAB_KINDS } from '@/utils/lab';
import { formatTime } from '@/utils/format';
import { md, ymd } from '@/utils/study';

/** 作品集：按挑战归在一起的每一次尝试。孩子自己回看、爸妈在学习足迹里看，用的是同一个 */
const props = defineProps<{ childId: number; parent?: boolean; version?: number }>();

const list = ref<LabAttemptItem[]>([]);
const stats = ref<LabStats>({ challenges: 0, attempts: 0, retries: 0, works: 0 });
const loading = ref(false);
const open = ref(0);
const groups = computed(() => {
    const map = new Map<number, { challenge: LabChallenge; list: LabAttemptItem[] }>();
    for (const a of list.value) {
        if (!map.has(a.challenge_id)) map.set(a.challenge_id, { challenge: a.challenge, list: [] });
        map.get(a.challenge_id)!.list.push(a);
    }
    return [...map.values()];
});

const load = async () => {
    if (!props.childId) return;
    loading.value = true;
    try {
        const r = await listLabAttempts({ child_id: props.childId, page: 1, page_size: 100 });
        list.value = r.list;
        stats.value = r.stats;
        if (!groups.value.some((g) => g.challenge.id === open.value)) open.value = groups.value[0]?.challenge.id ?? 0;
    } finally {
        loading.value = false;
    }
};
watch(() => [props.childId, props.version], load, { immediate: true });
</script>

<style scoped>
.stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 10px;
    margin-bottom: 12px;
}
.stat {
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 10px 12px;
    display: grid;
    gap: 2px;
}
.stat b {
    font-size: 22px;
    line-height: 1.2;
    color: var(--sb-primary-strong);
}
.stat.good b {
    color: var(--sb-accent);
}
.stat span {
    font-size: 12px;
    color: var(--sb-text-3);
}
.tip {
    margin: 0 0 12px;
    background: var(--sb-highlight);
    color: #5c4400;
    border-radius: 12px;
    padding: 10px 14px;
    font-size: 13px;
    line-height: 1.7;
}
.groups {
    display: grid;
    gap: 10px;
}
.group {
    border: 1px solid var(--sb-border-strong);
    border-radius: 14px;
    overflow: hidden;
}
.g-head {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border: none;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    cursor: pointer;
    text-align: left;
}
.cover {
    font-size: 28px;
}
.g-title {
    display: flex;
    flex-direction: column;
    margin-right: auto;
    min-width: 0;
}
.pill {
    font-size: 12px;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    border-radius: 10px;
    padding: 2px 8px;
}
.muted {
    color: var(--sb-text-3);
    font-size: 12px;
}
.g-body {
    padding: 12px 14px;
    display: grid;
    gap: 14px;
}
.attempt {
    display: grid;
    gap: 6px;
}
.attempt + .attempt {
    border-top: 1px solid var(--sb-border);
    padding-top: 12px;
}
.a-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
}
</style>
