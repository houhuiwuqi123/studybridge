/**
 * 权限匹配，与后端 RbacService::match 规则一致：
 *   granted 中的 * 段匹配任意内容，末尾的 * 匹配剩余所有段；*:*:* 为全部权限
 */
export const ALL_PERMS = '*:*:*';

export function matchPerm(granted: string, required: string): boolean {
  if (granted === required || granted === '*' || granted === ALL_PERMS) {
    return true;
  }
  const g = granted.split(':');
  const r = required.split(':');
  for (let i = 0; i < g.length; i++) {
    if (g[i] === '*' && i === g.length - 1) {
      return true;
    }
    if (r[i] === undefined || (g[i] !== '*' && g[i] !== r[i])) {
      return false;
    }
  }
  return g.length === r.length;
}

/** 拥有任一权限即可 */
export function hasPermi(granted: string[], required: string | string[]): boolean {
  const list = Array.isArray(required) ? required : [required];
  return list.some((req) => granted.some((g) => matchPerm(g, req)));
}

/** 菜单路由路径：各级 path 拼接；以 / 开头的为绝对路径（分组菜单下的页面保留原地址） */
export const menuPath = (base: string, path: string) => (path.startsWith('/') ? path : `${base}/${path}`).replace(/\/+/g, '/');
