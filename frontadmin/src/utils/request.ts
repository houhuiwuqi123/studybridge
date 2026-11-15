import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import { message } from './discrete';
import { getToken, removeToken } from './token';

export interface ApiResp<T = any> {
  code: number;
  msg: string;
  data?: T;
  details?: string[];
}

export interface PageData<T> {
  list: T[];
  pager: { page: number; page_size: number; total_rows: number };
}

const service = axios.create({
  baseURL: import.meta.env.VITE_API_BASE.replace(/\/$/, '') + '/admin',
  timeout: 30000,
});

// 演示模式：接口由内存数据响应（构建时 VITE_MOCK 不为 true 则整段被移除，不打包 mock 代码）
if (import.meta.env.VITE_MOCK === 'true') {
  service.defaults.adapter = async (config) => (await import('@/mock')).mockAdapter(config);
}

service.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = 'Bearer ' + token;
  }
  return config;
});

/** 去掉后端错误信息前缀“错误码: x, 错误信息: ” */
const cleanMsg = (msg: string) => msg.replace(/^错误码: \d+, 错误信息: /, '');

let redirecting = false;
const handleError = (body?: ApiResp, status?: number) => {
  const msg = body?.msg ? cleanMsg(body.msg) : '网络异常，请稍后重试';
  if (status === 401 || body?.code === 70001) {
    if (!redirecting) {
      redirecting = true;
      message.warning(msg);
      removeToken();
      // 回到登录页并带上当前地址
      const redirect = encodeURIComponent(location.hash.replace(/^#/, '') || '/');
      location.hash = '#/login?redirect=' + redirect;
      setTimeout(() => location.reload(), 50);
    }
  } else {
    message.error(msg);
  }
  return Promise.reject(new Error(msg));
};

service.interceptors.response.use(
  (res) => {
    const body = res.data as ApiResp;
    if (body && body.code === 0) {
      return body.data as any;
    }
    return handleError(body, res.status);
  },
  (err: AxiosError<ApiResp>) => handleError(err.response?.data, err.response?.status),
);

export const get = <T = any>(url: string, params?: Record<string, any>) => service.get<any, T>(url, { params });
/** config 可覆盖超时等（如调用大模型的接口） */
export const post = <T = any>(url: string, data?: Record<string, any>, config?: AxiosRequestConfig) =>
  service.post<any, T>(url, data, config);
