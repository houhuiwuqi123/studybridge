import { storyLesson } from './story';
import type { PopLesson } from '../types';

/**
 * “纸片出画”回归样课（2026-12-25，开发服务器上才有：#/sample?offview=1）：
 * 照一上语文《我是中国人》的摆法——数据场景，镜头对着地点，脚本却按 2D 图画书的跨页坐标摆纸片：
 *   第 1 页镜头在“野餐垫”（x −9）：原来红色翻盖写在右页 x 1010（地面 x ≈ 11，在镜头外 20 个单位）；12-25 真课已改摆法，这里跟着改；
 *   第 2 页镜头在“大树下”（x −3.5），五个翻盖一排 x 106～514（改前最左那张只露一半）；
 *   第 3 页照抄一上语文《文具的家》第 2 页（镜头“餐桌旁”，蜡笔盒立在第二张翻盖前面，收进镜头要按比例收到约 0.73）；
 *   第 4 页照抄二下数学《池塘边的余数》第 2 页（镜头“池塘草地”，四张 130×160 的大翻盖写在右页，收得最狠，约 0.64）。
 * 第 3、4 页给测试员核：收完后翻盖合上 / 翻开都整张在画里、要点的会不会被挡住点错、reach 估的宽和真实屏幕框差多少（director.fitEst）
 * 改后 director.fitFor 把这一页的纸片收进镜头
 */
