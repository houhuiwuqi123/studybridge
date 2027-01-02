/**
 * 星辰学院第二版探索舱的开关（候选 10，架构师 ARCH 11.4 第 7 条）：默认关，关着时孩子看到的还是 T21 的老探索舱。
 * 地址带 cabin2=1 打开（记在这台设备上，localStorage sb.cabin2 = '1'），cabin2=0 关掉（删键）。
 * 单独一个小文件：不要放进 cabin/ 里，不然学院首屏会把新舱静态引进来
 */
export function cabinV2On(): boolean {
  try {
    const q = location.search + location.hash;
    if (/[?&]cabin2=1(?![0-9])/.test(q)) localStorage.setItem('sb.cabin2', '1');
    else if (/[?&]cabin2=0(?![0-9])/.test(q)) localStorage.removeItem('sb.cabin2');
    return localStorage.getItem('sb.cabin2') === '1';
  } catch {
    return false;
  }
}
