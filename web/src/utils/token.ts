// 孩子端自己的登录凭证（和 frontadmin 分开存：家长在同一台平板上开两个页面也不会互相顶掉）
const TOKEN_KEY = 'STUDYBRIDGES_KID_TOKEN';

/**
 * 家长设置设备时的临时凭证：只放在内存里，不写 localStorage。
 * 家长中途关掉页面 / 退出 App，它就跟着没了，孩子的设备上永远不会留下家长的权限
 */
let parentSession = '';
export const setParentSession = (token: string) => (parentSession = token);
export const clearParentSession = () => (parentSession = '');

/** 发请求用的凭证：设置设备那一会儿用家长的，其余时候用设备凭证 */
export const getToken = () => {
  if (parentSession) return parentSession;
  return getDeviceToken();
};

/** 本机保存的设备凭证（孩子账号） */
export const getDeviceToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);

export const removeToken = () => localStorage.removeItem(TOKEN_KEY);
