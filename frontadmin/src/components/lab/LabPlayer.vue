<template>
    <n-modal :show="show" preset="card" :mask-closable="false" :title="`${challenge.emoji} ${challenge.title}`" style="width: 820px; max-width: calc(100vw - 24px)" @update:show="(v: boolean) => !v && emit('close')">
        <n-spin :show="loading">
            <!-- ================================================================ 开始之前 -->
            <div v-if="!attempt" class="intro">
                <span class="kind" :style="{ color: LAB_KINDS[challenge.kind].color }">{{ LAB_KINDS[challenge.kind].emoji }} {{ LAB_KINDS[challenge.kind].label }} · {{ challenge.tag }}</span>
                <p class="story">{{ challenge.intro }}</p>
                <p class="slogan">{{ LAB_KINDS[challenge.kind].slogan }}</p>

                <div v-if="finished.length" class="before">
                    <b>📒 你之前试过 {{ finished.length }} 次</b>
                    <div v-for="a in finished.slice(0, 3)" :key="a.id" class="prev">
                        <span class="no">第 {{ a.no }} 次</span>
                        <span>{{ summaryOf(a) }}</span>
                        <span v-if="noteOf(a)" class="note">你当时说：“{{ noteOf(a) }}”</span>
                    </div>
                </div>

                <div class="btns">
                    <span class="rules">{{ LAB_RULES.join(' · ') }}</span>
                    <template v-if="doing">
                        <n-button :loading="starting" @click="start(true)">重新开始</n-button>
                        <n-button type="primary" :loading="starting" @click="start(false)">接着做第 {{ doing.no }} 次</n-button>
                    </template>
                    <n-button v-else type="primary" :loading="starting" @click="start(false)">{{ finished.length ? `开始第 ${finished.length + 1} 次` : '开始' }}</n-button>
                </div>
            </div>

            <!-- ================================================================ 进行中 -->
            <component :is="PLAYERS[challenge.kind]" v-else :key="attempt.id" :challenge="challenge" :attempt="attempt" @update="onUpdate" @again="again" @close="emit('close')" />
        </n-spin>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue';
import SimPlayer from './SimPlayer.vue';
import MakePlayer from './MakePlayer.vue';
import AskPlayer from './AskPlayer.vue';
import { labHistory, startLabAttempt, type LabAttempt, type LabChallenge, type LabKind } from '@/api/lab';
import { LAB_KINDS, LAB_RULES, MAKE_RESULTS, simSummary } from '@/utils/lab';
import { celebrate } from '@/utils/celebrate';

/**
 * 打开一个挑战：先看情境和自己以前几次是怎么回事（上次说“下次要改什么”会显示出来），再开始新的一次
 * 做到一半关掉也没关系，下次可以接着做
 */
const props = defineProps<{ show: boolean; childId: number; challenge: LabChallenge }>();
const emit = defineEmits<{ close: []; change: [] }>();
const PLAYERS: Record<LabKind, Component> = { sim: SimPlayer, make: MakePlayer, ask: AskPlayer };

const loading = ref(false);
const starting = ref(false);
const history = ref<LabAttempt[]>([]);
const attempt = ref<LabAttempt | null>(null);
const doing = computed(() => history.value.find((a) => a.status === 'doing'));
const finished = computed(() => history.value.filter((a) => a.status === 'done'));

const load = async () => {
    loading.value = true;
    try {
        history.value = await labHistory(props.childId, props.challenge.id);
    } finally {
        loading.value = false;
    }
};
watch(
    () => [props.show, props.challenge.id],
    () => {
        if (!props.show) return;
        attempt.value = null;
        load();
    },
    { immediate: true },
);

const summaryOf = (a: LabAttempt) => {
    if (a.sim && props.challenge.sim) return simSummary(props.challenge.sim, a.sim);
    if (a.make) return a.make.result ? `${MAKE_RESULTS[a.make.result].emoji} ${MAKE_RESULTS[a.make.result].label}${a.make.broke ? `：${a.make.broke}` : ''}` : '';
    if (a.ask) return `一开始「${a.ask.side}」，最后「${a.ask.final_side}」`;
    return '';
};
/** 上一次留给自己的话 */
const noteOf = (a: LabAttempt) => a.sim?.lesson || a.make?.next || '';

const start = async (restart: boolean) => {
    starting.value = true;
    try {
        attempt.value = await startLabAttempt({ child_id: props.childId, challenge_id: props.challenge.id, restart });
        emit('change');
    } finally {
        starting.value = false;
    }
};
const onUpdate = (a: LabAttempt) => {
    const justDone = attempt.value?.status !== 'done' && a.status === 'done';
    attempt.value = a;
    emit('change');
    // 做完一次就庆祝，不管成没成
    if (justDone) celebrate();
};
const again = async () => {
    await load();
    await start(false);
};
</script>

<style scoped>
.intro {
    display: grid;
    gap: 12px;
}
.kind {
    font-weight: 600;
    font-size: 13px;
}
.story {
    margin: 0;
    font-size: 16px;
    line-height: 1.9;
}
.slogan {
    margin: 0;
    color: var(--sb-text-3);
}
.before {
    background: #fff9db;
    border-radius: 12px;
    padding: 12px 14px;
    display: grid;
    gap: 6px;
    color: #5c4400;
}
.prev {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    line-height: 1.7;
    font-size: 14px;
}
.no {
    font-weight: 600;
}
.note {
    flex-basis: 100%;
    opacity: 0.85;
}
.btns {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
}
.rules {
    margin-right: auto;
    color: var(--sb-text-3);
    font-size: 13px;
}
</style>
