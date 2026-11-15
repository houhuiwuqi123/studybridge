<template>
    <div class="login-page">
        <n-card class="login-card" :bordered="false">
            <div class="login-brand">
                <img :src="logo" alt="logo" />
                <h2>{{ title }}</h2>
                <p class="muted">家庭教育核心平台 · 让学习像搭桥一样，一步一步走过去</p>
            </div>
            <n-form ref="formRef" :model="form" :rules="rules" size="large" @keyup.enter="submit">
                <n-form-item path="username" :show-label="false">
                    <n-input v-model:value="form.username" placeholder="账号" clearable>
                        <template #prefix>
                            <n-icon><person-outline /></n-icon>
                        </template>
                    </n-input>
                </n-form-item>
                <n-form-item path="password" :show-label="false">
                    <n-input v-model:value="form.password" type="password" show-password-on="click" placeholder="密码">
                        <template #prefix>
                            <n-icon><lock-closed-outline /></n-icon>
                        </template>
                    </n-input>
                </n-form-item>
                <n-button type="primary" block size="large" :loading="loading" @click="submit">登录</n-button>
            </n-form>
            <div v-if="mock" class="demo">
                <div class="muted">演示模式，点击快速填入：</div>
                <n-space :size="6">
                    <n-button v-for="a in DEMO" :key="a.u" size="small" secondary @click="(form.username = a.u), (form.password = a.p)">{{ a.label }}</n-button>
                </n-space>
            </div>
        </n-card>
    </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { FormInst, FormRules } from 'naive-ui';
import { PersonOutline, LockClosedOutline } from '@vicons/ionicons5';
import { useUserStore } from '@/store/user';
import logo from '@/assets/logo.svg';

const title = import.meta.env.VITE_APP_TITLE || 'Study Bridges';
const mock = import.meta.env.VITE_MOCK === 'true';
const DEMO = [
    { label: '管理员', u: 'admin', p: 'admin123' },
    { label: '家长', u: 'mama', p: '123456' },
    { label: '孩子', u: 'xiaomi', p: '123456' },
];
const store = useUserStore();
const route = useRoute();
const router = useRouter();

const formRef = ref<FormInst | null>(null);
const loading = ref(false);
const form = reactive({ username: '', password: '' });
const rules: FormRules = {
    username: { required: true, message: '请输入账号', trigger: 'blur' },
    password: { required: true, message: '请输入密码', trigger: 'blur' },
};

const submit = () => {
    formRef.value?.validate(async (errors) => {
        if (errors) {
            return;
        }
        loading.value = true;
        try {
            await store.login(form.username.trim(), form.password);
            const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
            router.replace(redirect.startsWith('/') && !redirect.startsWith('/login') ? redirect : '/');
        } finally {
            loading.value = false;
        }
    });
};
</script>

<style scoped>
.login-page {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: linear-gradient(135deg, var(--sb-primary-soft) 0%, #fff9db 45%, #e7f5ff 100%);
}

.login-card {
    width: 380px;
    max-width: 100%;
    border-radius: 12px;
    box-shadow: 0 12px 40px rgba(247, 103, 7, 0.14);
}

.demo {
    margin-top: 20px;
    display: grid;
    gap: 8px;
}

.login-brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 24px;
}

.login-brand img {
    width: 56px;
    height: 56px;
}

.login-brand h2 {
    margin: 12px 0 0;
    font-size: 20px;
    font-weight: 600;
}
</style>
