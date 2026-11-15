<template>
    <n-layout has-sider class="layout">
        <n-layout-sider
            bordered
            collapse-mode="width"
            :collapsed-width="64"
            :width="220"
            :collapsed="collapsed"
            :native-scrollbar="false"
            class="sider"
            @update:collapsed="(v: boolean) => (collapsed = v)"
        >
            <div class="brand" @click="router.push('/')">
                <img :src="logo" alt="logo" />
                <span v-if="!collapsed">{{ title }}</span>
            </div>
            <n-menu
                :value="activeKey"
                :options="menuOptions"
                :collapsed="collapsed"
                :collapsed-width="64"
                :collapsed-icon-size="20"
                :default-expanded-keys="expandedKeys"
                @update:value="onSelect"
            />
            <!-- 正在学习：当前孩子的英语课本（没有英语就取第一本） -->
            <router-link v-if="studying && !collapsed" :to="studyLink" class="studying">
                <span class="book-spine" :style="{ background: subjectMeta(studying.subject).color }">
                    <small>{{ studying.subject.toUpperCase().slice(0, 7) }}</small>
                    <b>{{ studying.grade }}</b>
                </span>
                <span class="studying-text">
                    <span class="muted">正在学习</span>
                    <b>{{ gradeLabel(studying.grade) }} · {{ TERMS[studying.term] }}</b>
                    <span class="muted">{{ studying.edition }}</span>
                </span>
                <span class="chev">›</span>
            </router-link>
        </n-layout-sider>

        <n-layout>
            <n-layout-header bordered class="header">
                <div class="header-left">
                    <n-button quaternary circle @click="collapsed = !collapsed">
                        <template #icon>
                            <n-icon><menu-outline /></n-icon>
                        </template>
                    </n-button>
                    <n-breadcrumb>
                        <n-breadcrumb-item v-for="item in breadcrumbs" :key="item">{{ item }}</n-breadcrumb-item>
                    </n-breadcrumb>
                </div>
                <div class="header-right">
                <n-popover trigger="click" placement="bottom-end" :show-arrow="false">
                    <template #trigger>
                        <n-button size="small" round secondary class="dress">🎨 <span class="dress-text">学习装扮</span></n-button>
                    </template>
                    <div class="themes">
                        <div class="themes-title">学习装扮</div>
                        <button v-for="(t, k) in THEMES" :key="k" type="button" class="theme-card" :class="{ on: theme.key === k }" @click="theme.set(k)">
                            <span class="swatch">
                                <i v-for="c in t.swatch" :key="c" :style="{ background: c }" />
                            </span>
                            <span class="theme-text">
                                <b>{{ t.emoji }} {{ t.name }}</b>
                                <span class="muted">{{ t.desc }}</span>
                            </span>
                            <span v-if="theme.key === k" class="check">✓</span>
                        </button>
                    </div>
                </n-popover>
                <n-select
                    v-if="family.children.length && !store.isChild()"
                    :value="family.currentId || null"
                    :options="childSelect"
                    :render-label="renderChild"
                    size="small"
                    class="child-select"
                    placeholder="选择孩子"
                    @update:value="family.select"
                />
                <n-dropdown trigger="click" :options="userOptions" @select="onUserSelect">
                    <div class="user">
                        <n-avatar round :size="30" class="avatar">{{ store.member?.avatar || (store.user?.nickname || 'A').slice(0, 1) }}</n-avatar>
                        <span class="nickname">{{ store.user?.nickname }}</span>
                        <n-tag v-if="store.isSuper" size="small" type="success" :bordered="false">超管</n-tag>
                        <n-tag v-else-if="store.member" size="small" type="warning" :bordered="false">{{ store.member.role === 'child' ? '孩子' : '家长' }}</n-tag>
                    </div>
                </n-dropdown>
                </div>
            </n-layout-header>

            <n-layout-content class="content" :native-scrollbar="false" content-style="padding: 16px; background: var(--sb-bg); min-height: 100%;">
                <router-view v-slot="{ Component }">
                    <component :is="Component" />
                </router-view>
            </n-layout-content>
        </n-layout>
    </n-layout>
    <TutorWidget v-if="showTutor" />
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useDialog, type MenuOption } from 'naive-ui';
import { MenuOutline } from '@vicons/ionicons5';
import logo from '@/assets/logo.svg';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { useTutorStore } from '@/store/tutor';
import TutorWidget from '@/components/tutor/TutorWidget.vue';
import { gradeLabel, subjectMeta } from '@/utils/study';
import { THEMES, useThemeStore } from '@/store/theme';
import { TERMS } from '@/utils/course';
import { childBooks, type CourseBookItem } from '@/api/course';
import type { SelectOption } from 'naive-ui';
import { renderIcon } from '@/utils/icons';
import type { MenuNode } from '@/api/auth';

