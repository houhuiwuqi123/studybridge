<template>
    <n-grid cols="1 m:2" responsive="screen" :x-gap="16" :y-gap="16">
        <n-gi>
            <n-card title="基本资料" :bordered="false">
                <n-form ref="infoRef" :model="info" :rules="infoRules" label-placement="left" label-width="70">
                    <n-form-item label="账号">{{ store.user?.username }}</n-form-item>
                    <n-form-item label="部门">{{ store.user?.dept_name || '-' }}</n-form-item>
                    <n-form-item label="昵称" path="nickname">
                        <n-input v-model:value="info.nickname" :maxlength="32" />
                    </n-form-item>
                    <n-form-item label="手机" path="phone">
                        <n-input v-model:value="info.phone" :maxlength="20" />
                    </n-form-item>
                    <n-form-item label="邮箱" path="email">
                        <n-input v-model:value="info.email" :maxlength="64" />
                    </n-form-item>
                    <n-button type="primary" :loading="savingInfo" @click="saveInfo">保存</n-button>
                </n-form>
            </n-card>
        </n-gi>
        <n-gi>
            <n-card title="修改密码" :bordered="false">
                <n-form ref="pwdRef" :model="pwd" :rules="pwdRules" label-placement="left" label-width="70">
                    <n-form-item label="旧密码" path="old_password">
                        <n-input v-model:value="pwd.old_password" type="password" show-password-on="click" />
                    </n-form-item>
                    <n-form-item label="新密码" path="password">
                        <n-input v-model:value="pwd.password" type="password" show-password-on="click" placeholder="6~32 位" />
                    </n-form-item>
                    <n-form-item label="确认密码" path="confirm">
                        <n-input v-model:value="pwd.confirm" type="password" show-password-on="click" />
                    </n-form-item>
                    <n-button type="primary" :loading="savingPwd" @click="savePwd">修改密码</n-button>
                </n-form>
            </n-card>
        </n-gi>
    </n-grid>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useMessage, type FormInst, type FormRules } from 'naive-ui';
import { updatePassword, updateProfile } from '@/api/auth';
import { useUserStore } from '@/store/user';

const store = useUserStore();
const message = useMessage();

const infoRef = ref<FormInst | null>(null);
const savingInfo = ref(false);
const info = reactive({
    nickname: store.user?.nickname || '',
    phone: store.user?.phone || '',
    email: store.user?.email || '',
});
const infoRules: FormRules = { nickname: { required: true, message: '请输入昵称', trigger: 'blur' } };

const saveInfo = () =>
    infoRef.value?.validate(async (errors) => {
        if (errors) return;
        savingInfo.value = true;
        try {
            await updateProfile(info);
            if (store.user) Object.assign(store.user, info);
            message.success('已保存');
        } finally {
            savingInfo.value = false;
        }
    });

const pwdRef = ref<FormInst | null>(null);
const savingPwd = ref(false);
const pwd = reactive({ old_password: '', password: '', confirm: '' });
const pwdRules: FormRules = {
    old_password: { required: true, message: '请输入旧密码', trigger: 'blur' },
    password: { required: true, min: 6, max: 32, message: '密码长度 6~32 位', trigger: 'blur' },
    confirm: {
        required: true,
        trigger: 'blur',
        validator: (_r, v: string) => (v === pwd.password ? true : new Error('两次输入的密码不一致')),
    },
};

const savePwd = () =>
    pwdRef.value?.validate(async (errors) => {
        if (errors) return;
        savingPwd.value = true;
        try {
            await updatePassword({ old_password: pwd.old_password, password: pwd.password });
            message.success('密码已修改，请重新登录');
            store.logout();
            setTimeout(() => {
                location.hash = '#/login';
                location.reload();
            }, 800);
        } finally {
            savingPwd.value = false;
        }
    });
</script>
