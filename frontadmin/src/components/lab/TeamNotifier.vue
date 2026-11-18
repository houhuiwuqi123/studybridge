<template>
    <span hidden />
</template>

<script setup lang="ts">
import { h, onBeforeUnmount, watch } from 'vue';
import { useRouter } from 'vue-router';
import { NButton, useNotification } from 'naive-ui';
import type { PlazaRoom } from '@/api/lab';
import { joinQuery, roomWhere, usePlaza } from '@/utils/plaza';
import { useFamilyStore } from '@/store/family';

/**
 * 全站提醒：有小伙伴公开了一支新队伍，右上角弹一下“xx 发起了组队”（只给孩子；自己开的、满员的不提醒）
 *   每 20 秒看一次广场；一分钟最多弹一次；可以“今天不再提醒”
 */
const family = useFamilyStore();
const router = useRouter();
const notification = useNotification();
const MUTE_KEY = 'studybridges-plaza-mute';
const today = () => new Date().toDateString();
const muted = () => {
    try {
        return localStorage.getItem(MUTE_KEY) === today();
    } catch {
        return false;
    }
};
const seen = new Set<string>();
let lastShown = 0;

const notify = (r: PlazaRoom) => {
    const w = roomWhere(r);
    const n = notification.create({
        title: `📣 ${r.host.avatar} ${r.host.name} 发起了组队`,
        content: `${w.icon} ${w.course}「${w.star}」，还差 ${Math.max(1, 4 - r.members.length)} 个伙伴`,
        duration: 12000,
        keepAliveOnHover: true,
        action: () =>
            h('div', { style: 'display:flex;gap:8px' }, [
                h(
                    NButton,
                    {
                        size: 'small',
                        quaternary: true,
                        onClick: () => {
                            try {
                                localStorage.setItem(MUTE_KEY, today());
                            } catch {
                                /* 存不了就算了 */
                            }
                            n.destroy();
                        },
                    },
                    { default: () => '今天不再提醒' },
                ),
                h(
                    NButton,
                    {
                        size: 'small',
                        type: 'primary',
                        onClick: () => {
                            n.destroy();
                            router.push(joinQuery(r));
                        },
                    },
                    { default: () => '去加入' },
                ),
            ]),
    });
};

const { start, stop } = usePlaza(
    () => family.currentId,
    20,
    (rooms, first) => {
        const fresh = rooms.filter((r) => !seen.has(r.code));
        rooms.forEach((r) => seen.add(r.code));
        // 刚打开页面时已经在的队伍不提醒（广场里能看到）
        if (first || muted()) return;
        const r = fresh.find((x) => !x.mine && !x.full);
        if (!r || Date.now() - lastShown < 60000) return;
        lastShown = Date.now();
        notify(r);
    },
);
watch(
    () => family.currentId,
    (id) => {
        seen.clear();
        if (id) start();
        else stop();
    },
    { immediate: true },
);
onBeforeUnmount(stop);
</script>
