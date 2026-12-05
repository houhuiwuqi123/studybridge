import { get, post } from '@/utils/request';

/** 孩子端：设备绑定（记住孩子）、我的小书屋布局 */

export interface BoundChild {
  id: number;
  name: string;
  nickname: string;
  avatar: string;
  grade: number;
}

/** 家长登录后，给这台设备换一张代表孩子账号的长期凭证 */
export const bindDevice = (child_id: number, name: string) => post<{ token: string; expire: number; child: BoundChild }>('auth/device/bind', { child_id, name });
/** 这台设备自己解除绑定 */
export const unbindDevice = () => post('auth/device/revoke', {});

export const roomLayout = (child_id: number) => get<{ layout: unknown; updated: number }>('kid/room', { child_id });
export const saveRoomLayout = (child_id: number, layout: unknown, updated: number) =>
  post<{ applied: boolean; layout?: unknown; updated: number }>('kid/room/save', { child_id, layout, updated });
/** 恢复默认布局 */
