import { storyLesson } from './story';
import type { PopLesson } from '../types';

/**
 * 数一数样课（打磨第 10 条，开发服务器上才有：#/sample?count=1，3D 舞台 #/sample?count=1&stage=1，20 个 &n=20）：
 * 第 1 页数郁金香（旁边一个苹果当干扰），第 2 页只数玩具、水果不数。走 storyLesson，和后台生成的课同一条解析路
 */
export function countSampleLesson(stage: boolean, many = false): PopLesson | null {
  const n = many ? 20 : 5;
  // 图画书：右页 x 640～1150，宽 48、中心距 ≥ 56；3D 舞台：按场景地点“操场中间”左右排开，
  // 同排 dx 1.0、超过 10 个排两排：后排 z ≈ −2.1、前排 z ≈ −0.5（“操场中间”在 z 0.8，设计总监 数一数第 2 轮），避开下面的字幕条和前景
  const flower = (i: number) =>
    stage
      ? { at: '操场中间', dx: -4.5 + (i % 10) * 1.0, dz: many ? (i < 10 ? -3.1 : -1.3) : 0 }
      : { x: (many ? 640 : 660) + (i % 10) * (many ? 56 : 100), y: i < 10 ? 470 : 570 };
  const tulips = Array.from({ length: n }, (_, i) => ({ id: `tulip${i + 1}`, kind: 'stand', asset: 'emoji:🌷', w: 48, ...flower(i) }));
  const ming = stage ? { at: '花坛边' } : { x: 300, y: 520 };
  // 图画书没有人物纸卡：用 emoji 当小明
  const mingArt = stage ? 'kid.xiaoming' : 'emoji:👦';
  const toys = ['🧸', '🚗', '⚽'].map((e, i) => ({ id: `toy${i + 1}`, kind: 'stand', asset: `emoji:${e}`, w: 48, ...(stage ? { at: '操场中间', dx: -2 + i * 1.6 } : { x: 680 + i * 150, y: 470 }) }));
  const fruits = ['🍇', '🍌'].map((e, i) => ({ id: `fruit${i + 1}`, kind: 'stand', asset: `emoji:${e}`, w: 48, ...(stage ? { at: '操场中间', dx: -1.2 + i * 1.6, dz: 1.1 } : { x: 760 + i * 150, y: 570 }) }));
  const script = {
    title: '数一数',
    ...(stage ? { stage: 'schoolyard' } : {}),
    spreads: [
      {
        title: '花坛里的花',
        items: [{ id: 'xiaoming', kind: 'stand', asset: mingArt, label: '小明', w: 60, ...ming }, ...tulips, { id: 'apple1', kind: 'stand', asset: 'emoji:🍎', w: 48, ...(stage ? { at: '操场中间', dx: many ? 5.6 : 4.4, dz: many ? -3.1 : 0 } : { x: many ? 380 : 1120, y: 570 }) }],
        steps: [
          { say: '花坛里开了好多郁金香。', who: 'xiaoming' },
          { say: '花坛里的郁金香，我们一朵一朵点着数！', task: { type: 'count', prefix: 'tulip', n, unit: '朵', hint: '一朵一朵点着数郁金香', who: 'xiaoming' } },
        ],
      },
      {
        title: '分一分',
        items: [{ id: 'xiaoming', kind: 'stand', asset: mingArt, label: '小明', w: 60, ...ming }, ...toys, ...fruits],
        steps: [
          { say: '我们只数玩具，水果不数哦。', task: { type: 'count', prefix: 'toy', n: 3, unit: '个', hint: '只数玩具，水果不数' } },
          { say: '数完啦，送你一枚徽章！', acts: [{ op: 'gain', emoji: '🔢', name: '数数小能手' }] },
        ],
      },
    ],
    learned: ['一个一个地数，每个只数一次。', '最后数到几，就是一共有几个。'],
  };
  return storyLesson(script, `count-sample:${stage ? 'stage' : 'book'}:${n}`, 'math');
}
