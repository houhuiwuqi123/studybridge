<template>
    <!-- 装扮时顶上一条：积分、恢复默认、完成（不写怎么操作：点哪件就在它旁边弹出款式） -->
    <div class="decor-bar">
        <span class="pts">⭐ {{ points }} 积分</span>
        <button class="paper-btn reset" @click="confirmReset">🧹 恢复默认</button>
        <button class="paper-btn primary done" @click="$emit('done')">完成</button>
    </div>
</template>

<script setup lang="ts">
/**
 * 装扮书屋：顶上的工具条。换款式在 StylePicker（点家具 / 墙 / 地板 / 房子时在旁边弹出来）
 */
defineProps<{ points: number }>();
const emit = defineEmits<{ (e: 'done'): void; (e: 'reset'): void }>();

function confirmReset() {
    if (confirm('把书屋恢复成一开始的样子吗？所有款式和摆放位置都会换回默认。')) emit('reset');
}
</script>

<style scoped>
.decor-bar {
    position: fixed;
    top: max(14px, env(safe-area-inset-top));
    right: max(14px, env(safe-area-inset-right));
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px 8px 16px;
    border-radius: 999px;
    background: var(--paper) var(--grain);
    box-shadow: 0 6px 18px rgba(70, 45, 20, 0.18);
}
.pts {
    font-weight: 800;
    color: #b7791f;
}
.reset,
.done {
    height: 40px;
    padding: 0 16px;
}
.reset {
    font-size: 14px;
}
</style>
