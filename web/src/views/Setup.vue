<template>
    <div class="login">
        <!-- 已经绑定：显示是谁，可以换孩子 / 解除 -->
        <!-- 有凭证、正在确认是哪个孩子：等一下，别先闪登录表单 -->
        <!-- 体验账号不算设置好：直接给家长登录 -->
        <div v-if="kid.pending && !kid.child && step === 'bound'" class="card"><p class="sub">正在打开……</p></div>
        <div v-else-if="kid.bound && !kid.guest && step === 'bound'" class="card">
            <div class="badge">{{ kid.child?.avatar || '📖' }}</div>
            <h1>这台设备属于</h1>
            <p class="who">{{ kid.child?.nickname || kid.child?.name }}</p>
            <p class="sub">打开就会直接进 TA 的小书屋。</p>
            <button class="paper-btn primary go" @click="router.replace('/')">回到书屋</button>
            <button class="paper-btn" @click="step = 'login'">换一个孩子</button>
            <button class="paper-btn ghost" @click="unbind">解除绑定</button>
        </div>

        <!-- 家长登录 -->
        <form v-else-if="step !== 'pick'" class="card" @submit.prevent="submit">
            <div class="badge">🔑</div>
            <h1>登录</h1>
            <p class="sub">请爸爸妈妈登录一次，选好孩子；以后孩子打开就直接进书屋，不用再登录。<template v-if="kid.guest">现在用的是体验账号，记录可以并到孩子名下。</template></p>
            <label>
                <span>家长账号</span>
                <input v-model.trim="username" autocomplete="username" autocapitalize="off" placeholder="管理后台的账号" />
            </label>
            <label>
                <span>密码</span>
                <input v-model="password" type="password" autocomplete="current-password" placeholder="密码" />
            </label>
            <button class="paper-btn primary go" :disabled="loading || !username || !password">{{ loading ? '正在登录…' : '登录' }}</button>
            <button type="button" class="paper-btn ghost" @click="leave">先不登录，回书屋</button>
        </form>

        <!-- 选孩子 -->
        <div v-else class="card">
            <div class="badge">🧒</div>
            <h1>这台设备给谁用？</h1>
            <div class="kids">
                <button v-for="c in kids" :key="c.id" :class="['kid', { on: c.id === pickId }]" @click="pickId = c.id">
                    <span class="av">{{ c.avatar || '🙂' }}</span>
                    <b>{{ c.nickname || c.name }}</b>
                </button>
                <p v-if="!kids.length" class="sub">还没有孩子，请先在管理后台「家庭设置」里添加。</p>
            </div>
            <label>
                <span>给设备起个名字</span>
                <input v-model.trim="deviceName" maxlength="40" placeholder="比如：客厅的 iPad" />
            </label>
            <label v-if="kid.guest" class="merge">
                <input v-model="mergeGuest" type="checkbox" />
                <span>把体验时的学习记录和积分并到 TA 名下</span>
            </label>
            <button class="paper-btn primary go" :disabled="loading || !pickId" @click="bind">{{ loading ? '正在设置…' : '就是 TA 了' }}</button>
            <button class="paper-btn ghost" @click="leave">取消</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ChildOption } from '@/api/study';
import { message } from '@/utils/discrete';
import { useKidStore } from '@/store/kid';

const kid = useKidStore();
const router = useRouter();
const route = useRoute();
/** 从哪个页面的“要先登录”过来的，登录好回到那里；只认站内地址 */
const back = () => {
    const b = route.query.back;
    return typeof b === 'string' && b.startsWith('/') && !b.startsWith('//') && !b.startsWith('/setup') ? b : '/';
};
const step = ref<'bound' | 'login' | 'pick'>('bound');
const username = ref('');
const password = ref('');
const loading = ref(false);
const kids = ref<ChildOption[]>([]);
const pickId = ref(0);
/** 体验账号的记录并过来（默认并） */
const mergeGuest = ref(true);
const deviceName = ref(/iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? '孩子的 iPad' : '孩子的电脑');

async function submit() {
    if (!username.value || !password.value) return;
    loading.value = true;
    try {
        kids.value = await kid.parentLogin(username.value, password.value);
        pickId.value = kids.value.length === 1 ? kids.value[0].id : 0;
        password.value = '';
        step.value = 'pick';
    } catch {
        /* 提示已经弹过 */
    } finally {
        loading.value = false;
    }
}

async function bind() {
    loading.value = true;
    try {
        await kid.bind(pickId.value, deviceName.value, mergeGuest.value);
        message.success(`设置好了，以后打开就是${kid.child?.nickname || kid.child?.name || ''}的小书屋`);
        router.replace(back());
    } catch {
        /* 提示已经弹过 */
    } finally {
        loading.value = false;
    }
}

function leave() {
    kid.cancelSetup();
    router.replace('/');
}

// 离开设置页（后退、点别处）一律丢掉家长凭证
onBeforeUnmount(() => kid.cancelSetup());

async function unbind() {
    if (!confirm('解除后，这台设备回到体验账号，学习记录不再记到这个孩子名下。确定吗？')) return;
    await kid.unbind();
    step.value = 'login';
}
</script>

<style scoped>
.login {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background:
        radial-gradient(ellipse at 50% 40%, rgba(255, 250, 238, 0.8), transparent 65%),
        var(--table) var(--grain);
}
.card {
    width: min(400px, 90vw);
    padding: 36px 34px 30px;
    border-radius: 18px;
    background: var(--paper) var(--grain);
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 6px 0 #d9c6a4,
        0 20px 40px rgba(80, 55, 30, 0.25);
    transform: rotate(-1deg);
    display: flex;
    flex-direction: column;
    gap: 14px;
    text-align: center;
}
.badge {
    width: 76px;
    height: 76px;
    margin: -74px auto 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--red);
    font-size: 38px;
    box-shadow: 0 4px 0 #b8402f;
}
h1 {
    margin: 4px 0 0;
    font-size: 32px;
    font-weight: 900;
    letter-spacing: 2px;
}
.sub {
    margin: 0 0 6px;
    color: var(--ink-2);
}
label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    text-align: left;
    font-weight: 700;
}
input {
    height: 50px;
    padding: 0 14px;
    border: 2px solid var(--paper-edge);
    border-radius: 12px;
    background: #fffdf6;
    font-size: 18px;
    outline: none;
}
input:focus {
    border-color: var(--blue);
}
.who {
    margin: 0;
    font-size: 28px;
    font-weight: 900;
    color: var(--red);
}
.ghost {
    background: transparent;
    box-shadow: none;
    color: var(--ink-2);
}
.kids {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
}
.kid {
    width: 108px;
    padding: 12px 6px;
    border: 3px solid var(--paper-edge);
    border-radius: 16px;
    background: #fffdf6;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    font-size: 16px;
    cursor: pointer;
}
.kid.on {
    border-color: var(--red);
    background: #fff1e6;
}
.av {
    font-size: 40px;
}
.go {
    margin-top: 8px;
    height: 54px;
    font-size: 20px;
}
.merge {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    font-size: 15px;
}
.merge input {
    width: 20px;
    height: 20px;
}
</style>
