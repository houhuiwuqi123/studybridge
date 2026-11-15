<template>
    <n-result status="403" title="没有权限" description="当前账号没有访问该页面的权限，请联系管理员分配">
        <template #footer>
            <n-button type="primary" @click="$router.push('/')">返回首页</n-button>
        </template>
    </n-result>
</template>
