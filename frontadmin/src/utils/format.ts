/** Unix 秒 → YYYY-MM-DD HH:mm */
export function formatTime(ts?: number): string {
  if (!ts) {
    return '-';
  }
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const DATA_SCOPES = [
  { label: '全部数据', value: 1 },
  { label: '本部门及以下', value: 2 },
  { label: '本部门', value: 3 },
  { label: '仅本人', value: 4 },
];

export const MENU_TYPES: Record<string, { label: string; type: 'info' | 'success' | 'warning' }> = {
  M: { label: '目录', type: 'info' },
  C: { label: '菜单', type: 'success' },
  F: { label: '按钮', type: 'warning' },
};

/**
 * 树形数据转 n-tree / n-tree-select 的 options（key=id, label=name）
 * disabledId：禁用该节点及其全部下级（编辑时不能选自己或下级作为上级）
 */
export function toTreeOptions(nodes: any[], disabledId?: number, parentDisabled = false): any[] {
  return nodes.map((n) => {
    const disabled = parentDisabled || (disabledId !== undefined && n.id === disabledId);
    return {
      key: n.id,
      label: n.name,
      disabled,
      children: n.children ? toTreeOptions(n.children, disabledId, disabled) : undefined,
    };
  });
}
