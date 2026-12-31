/**
 * 试玩开关（项目经理 12-26：新主线“助手活起来”的新东西先放这后面）。
 * 2027-01-01 用户定：默认打开，不用设置。地址带 ?play=0 关掉（记在这台设备上，排查 / 对照老样子用），?play=1 重新打开
 */
const KEY = 'sb.play';

export function playOn() {
  try {
    const q = new URLSearchParams(location.search).get('play') ?? new URLSearchParams(location.hash.split('?')[1] ?? '').get('play');
    if (q === '0') localStorage.setItem(KEY, '0');
    else if (q === '1') localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}