const title = import.meta.env.VITE_APP_TITLE || 'Study Bridges';
const store = useUserStore();
const family = useFamilyStore();
const tutor = useTutorStore();
const route = useRoute();
const router = useRouter();
const dialog = useDialog();
const theme = useThemeStore();
const collapsed = ref(window.innerWidth < 768);

// ---------------------------------------------------------------- 正在学习
const studying = ref<CourseBookItem | null>(null);
const studyLink = computed(() => (store.menus.some(function has(m): boolean { return m.path === 'english/read' || (m.children ?? []).some(has); }) && studying.value?.subject === 'english' ? '/english/read' : '/course/book'));
const canSeeBooks = () => {
    const walk = (ms: MenuNode[]): boolean => ms.some((m) => m.perms === 'course:book:view' || m.perms === 'course:manage:list' || walk(m.children ?? []));
    return store.isSuper || walk(store.menus);
};
const loadStudying = async () => {
    if (!family.currentId || !canSeeBooks()) {
        studying.value = null;
        return;
    }
    try {
        const list = await childBooks(family.currentId);
        const term = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
        const pick = (subject?: string) => list.find((b) => (!subject || b.subject === subject) && b.term === term) ?? list.find((b) => !subject || b.subject === subject);
        studying.value = pick('english') ?? pick() ?? null;
    } catch {
        studying.value = null;
    }
};
watch(() => family.currentId, loadStudying);

/** 菜单树 → n-menu options（隐藏 visible=0 的菜单），key 为完整路由路径 */
function toOptions(menus: MenuNode[], base = ''): MenuOption[] {
    return menus
        .filter((m) => m.visible === 1 && m.type !== 'F')
        .map((m) => {
            const path = `${base}/${m.path}`.replace(/\/+/g, '/');
            if (m.type === 'M') {
                return { key: path, label: m.name, icon: renderIcon(m.icon), children: toOptions(m.children || [], path) };
            }
            return {
                key: path,
                label: () => h(RouterLink, { to: path }, { default: () => m.name }),
                icon: renderIcon(m.icon),
            };
        });
}

const menuOptions = computed<MenuOption[]>(() => [
    { key: '/dashboard', label: () => h(RouterLink, { to: '/dashboard' }, { default: () => '成长看板' }), icon: renderIcon('home') },
    ...toOptions(store.menus),
]);

// 默认展开全部目录
const expandedKeys = computed(() => {
    const keys: string[] = [];
    const walk = (opts: MenuOption[]) =>
        opts.forEach((o) => {
            if (o.children) {
                keys.push(o.key as string);
                walk(o.children);
            }
        });
    walk(menuOptions.value);
    return keys;
});

const activeKey = computed(() => route.path);

const onSelect = (key: string) => {
    if (window.innerWidth < 768) {
        collapsed.value = true;
    }
    if (key !== route.path) {
        router.push(key);
    }
};

/** 面包屑：按路径在菜单树中查找各级名称 */
const breadcrumbs = computed(() => {
    const names: string[] = [];
    const find = (opts: MenuNode[], base: string): boolean => {
        for (const m of opts) {
            const path = `${base}/${m.path}`.replace(/\/+/g, '/');
            names.push(m.name);
            if (path === route.path || (m.children && find(m.children, path))) {
                return true;
            }
            names.pop();
        }
        return false;
    };
    if (find(store.menus, '')) {
        return names;
    }
    return [String(route.meta.title || '')];
});

