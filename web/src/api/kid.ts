import type { AxiosRequestConfig } from 'axios';
import { get, post } from '@/utils/request';

/** 孩子端：设备绑定（记住孩子）、我的小书屋布局 */

export interface BoundChild {
  id: number;
  name: string;
  nickname: string;
  avatar: string;
  grade: number;
}

/**
 * 家长登录后，给这台设备换一张代表孩子账号的长期凭证；
 * 这台设备之前用的是体验账号：guest_token 是它的凭证，merge_guest 时把体验期间的记录并到这个孩子名下
 */
export const bindDevice = (child_id: number, name: string, guest_token = '', merge_guest = false) =>
  post<{ token: string; expire: number; child: BoundChild }>('auth/device/bind', { child_id, name, guest_token, merge_guest });
/** 没登录的设备领一个体验账号（所有功能都能用，记录存服务器）；quiet：失败不弹提示 */
export const guestDevice = () => post<{ token: string; expire: number; child: BoundChild }>('auth/guest', {}, { quiet: true } as AxiosRequestConfig);
/** 体验账号选年级（课本按年级取） */
export const guestGrade = (grade: number) => post('kid/guest/grade', { grade });
/** 这台设备自己解除绑定 */
export const unbindDevice = () => post('auth/device/revoke', {});

export const roomLayout = (child_id: number) => get<{ layout: unknown; updated: number }>('kid/room', { child_id });
export const saveRoomLayout = (child_id: number, layout: unknown, updated: number) =>
  post<{ applied: boolean; layout?: unknown; updated: number }>('kid/room/save', { child_id, layout, updated });
/** 恢复默认布局 */
