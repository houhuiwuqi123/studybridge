import { imageCard, type PaperTextures } from '../vendor/papercraft/paperkit-3d.js';

/**
 * 整张的人物纸卡：一张正面全身图做成有厚度、有剪口的纸卡（不走路、不转身，能出场、跳、点）。
 * 和三个纸偶孩子（kid.ts）一样所有场景共用；图在 public/stage/figures/，用到哪张才取哪张。
 * 来源：ChatGPT 出图（art-work/chatgpt-image/kids.nations.png，切图 art-work/_work/nations.py）。
 */
export interface FigureDef {
  /** public/stage/ 下的文件 */
  file: string;
  name: string;
  /** 站着多高（纸偶小明 3.8） */
  height: number;
}
export const FIGURES: Record<string, FigureDef> = {
  'person.han': { file: 'figures/nations/han.webp', name: '汉族小朋友', height: 3.5 },
  'person.mongol': { file: 'figures/nations/mongol.webp', name: '蒙古族小朋友', height: 3.6 },
  'person.zang': { file: 'figures/nations/zang.webp', name: '藏族小朋友', height: 3.5 },
  'person.uyghur': { file: 'figures/nations/uyghur.webp', name: '维吾尔族小朋友', height: 3.55 },
  'person.miao': { file: 'figures/nations/miao.webp', name: '苗族小朋友', height: 3.7 },
  'person.zhuang': { file: 'figures/nations/zhuang.webp', name: '壮族小朋友', height: 3.6 },
};
export const figureKey = (asset: string) => (FIGURES[asset] ? asset : '');

/** 背面是素纸（转过来时看不到正面的反图） */
export function figureCard(img: HTMLImageElement, paper: PaperTextures, height: number) {
  return imageCard(img, { height, paper, thickness: 0.05, back: 'kraft', contact: 0.2 });
}
