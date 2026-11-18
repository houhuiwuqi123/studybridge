<template>
    <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme-overrides="theme.overrides">
        <n-message-provider>
            <n-notification-provider placement="top-right">
            <n-dialog-provider>
                <router-view />
            </n-dialog-provider>
            </n-notification-provider>
        </n-message-provider>
    </n-config-provider>
</template>

<script setup lang="ts">
import { zhCN, dateZhCN } from 'naive-ui';
import { useThemeStore } from '@/store/theme';

// 学习装扮：主色随主题切换（颜色变量见 style.css）
const theme = useThemeStore();
</script>
