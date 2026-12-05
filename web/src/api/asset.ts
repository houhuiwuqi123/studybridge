import { get } from '@/utils/request';

/** 素材库里的一个纸片素材（后端 asset 表）：kind=svg 带源码，kind=image 是图片地址 */
export interface Asset {
  id: number;
  key: string;
  name: string;
  category: string;
  tags: string;
  kind: 'svg' | 'image';
  svg?: string;
  url: string;
  /** 宽 / 高 */
  ratio: number;
}

// 按 key 取素材走不用登录的 asset/pick：没设置的设备看样课、故事馆也有图
export const assetsByKeys = (keys: string[]) => get<Asset[]>('asset/pick', { keys: keys.join(',') });
