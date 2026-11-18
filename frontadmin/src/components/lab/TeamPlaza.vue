<template>
    <!-- 组队广场：星辰学院页面右上角，正在找伙伴的公开队伍 -->
    <div class="plaza" :class="{ open }">
        <button type="button" class="plaza-btn" :aria-expanded="open" @click="open = !open">
            <span class="dot" :class="{ live: others.length }" aria-hidden="true" />
            👥 组队广场
            <b v-if="others.length">{{ others.length }}</b>
        </button>
        <Transition name="drop">
            <div v-if="open" class="panel" role="dialog" aria-label="组队广场">
                <header>
                    <b>正在找伙伴的队伍</b>
                    <span>{{ rooms.length ? '点“加入”就能一起闯' : '' }}</span>
                </header>
                <ul v-if="rooms.length">
                    <li v-for="r in rooms" :key="r.code" :style="{ '--c': roomWhere(r).color }">
                        <span class="where" aria-hidden="true">{{ roomWhere(r).icon }}</span>
                        <div class="info">
                            <b>{{ roomWhere(r).star }}</b>
                            <span class="meta">{{ r.host.avatar }} {{ r.host.name }} 发起 · {{ sinceText(r.since) }}</span>
                            <span class="mates">
                                <i v-for="(m, i) in r.members" :key="i" :title="m.name">{{ m.avatar }}</i>
                                <i v-for="i in Math.max(0, max - r.members.length)" :key="'e' + i" class="seat" aria-hidden="true" />
                                <small>{{ r.members.length }}/{{ max }}</small>
                            </span>
                        </div>
                        <span v-if="r.mine" class="tag">我在队里</span>
                        <span v-else-if="r.full" class="tag">满员了</span>
                        <n-button v-else size="small" type="primary" round @click="join(r)">加入</n-button>
                    </li>
                </ul>
                <div v-else class="empty">
                    <p>现在还没有人在找伙伴。</p>
                    <p class="muted">进一颗星 →「闯一闯」→「组队挑战」→ 开一支队伍，勾上“公开到组队广场”，大家就能看到你了。</p>
                </div>
            </div>
        </Transition>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { PlazaRoom } from '@/api/lab';
import { joinQuery, roomWhere, sinceText, usePlaza } from '@/utils/plaza';

const props = defineProps<{ childId: number }>();
const router = useRouter();
const open = ref(false);
const { rooms, max, start, stop } = usePlaza(() => props.childId, 8);
const others = computed(() => rooms.value.filter((r) => !r.mine && !r.full));
const join = (r: PlazaRoom) => {
    open.value = false;
    router.push(joinQuery(r));
};
onMounted(start);
onBeforeUnmount(stop);
</script>

<style scoped>
.plaza {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 20;
    display: grid;
    justify-items: end;
    gap: 8px;
}
.plaza-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: rgba(10, 14, 32, 0.72);
    color: #e2e8f0;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    backdrop-filter: blur(6px);
}
.plaza-btn:hover,
.plaza-btn:focus-visible {
    border-color: #38bdf8;
    outline: none;
}
.plaza-btn b {
    min-width: 18px;
    padding: 0 5px;
    border-radius: 9px;
    background: #f59e0b;
    color: #111827;
    font-size: 12px;
    line-height: 18px;
    text-align: center;
}
.dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #64748b;
}
.dot.live {
    background: #22c55e;
    box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.6);
    animation: live 1.8s ease-out infinite;
}
.panel {
    width: min(360px, calc(100vw - 32px));
    max-height: min(420px, 70vh);
    overflow: auto;
    padding: 12px;
    border-radius: 16px;
    border: 1px solid rgba(148, 163, 184, 0.25);
    background: rgba(10, 14, 32, 0.92);
    color: #e2e8f0;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
    backdrop-filter: blur(8px);
}
.panel header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 8px;
}
.panel header span,
.muted {
    font-size: 12px;
    color: #94a3b8;
}
.panel ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
}
.panel li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.05);
    border-left: 3px solid var(--c);
}
.where {
    font-size: 22px;
}
.info {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
}
.info b {
    color: #fff;
}
.meta {
    font-size: 12px;
    color: #94a3b8;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.mates {
    display: flex;
    align-items: center;
    gap: 3px;
}
.mates i {
    font-style: normal;
    font-size: 15px;
}
.mates .seat {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1px dashed rgba(148, 163, 184, 0.6);
}
.mates small {
    margin-left: 4px;
    color: #94a3b8;
}
.tag {
    font-size: 12px;
    color: #94a3b8;
}
.empty p {
    margin: 4px 0;
}
.drop-enter-active,
.drop-leave-active {
    transition: opacity 0.15s, transform 0.15s;
}
.drop-enter-from,
.drop-leave-to {
    opacity: 0;
    transform: translateY(-6px);
}
@keyframes live {
    to {
        box-shadow: 0 0 0 8px rgba(34, 197, 94, 0);
    }
}
@media (prefers-reduced-motion: reduce) {
    .dot.live {
        animation: none;
    }
}
</style>
