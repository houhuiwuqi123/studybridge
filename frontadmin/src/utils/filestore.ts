/**
 * 浏览器本地文件库（IndexedDB）：演示模式下用来保存家长上传的电子课本
 *   接了后端以后文件存对象存储，接口返回 http 地址，这里只负责按地址取回内容
 */
import { getToken } from './token';

const DB = 'studybridges-files';
const STORE = 'files';

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
};

export const idbGet = <T = unknown>(key: string) => run<T | undefined>('readonly', (s) => s.get(key));
export const idbSet = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key));
export const idbDel = (key: string) => run('readwrite', (s) => s.delete(key));

/** 按地址取文件内容：idb:<key> 从本地文件库取；api:<路径> 是后端的私有文件，带上登录令牌去取；其余直接走网络 */
export async function fetchFile(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('idb:')) {
    const blob = await idbGet<Blob>(url.slice(4));
    if (!blob) throw new Error('文件不在这台设备上，请重新上传');
    return blob.arrayBuffer();
  }
  if (url.startsWith('api:')) {
    const base = import.meta.env.VITE_API_BASE.replace(/\/$/, '') + '/admin/';
    const token = getToken();
    const res = await fetch(base + url.slice(4), { headers: token ? { Authorization: 'Bearer ' + token } : {} });
    // 出错时后端回的是 { code, msg }
    if ((res.headers.get('content-type') ?? '').includes('json')) throw new Error((await res.json().catch(() => null))?.msg || '文件加载失败');
    if (!res.ok) throw new Error('文件加载失败');
    return res.arrayBuffer();
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('文件加载失败');
  return res.arrayBuffer();
}
