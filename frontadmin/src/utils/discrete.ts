import { createDiscreteApi } from 'naive-ui';

// 组件外（请求拦截器、路由守卫）使用的消息 / 对话框
export const { message, dialog, loadingBar } = createDiscreteApi(['message', 'dialog', 'loadingBar']);