const childSelect = computed<SelectOption[]>(() => family.children.map((c) => ({ label: c.nickname || c.name, value: c.id, avatar: c.avatar, grade: c.grade })));
const renderChild = (o: SelectOption) => h('span', null, `${o.avatar || '🙂'} ${o.label} · ${gradeLabel(o.grade as number)}`);

// 卡通导师：配置为常驻时全站显示；学习空间页自带导师面板，不重复显示
const showTutor = computed(() => tutor.loaded && tutor.config.floating && route.name !== 'study-space' && route.path !== '/study/space');

onMounted(() => {
    family.load().then(loadStudying).catch(() => undefined);
    tutor.load().catch(() => undefined);
});

const userOptions = [
    { label: '个人中心', key: 'profile' },
    { type: 'divider', key: 'd1' },
    { label: '退出登录', key: 'logout' },
];

const onUserSelect = (key: string) => {
    if (key === 'profile') {
        router.push('/profile');
        return;
    }
    dialog.warning({
        title: '提示',
        content: '确定退出登录吗？',
        positiveText: '退出',
        negativeText: '取消',
        onPositiveClick: () => {
            store.logout();
            // 刷新以清除已注册的动态路由
            location.hash = '#/login';
            location.reload();
        },
    });
};

</script>

<style scoped>
.layout {
    height: 100vh;
}

.sider {
    z-index: 10;
}

.brand {
    height: 56px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 18px;
    font-weight: 600;
    font-size: 16px;
    white-space: nowrap;
    overflow: hidden;
    cursor: pointer;
}

.brand img {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
}

.header {
    height: 56px;
    padding: 0 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--sb-surface);
}

.header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.header-right {
    display: flex;
    align-items: center;
    gap: 12px;
}

.child-select {
    width: 190px;
}

.user {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
}

.avatar {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}

.content {
    height: calc(100vh - 56px);
}

.studying {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 16px 12px;
    padding: 10px;
    border-radius: 12px;
    border: 1px solid var(--sb-border);
    background: var(--sb-paper);
    color: inherit;
    text-decoration: none;
}
.studying:hover {
    border-color: var(--sb-primary-border);
}
.book-spine {
    width: 36px;
    height: 46px;
    border-radius: 4px 6px 6px 4px;
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.1;
    box-shadow: inset 4px 0 0 rgba(0, 0, 0, 0.12);
    flex-shrink: 0;
}
.book-spine small {
    font-size: 7px;
    letter-spacing: 0.5px;
}
.book-spine b {
    font-size: 18px;
}
.studying-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.4;
}
.studying-text b {
    font-size: 14px;
}
.chev {
    color: var(--sb-text-4);
    font-size: 18px;
}
.themes {
    display: grid;
    gap: 8px;
    width: 250px;
    padding: 4px 0;
}
.themes-title {
    font-weight: 600;
}
.theme-card {
    display: flex;
    align-items: center;
    gap: 10px;
    border: 2px solid var(--sb-border);
    border-radius: 12px;
    background: var(--sb-surface);
    padding: 8px 10px;
    cursor: pointer;
    font: inherit;
    color: inherit;
    text-align: left;
}
.theme-card.on {
    border-color: var(--sb-primary);
}
.theme-card:focus-visible {
    outline: 3px solid var(--sb-primary-border);
}
.swatch {
    display: flex;
}
.swatch i {
    width: 16px;
    height: 30px;
    display: block;
}
.swatch i:first-child {
    border-radius: 6px 0 0 6px;
}
.swatch i:last-child {
    border-radius: 0 6px 6px 0;
}
.theme-text {
    flex: 1;
    display: flex;
    flex-direction: column;
}
.check {
    color: var(--sb-primary);
    font-weight: 700;
}

@media (max-width: 768px) {
    .nickname,
    .dress-text {
        display: none;
    }
    .child-select {
        width: 130px;
    }
}
</style>
