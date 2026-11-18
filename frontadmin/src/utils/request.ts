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
const handleError = (body?: ApiResp, status?: number, quiet = false) => {
  // 413：请求被 Nginx 拦下了（上传的文件超过了它的上限），根本没到后端
  const msg = body?.msg
    ? cleanMsg(body.msg)
    : status === 413
      ? '文件太大，被服务器拒收了（413）：请管理员把 Nginx 的 client_max_body_size 调大（建议 600m）'
      : '网络异常，请稍后重试';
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
  } else if (!quiet) {
    message.error(msg);
  }
  return Promise.reject(new Error(msg));
};

/**
 * 后台任务：调大模型这类慢接口，后端 2 秒内没做完会先回 {async: true, job_id}，活在后台接着干。
 * 这里自动每 2 秒问一次 job/status，做完了把结果交给调用方（调用方感觉不到区别）；
 * 用户切到别的页面也没关系：后端照样做完、存好，只是这边不再等结果
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitJob(id: string, quiet?: boolean): Promise<any> {
  const deadline = Date.now() + 20 * 60 * 1000;
  for (let wait = 1000; Date.now() < deadline; wait = Math.min(3000, wait + 500)) {
    await sleep(wait);
    let st: { status: string; data?: any; code?: number; msg?: string };
    try {
      st = await service.get('job/status', { params: { id }, quiet: true } as AxiosRequestConfig);
    } catch (e) {
      // 网络抖一下：接着问；任务真的找不到了才放弃
      if (e instanceof Error && e.message.includes('找不到')) return handleError({ code: 1, msg: e.message }, 200, quiet);
      continue;
    }
    if (st.status === 'done') return st.data;
    if (st.status === 'failed') return handleError({ code: st.code ?? 1, msg: st.msg ?? '' }, 200, quiet);
  }
  return handleError({ code: 1, msg: '后台还在处理，请过一会儿刷新页面看看结果' }, 200, quiet);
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
/** 后台轮询用：出错不弹提示（登录过期照样回登录页） */
export const getQuiet = <T = any>(url: string, params?: Record<string, any>) => service.get<any, T>(url, { params, quiet: true } as AxiosRequestConfig);
/** config 可覆盖超时等（如调用大模型的接口） */
export const post = <T = any>(url: string, data?: Record<string, any>, config?: AxiosRequestConfig) =>
  service.post<any, T>(url, data, config);
