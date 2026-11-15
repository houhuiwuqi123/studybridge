<template>
    <n-result status="404" title="页面不存在或无权访问" description="地址不存在、当前账号没有该菜单权限，或菜单配置的组件路径有误">
        <template #footer>
            <n-button type="primary" @click="$router.push('/')">返回首页</n-button>
        </template>
    </n-result>
</template>
