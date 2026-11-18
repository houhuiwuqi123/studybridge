import { get, post, type PageData } from '@/utils/request';

export interface TreeNode {
  id: number;
  parent_id: number;
  name: string;
  children?: TreeNode[];
  [key: string]: any;
}

// ---------------------------------------------------------------- 用户
export interface SysUser {
  id: number;
  dept_id: number;
  dept_name?: string;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  status: number;
  remark: string;
  login_ip: string;
  login_on: number;
  created_on: number;
  roles?: { id: number; name: string }[];
  role_ids?: number[];
}
export const listUser = (params: Record<string, any>) => get<PageData<SysUser>>('system/user/list', params);
export const getUser = (id: number) => get<SysUser>('system/user/detail', { id });
export const addUser = (data: Record<string, any>) => post('system/user/add', data);
export const editUser = (data: Record<string, any>) => post('system/user/edit', data);
export const removeUser = (ids: number[]) => post('system/user/remove', { ids });
export const resetUserPwd = (id: number, password: string) => post('system/user/resetPwd', { id, password });

// ---------------------------------------------------------------- 角色
export interface SysRole {
  id: number;
  name: string;
  role_key: string;
  sort: number;
  data_scope: number;
  status: number;
  remark: string;
  created_on: number;
  menu_ids?: number[];
}
export const listRole = (params: Record<string, any>) => get<PageData<SysRole>>('system/role/list', params);
export const roleOptions = () => get<{ id: number; name: string; role_key: string }[]>('system/role/options');
export const getRole = (id: number) => get<SysRole>('system/role/detail', { id });
export const addRole = (data: Record<string, any>) => post('system/role/add', data);
export const editRole = (data: Record<string, any>) => post('system/role/edit', data);
export const removeRole = (ids: number[]) => post('system/role/remove', { ids });

// ---------------------------------------------------------------- 菜单
export const listMenu = (params: Record<string, any>) => get<TreeNode[]>('system/menu/list', params);
export const menuTreeselect = () => get<TreeNode[]>('system/menu/treeselect');
export const addMenu = (data: Record<string, any>) => post('system/menu/add', data);
export const editMenu = (data: Record<string, any>) => post('system/menu/edit', data);
export const removeMenu = (id: number) => post('system/menu/remove', { id });

// ---------------------------------------------------------------- 部门
export const listDept = (params: Record<string, any>) => get<TreeNode[]>('system/dept/list', params);
export const deptTreeselect = () => get<TreeNode[]>('system/dept/treeselect');
export const addDept = (data: Record<string, any>) => post('system/dept/add', data);
export const editDept = (data: Record<string, any>) => post('system/dept/edit', data);
export const removeDept = (id: number) => post('system/dept/remove', { id });

// ---------------------------------------------------------------- 服务监控
/** ok 正常 / warn 有问题但能用 / down 不可用 / off 没配置 */
export type ServiceStatus = 'ok' | 'warn' | 'down' | 'off';
export interface MonitorService {
  key: string;
  name: string;
  status: ServiceStatus;
  latency_ms: number;
  detail: string;
  info: { label: string; value: string }[];
}
export interface MonitorUsage {
  total: number;
  used: number;
  percent: number;
  path?: string;
}
export interface MonitorServer {
  hostname?: string;
  os?: string;
  platform?: string;
  arch: string;
  cpus: number;
  cpu_model?: string;
  cpu_percent?: number;
  /** 服务器开机多久（秒） */
  uptime?: number;
  mem?: MonitorUsage;
  disk?: MonitorUsage;
  go_version: string;
  pid: number;
  started_on: number;
  /** 后端服务运行多久（秒） */
  app_uptime: number;
  process?: { rss?: number; goroutines: number; cpu_percent?: number };
}
export interface MonitorSnapshot {
  server: MonitorServer;
  services: MonitorService[];
  checked_on: number;
  /** 演示模式：数据是模拟的 */
  demo?: boolean;
}
export const monitorServer = () => get<MonitorSnapshot>('system/monitor/server');
