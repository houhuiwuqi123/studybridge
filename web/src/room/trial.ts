/**
 * 试玩开关（项目经理 12-26：新主线“助手活起来”的新东西先放这后面，用户在 iPad 上玩过说可以再给孩子开）。
 * 地址带 ?play=1 打开、?play=0 关掉，记在这台设备上
 */
const KEY = 'sb.play';

export function playOn() {
  try {
    const q = new URLSearchParams(location.search).get('play') ?? new URLSearchParams(location.hash.split('?')[1] ?? '').get('play');
    if (q === '1') localStorage.setItem(KEY, '1');
    else if (q === '0') localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
