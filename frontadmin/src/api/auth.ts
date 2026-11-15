import { get, post } from '@/utils/request';

export interface AdminUser {
  id: number;
  dept_id: number;
  dept_name: string;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  avatar: string;
  status: number;
  login_ip: string;
  login_on: number;
}

export interface MenuNode {
  id: number;
  parent_id: number;
  name: string;
  type: 'M' | 'C' | 'F';
  path: string;
  component: string;
  perms: string;
  icon: string;
  sort: number;
  visible: number;
  children?: MenuNode[];
}

export const login = (username: string, password: string) =>
  post<{ token: string; expire: number }>('auth/login', { username, password });

/** 登录账号关联的家庭成员（业务库）：孩子账号只能看自己，家长账号只能看自己的孩子；管理员为 null */
export interface MemberInfo {
  id: number;
  role: 'child' | 'parent';
  name: string;
  avatar: string;
}

export const getInfo = () =>
  get<{ user: AdminUser; roles: string[]; role_names: string[]; perms: string[]; super: boolean; member: MemberInfo | null }>('auth/info');

export const getRouters = () => get<MenuNode[]>('auth/routers');

export const updateProfile = (data: { nickname: string; email: string; phone: string }) => post('auth/profile', data);

export const updatePassword = (data: { old_password: string; password: string }) => post('auth/password', data);
