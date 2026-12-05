import type { PopLesson } from '../types';

/**
 * 样课：数学《观察物体》立体书讲课脚本（手写的样板）。
 * 以后每一课的脚本由大模型按同样的格式写（book/types.ts），这里用来定页面效果、交互流程和脚本格式。
 */

// 第二页：5 个小正方体（后面藏着 1 个，要转过来才看得到）
const SHAPE_A = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
  [0, 0, 1],
  [2, -1, 0],
];
// 第三页：拉条换形状，只有 ② 从前面、上面看都对得上
const TARGET = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 0, 1],
  [1, -1, 0],
];
const WRONG_TOP = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 0, 1],
];
const WRONG_FRONT = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 0, 1],
  [1, -1, 0],
];

export const observeLesson: PopLesson = {
  key: 'sample:observe',
  subject: 'math',
  title: '观察物体',
  goal: '知道从不同位置观察同一个物体，看到的形状可能不同；能说出从前面、左面、上面看到的形状。',
  spreads: [
    {
      title: '谁说得对',
      left: {
        prints: [
          { t: 'title', text: '观察物体', sub: '小红和小明吵起来了' },
          { t: 'text', text: '星期一早上，校车开进学校，停在大转盘上。小红站在车的前面，小明站在车的左边。' },
          { t: 'text', text: '他们看到的校车，样子一样吗？', size: 'big' },
          { t: 'tip', text: '按住书拖一拖，可以把书转过来、放低、抬高，从不同的位置看。' },
        ],
      },
      right: { bg: '#eef3e2' },
      items: [
        { kind: 'stand', asset: 'nature.tree', x: 700, y: 230, w: 110 },
        { kind: 'stand', asset: 'nature.bush', x: 1110, y: 250, w: 120 },
        { kind: 'stand', asset: 'nature.cloud', x: 1050, y: 150, w: 120, lift: 160 },
        { kind: 'wheel', id: 'wheel', x: 900, y: 470, r: 130, drives: 'bus', color: '#8e6cc9' },
        { kind: 'box', id: 'bus', x: 900, y: 470, w: 96, d: 190, h: 80, hidden: true, faces: { front: 'math.bus-front', back: 'math.bus-back', left: 'math.bus-side', right: 'math.bus-side', top: 'math.bus-top' } },
        { kind: 'stand', id: 'red', asset: 'person.kid-red', x: 1030, y: 700, w: 52, label: '小红', hidden: true },
        { kind: 'stand', id: 'ming', asset: 'person.kid-blue', x: 700, y: 600, w: 52, label: '小明', hidden: true },
      ],
      view: { pitch: 46, yaw: -18, pivot: [820, 470], zoom: 1.02 },
      free: { yaw: [-200, 200], pitch: [0, 84] },
      steps: [
        // 故事：校车开进来，两个小朋友跑过来，各说各的
        {
          say: '星期一早上，一辆校车开进了学校，稳稳地停在大转盘上。',
          acts: [
            { op: 'move', id: 'bus', to: [900, 120], ms: 0 },
            { op: 'show', id: 'bus' },
            { op: 'move', id: 'bus', to: [900, 470], ms: 2200 },
          ],
        },
        {
          say: '小红跑过来，站在了校车的正前方。',
          acts: [
            { op: 'move', id: 'red', to: [1160, 790], ms: 0 },
            { op: 'show', id: 'red' },
            { op: 'move', id: 'red', to: [1030, 700], ms: 1500, walk: true },
          ],
        },
        {
          say: '小明也来了，他站在校车的左边。',
          acts: [
            { op: 'move', id: 'ming', to: [640, 780], ms: 0 },
            { op: 'show', id: 'ming' },
            { op: 'move', id: 'ming', to: [700, 600], ms: 1500, walk: true },
          ],
        },
        { say: '小红说：我看到校车有一块大大的玻璃，还有两个圆圆的车灯！', who: 'red', acts: [{ op: 'hop', id: 'red' }] },
        { say: '小明说：不对不对，我看到的是一排车窗，还有车门！', who: 'ming', acts: [{ op: 'hop', id: 'ming' }] },
        { say: '同一辆车，他们怎么看到的不一样呢？到底谁说得对？我们走到他们的位置去看一看。', focus: ['bus'] },
        {
          say: '先走到小红那里。把眼睛放低，从前面看。',
          focus: ['red'],
          task: { type: 'view', dir: 'front', hint: '按住书往下拖，把眼睛放低，从正前方看校车' },
        },
        {
          say: '小红看到的是哪一幅？',
          ask: {
            q: '小红从前面看，看到的是哪一幅？',
            options: [{ asset: 'math.bus-front' }, { asset: 'math.bus-side' }, { asset: 'math.bus-top' }],
            answer: 0,
            explain: '从前面看，能看到车头的大玻璃和两个车灯，看不到旁边的车窗。小红没说错！',
          },
        },
        {
          say: '再走到小明那里。把书转过来，从左边看。',
          focus: ['ming'],
          task: { type: 'view', dir: 'left', hint: '按住书往左拖，把书转过来，从左边看校车' },
        },
        {
          say: '小明看到的又是哪一幅？',
          ask: {
            q: '小明从左边看，看到的是哪一幅？',
            options: [{ asset: 'math.bus-back' }, { asset: 'math.bus-side' }, { asset: 'math.bus-front' }],
            answer: 1,
            explain: '从左边看，能看到一排车窗和车门。小明也没说错！',
          },
        },
        {
          say: '一只小鸟飞过，它从天上往下看，看到的校车又是什么样？我们也飞上去看看。',
          task: { type: 'view', dir: 'top', hint: '按住书往上推，从正上方往下看' },
        },
        {
          say: '小鸟看到的是哪一幅？',
          ask: {
            q: '从上面往下看，看到的是哪一幅？',
            options: [{ asset: 'math.bus-front' }, { asset: 'math.bus-top' }, { asset: 'math.bus-side' }],
            answer: 1,
            explain: '从上面看，只能看到车顶：长长的，上面有两个天窗。',
          },
        },
        { say: '小红说：我还想看看车尾是什么样子的！', who: 'red', acts: [{ op: 'hop', id: 'red' }], view: { pitch: 62, yaw: 0, pivot: [900, 480], zoom: 1.15 } },
        {
          say: '小红不用走过去，转一转下面的转盘，让车尾对着她就行了。',
          focus: ['wheel'],
          task: { type: 'set', id: 'wheel', value: 180, hint: '按住转盘转半圈，让车尾转到前面来' },
        },
        {
          say: '看，车尾转到前面来了。原来小红和小明都没说错：同一个物体，从不同的位置看，看到的形状可能不一样。',
          focus: ['bus'],
          acts: [{ op: 'hop', id: 'red' }, { op: 'hop', id: 'ming' }],
        },
      ],
    },
    {
      title: '搭一搭，看一看',
      left: {
        prints: [
          { t: 'title', text: '搭一搭，看一看', sub: '用同样大的小正方体搭成右边的形状' },
          { t: 'text', text: '从前面、左面、上面看，各是什么形状？先猜，再掀开下面的翻盖看答案。' },
        ],
      },
      right: { bg: '#e9f1fb' },
      items: [
        { kind: 'flap', id: 'f-front', x: 140, y: 560, w: 150, h: 170, cover: '前面', color: '#e85d4a', under: { t: 'views', cubes: SHAPE_A, dir: 'front', label: '从前面看' } },
        { kind: 'flap', id: 'f-left', x: 300, y: 560, w: 150, h: 170, cover: '左面', color: '#4a90d9', under: { t: 'views', cubes: SHAPE_A, dir: 'left', label: '从左面看' } },
        { kind: 'flap', id: 'f-top', x: 460, y: 560, w: 150, h: 170, cover: '上面', color: '#5bb36a', under: { t: 'views', cubes: SHAPE_A, dir: 'top', label: '从上面看' } },
        { kind: 'blocks', id: 'shape', x: 900, y: 470, size: 72, cubes: SHAPE_A, color: '#f5a742', hidden: true },
        { kind: 'sign', x: 1110, y: 740, text: '前面', w: 90 },
        { kind: 'stand', id: 'ming2', asset: 'person.kid-blue', x: 700, y: 700, w: 52, label: '小明', hidden: true },
      ],
      view: { pitch: 50, yaw: -28, pivot: [900, 470], zoom: 1.2 },
      free: { yaw: [-200, 200], pitch: [0, 84] },
      steps: [
        {
          say: '放学了，小明用小正方体搭了一个造型。',
          acts: [
            { op: 'move', id: 'ming2', to: [640, 790], ms: 0 },
            { op: 'show', id: 'ming2' },
            { op: 'move', id: 'ming2', to: [700, 700], ms: 1200, walk: true },
            { op: 'show', id: 'shape' },
          ],
        },
        { say: '小明说：猜猜我用了几块小正方体？', who: 'ming2', acts: [{ op: 'hop', id: 'ming2' }] },
        {
          say: '数一数，一共用了几个小正方体？',
          focus: ['shape'],
          ask: {
            q: '一共用了几个小正方体？',
            options: [{ text: '4 个' }, { text: '5 个' }, { text: '6 个' }],
            answer: 1,
            explain: '是 5 个。后面还藏着一个，把书转过来就能看到。',
          },
        },
        {
          say: '先猜一猜：从前面看是什么形状？然后掀开左边红色的翻盖看答案。',
          focus: ['f-front'],
          task: { type: 'open', id: 'f-front', hint: '点一下红色的“前面”翻盖，掀开看看' },
        },
        {
          say: '下面一排三个，上面左边一个。把书转到正前方，自己看一看对不对。',
          task: { type: 'view', dir: 'front', hint: '按住书往下拖，从正前方看' },
        },
        {
          say: '再从左面看。把书转过来，站到左边。',
          task: { type: 'view', dir: 'left', hint: '按住书往左拖，从左边看' },
        },
        {
          say: '左面看到的是：下面两个，上面右边一个。为什么上面的方块在右边？因为站在左边看，物体的前面在你的右手边。',
          acts: [{ id: 'f-left', op: 'open' }],
          focus: ['f-left'],
        },
        {
          say: '最后从上面往下看。',
          task: { type: 'view', dir: 'top', hint: '按住书往上推，从上往下看' },
        },
        {
          say: '从上面看，能看到每个方块的顶面：前面一排三个，后面右边藏着的那一个也看到了。',
          acts: [{ id: 'f-top', op: 'open' }],
          focus: ['f-top'],
        },
      ],
    },
    {
      title: '反过来想',
      left: {
        prints: [
          { t: 'title', text: '谁对得上？', sub: '拉动拉条，换一换右边的形状' },
          { t: 'views', cubes: TARGET, dir: 'front', label: '从前面看是这样的', cell: 40 },
          { t: 'views', cubes: TARGET, dir: 'top', label: '从上面看是这样的', cell: 40 },
        ],
      },
      right: { bg: '#fbefe6' },
      items: [
        { kind: 'blocks', id: 'pick', x: 900, y: 420, size: 72, cubes: WRONG_TOP, variants: [WRONG_TOP, TARGET, WRONG_FRONT], color: '#8e6cc9' },
        { kind: 'pull', id: 'tab', x: 900, y: 690, len: 360, stops: ['①', '②', '③'], drives: 'pick' },
      ],
      view: { pitch: 46, yaw: -30, pivot: [900, 470], zoom: 1.1 },
      free: { yaw: [-200, 200], pitch: [0, 84] },
      steps: [
        { say: '左边印着从前面看、从上面看的样子。哪一个形状能同时对上这两幅图？拉动拉条换一换。', focus: ['tab'] },
        { say: '一个一个试，转过来看看。', task: { type: 'set', id: 'tab', value: 1, hint: '拉动拉条，找到两幅图都对得上的那一个' } },
        {
          say: '就是第二个！从前面看，下面两个、上面右边一个；从上面看，后面右边还有一个。两幅图都对上了。',
          view: 'top',
          focus: ['pick'],
        },
        { say: '只看一个方向，有时候猜不出物体的样子；多从几个方向看，就能知道它到底长什么样。', view: { pitch: 46, yaw: -30, pivot: [900, 470], zoom: 1.1 } },
      ],
    },
  ],
  homework: [
    {
      type: 'choice',
      stem: '站在校车的正后方，看到的是什么？',
      options: ['车头的大玻璃和车灯', '车尾的两扇后窗和尾灯', '一排车窗和车门'],
      answer: 1,
      explain: '从后面看，看到的是车尾。',
    },
    { type: 'judge', stem: '站在物体的左边看，物体的前面在你的右手边。', answer: 1, explain: '对。面朝物体站在左边，物体的前面在右手边。' },
    { type: 'judge', stem: '一个形状从前面看是一排 3 个方块，那它一定只用了 3 个小正方体。', answer: 0, explain: '不一定，后面可能还藏着方块，要换个方向看。' },
    {
      type: 'choice',
      stem: '前面一排 3 个小正方体，最左边上面再放 1 个。从前面看是哪一幅？',
      options: ['A', 'B', 'C'],
      views: [
        { cubes: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 0, 1]], dir: 'front' },
        { cubes: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 0, 1]], dir: 'front' },
        { cubes: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], dir: 'front' },
      ],
      answer: 0,
      explain: '上面那个方块在最左边，所以是 A。',
    },
  ],
};

/** 有立体书脚本的课：先按课名对样课，以后从后端取 */
export function findPopLesson(subject: string, title: string): PopLesson | null {
  if (subject === 'math' && title.includes('观察物体')) return observeLesson;
  return null;
}