export function offviewSampleLesson(): PopLesson | null {
  const colors = ['#e0775a', '#6aa36f', '#5b8fc9', '#e3a23b', '#a46bb5'];
  const chars = ['我', '是', '中', '国', '人'];
  const script = {
    title: '纸片收进镜头',
    stage: {
      name: '春天的公园',
      home: '野餐垫',
      ground: { tint: '#cfe0a8' },
      spots: { 大树下: [-3.5, -1.5], 小码头: [11, -2], 草地中间: [6.5, -1], 野餐垫: [-9, -1], 餐桌旁: [-3.5, -1.5], 池塘草地: [6, -1] },
      pieces: [],
      fill: [],
    },
    spreads: [
      {
        title: '五十六个民族',
        place: '野餐垫',
        // 12-25 改过的真课摆法（art-work/lessons/c1a_a.py）：六个小朋友前后两排错开，要点的藏族、维吾尔族在前排，翻盖紧挨右边
        items: [
          { id: 'xiaohong', kind: 'stand', asset: 'kid.xiaohong', label: '小红', w: 60, at: '野餐垫', dx: 3.4, dz: -3.4 },
          { id: 'hanzu', kind: 'stand', asset: 'person.han', label: '汉族小朋友', w: 62, x: 63, y: 490 },
          { id: 'mengzu', kind: 'stand', asset: 'person.mongol', label: '蒙古族小朋友', w: 62, x: 150, y: 490 },
          { id: 'zangzu', kind: 'stand', asset: 'person.zang', label: '藏族小朋友', w: 62, x: 100, y: 580 },
          { id: 'weizu', kind: 'stand', asset: 'person.uyghur', label: '维吾尔族小朋友', w: 62, x: 195, y: 580 },
          { id: 'miaozu', kind: 'stand', asset: 'person.miao', label: '苗族小朋友', w: 62, x: 290, y: 580 },
          { id: 'zhuangzu', kind: 'stand', asset: 'person.zhuang', label: '壮族小朋友', w: 62, x: 245, y: 490 },
          { id: 'f1', kind: 'flap', x: 410, y: 546, w: 120, h: 100, cover: '我们都是', color: '#e0775a', under: { t: 'text', text: '中国人', size: 'big' } },
        ],
        steps: [
          { say: '我们是一家人。', who: 'xiaohong' },
          { say: '掀开红色的翻盖，看看是什么名字。', task: { type: 'open', id: 'f1', hint: '掀开红色的翻盖' } },
          { say: '点一点藏族小朋友。', task: { type: 'tap', id: 'zangzu', hint: '点一点藏族小朋友' } },
          { say: '点一点维吾尔族小朋友。', task: { type: 'tap', id: 'weizu', hint: '点一点维吾尔族小朋友' } },
          { say: '我们都是中国人！' },
        ],
      },
      {
        title: '认一认',
        place: '大树下',
        items: chars.map((c, i) => ({ id: `w${i + 1}`, kind: 'flap', x: 106 + i * 102, y: 530, w: 92, h: 124, cover: c, color: colors[i], under: { t: 'text', text: c } })),
        steps: [{ say: '五个字，一个一个认。' }],
      },
      {
        title: '文具的家',
        place: '餐桌旁',
        items: [
          { id: 'xiaoming', kind: 'stand', asset: 'kid.xiaoming', label: '小明', w: 60, at: '餐桌旁', dx: -2.8, dz: -3.4 },
          { id: 'xiaohong', kind: 'stand', asset: 'kid.xiaohong', label: '小红', w: 60, at: '餐桌旁', dx: 0, dz: -3.4 },
          { id: 'xiaoxing', kind: 'stand', asset: 'kid.xiaoxing', label: '小星', w: 60, at: '餐桌旁', dx: 2.8, dz: -3.4 },
          // 12-25 跟着《文具的家》新摆法：文具盒 👝 放到一排翻盖右边（原来在中间那张正前方、画成蜡笔）
          { id: 'box', kind: 'stand', asset: 'emoji:👝', label: '文具盒', w: 50, x: 560, y: 560 },
          { id: 'k1', kind: 'flap', x: 150, y: 530, w: 130, h: 110, cover: '用完', color: '#e0775a', under: { t: 'text', text: '放回家' } },
          { id: 'k2', kind: 'flap', x: 290, y: 530, w: 130, h: 110, cover: '睡前', color: '#6aa36f', under: { t: 'text', text: '收拾好' } },
          { id: 'k3', kind: 'flap', x: 430, y: 530, w: 130, h: 110, cover: '掉了', color: '#5b8fc9', under: { t: 'text', text: '捡起来' } },
        ],
        steps: [
          { say: '掀开第一张。', task: { type: 'open', id: 'k1', hint: '掀开第一张' } },
          { say: '掀开第二张。', task: { type: 'open', id: 'k2', hint: '掀开第二张' } },
          { say: '点一点文具盒。', task: { type: 'tap', id: 'box', hint: '点一点文具盒' } },
        ],
      },
      {
        title: '池塘边的余数',
        place: '池塘草地',
        items: [
          // 12-25 改过的真课摆法：三个小朋友站到后面，四张翻盖 110×140 一排对着地点（原来写在右页 660～1050、小朋友在左边远处，0.8 也放不下）
          { id: 'xiaoming', kind: 'stand', asset: 'kid.xiaoming', label: '小明', w: 60, at: '池塘草地', dx: -2.8, dz: -3.4 },
          { id: 'xiaohong', kind: 'stand', asset: 'kid.xiaohong', label: '小红', w: 60, at: '池塘草地', dx: 0, dz: -3.4 },
          { id: 'xiaoxing', kind: 'stand', asset: 'kid.xiaoxing', label: '小星', w: 60, at: '池塘草地', dx: 2.8, dz: -3.4 },
          ...['#e0775a', '#e8a33c', '#6aa66e', '#5b8fc4'].map((color, i) => ({ id: `f${9 + i}`, kind: 'flap', x: 628 + i * 115, y: 520, w: 110, h: 140, cover: `${9 + i}根小棒`, color, under: { t: 'text', text: `余 ${(9 + i) % 4}` } })),
        ],
        steps: ['红', '黄', '绿', '蓝'].map((c, i) => ({ say: `掀开${c}色的翻盖。`, task: { type: 'open', id: `f${9 + i}`, hint: `掀开${c}色的翻盖` } })),
      },
    ],
  };
  return storyLesson(script, 'offview-sample', 'chinese');
}
