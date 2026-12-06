import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import { message } from './discrete';
import { getToken, removeToken } from './token';

/**
 * 孩子端的接口请求：导出的名字和 frontadmin/src/utils/request.ts 一样，frontadmin 的接口封装（api/*.ts）可以直接拿来用。
 * 不同的地方：出错用纸条提示、登录过期回孩子端的登录页、没有演示数据模式
 */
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
  baseURL: (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '') + '/admin',
  timeout: 30000,
});

service.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = 'Bearer ' + token;
  return config;
});

const cleanMsg = (msg: string) => msg.replace(/^错误码: \d+, 错误信息: /, '');

let redirecting = false;
let lastErr = '';
let lastErrAt = 0;
const handleError = (body?: ApiResp, status?: number, quiet = false) => {
  const msg = body?.msg ? cleanMsg(body.msg) : '网络开小差了，等一下再试试';
  if (status === 401 || body?.code === 70001) {
    if (!redirecting) {
      redirecting = true;
      // 设备凭证失效（过期 / 家长解除绑定）：回到没绑定的书屋，书屋还能玩，学习内容等家长重新设置
      if (!getToken()) {
        // 本来就没绑定（游客）：不用跳转刷新，安静地失败
        redirecting = false;
      } else if (location.hash.startsWith('#/setup')) {
        redirecting = false;
        message.warning(msg);
      } else {
        removeToken();
        message.warning(body?.msg ? msg : '登录过期了，请重新登录');
        location.hash = '#/';
        setTimeout(() => location.reload(), 1200);
      }
    }
  } else if (!quiet && !(msg === lastErr && Date.now() - lastErrAt < 4000)) {
    // 同一句错误几秒内只提示一次（断网时几个请求一起失败，别弹一串）
    lastErr = msg;
    lastErrAt = Date.now();
    message.error(msg);
  }
  return Promise.reject(new Error(msg));
};

// 调大模型这类慢接口：后端先回 {async, job_id}，这里每隔一会儿问一次结果
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitJob(id: string, quiet?: boolean): Promise<any> {
  const deadline = Date.now() + 20 * 60 * 1000;
  for (let wait = 1000; Date.now() < deadline; wait = Math.min(3000, wait + 500)) {
    await sleep(wait);
    let st: { status: string; data?: any; code?: number; msg?: string };
    try {
      st = await service.get('job/status', { params: { id }, quiet: true } as AxiosRequestConfig);
    } catch (e) {
      if (e instanceof Error && e.message.includes('找不到')) return handleError({ code: 1, msg: e.message }, 200, quiet);
      continue;
    }
    if (st.status === 'done') return st.data;
    if (st.status === 'failed') return handleError({ code: st.code ?? 1, msg: st.msg ?? '' }, 200, quiet);
  }
  return handleError({ code: 1, msg: '还在准备中，过一会儿再来看看' }, 200, quiet);
}

service.interceptors.response.use(
  (res) => {
    const body = res.data as ApiResp;
    if (body && body.code === 0) {
      const d = body.data as { async?: boolean; job_id?: string } | undefined;
      if (d && d.async === true && typeof d.job_id === 'string') return waitJob(d.job_id, (res.config as { quiet?: boolean }).quiet);
      return body.data as any;
    }
    return handleError(body, res.status, (res.config as { quiet?: boolean }).quiet);
  },
  (err: AxiosError<ApiResp>) => handleError(err.response?.data, err.response?.status, (err.config as { quiet?: boolean } | undefined)?.quiet),
);

export const get = <T = any>(url: string, params?: Record<string, any>) => service.get<any, T>(url, { params });
export const getQuiet = <T = any>(url: string, params?: Record<string, any>) => service.get<any, T>(url, { params, quiet: true } as AxiosRequestConfig);
export const post = <T = any>(url: string, data?: Record<string, any>, config?: AxiosRequestConfig) => service.post<any, T>(url, data, config);
