import type { PopLesson } from '../types';

/**
 * 样课：数学《观察物体》（手写的样板；以后每一课的脚本由大模型按同样的格式写，见 book/types.ts）。
 * 2026-12-07 改成图画书（layout: 'picture'）：
 *   每跨页一幅整图，讲的话印在左页底下、要做的事印在右页底下，和朗读同步；
 *   一课是一个连着的故事《三张照片》，翻一页故事往前走一步：
 *     ① 校车来了：小红、小明拍的校车不一样 → 走到他们的位置看 → 得到「三张校车照片」
 *     ② 小明的秘密造型：数方块、拍三面 → 得到「秘密造型的照片」→ 小猫把造型撞倒了
 *     ③ 照着照片搭回去：用书包里的两张照片，从三种搭法里找对的 → 得到「小小观察家」
 *   选错、拉错都演出后果（把书转过去让孩子自己看到为什么不对），不只说“错了”。
 */

// 第二页小明的造型：5 个小正方体（后面藏着 1 个，要转过来才看得到）
const SHAPE = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
  [0, 0, 1],
  [2, -1, 0],
];
// 第三页搭回去的三种样子：只有 ③ 和前面、上面两张照片都对得上
/** 前面对得上，上面不对：后面那块没搭 */
const NO_BACK = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
  [0, 0, 1],
];
/** 从前面看漏了上面那块（第二章选形状图的错项） */
const NO_TOP = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
];
/** 上面对得上，前面不对：上面那块搭到右边去了 */
const TOP_RIGHT = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
  [2, 0, 1],
  [2, -1, 0],
];

/** 每页摆正时整本书都看得到（字印在书页底下），转着看时对准右页的东西 */
const HOME = { pitch: 34, yaw: 0, pivot: [600, 460] as [number, number] };
const FREE = { yaw: [-200, 200] as [number, number], pitch: [0, 84] as [number, number] };
/** 斜着从右后方往下看小明的造型：5 块都看得到（后面藏着的那块在最近处） */
const SLANT = { pitch: 55, yaw: 145, pivot: [900, 440] as [number, number], zoom: 1.2 };

export const observeLesson: PopLesson = {
  key: 'sample:observe',
  subject: 'math',
  title: '观察物体',
  goal: '知道从不同位置观察同一个物体，看到的形状可能不同；能说出从前面、左面、上面看到的形状。',
  layout: 'picture',
  spreads: [
    // ---------------------------------------------------------------- ① 校车来了
    {
      title: '三张校车照片',
      art: 'art:校园早晨',
      left: { prints: [{ t: 'title', text: '三张校车照片', sub: '观察物体 · 第一章' }] },
      right: {},
      items: [
        { kind: 'stand', asset: 'nature.tree', x: 700, y: 250, w: 110 },
        { kind: 'stand', asset: 'nature.bush', x: 1120, y: 300, w: 110 },
        { kind: 'stand', asset: 'nature.cloud', x: 1050, y: 150, w: 120, lift: 160 },
        { kind: 'wheel', id: 'wheel', x: 900, y: 450, r: 130, drives: 'bus', color: '#c98a55' },
        { kind: 'box', id: 'bus', x: 900, y: 450, w: 96, d: 190, h: 80, hidden: true, faces: { front: 'math.bus-front', back: 'math.bus-back', left: 'math.bus-side', right: 'math.bus-side', top: 'math.bus-top' } },
        { kind: 'stand', id: 'red', asset: 'person.kid-red', x: 960, y: 640, w: 52, label: '小红', hidden: true },
        { kind: 'stand', id: 'ming', asset: 'person.kid-blue', x: 700, y: 470, w: 52, label: '小明', hidden: true },
        { kind: 'stand', id: 'bird', asset: 'emoji:🐦', x: 1090, y: 360, w: 62, lift: 200, label: '啾啾', hidden: true },
      ],
      view: HOME,
      lookAt: { pivot: [880, 450], zoom: 1.05 },
      free: FREE,
      steps: [
        {
          say: '星期一早上，学校来了一辆新校车，稳稳地停在大转盘上。',
          acts: [
            { op: 'move', id: 'bus', to: [900, 120], ms: 0 },
            { op: 'show', id: 'bus' },
            { op: 'move', id: 'bus', to: [900, 450], ms: 2200 },
          ],
        },
        { say: '老师说：大家给新校车拍张照片，贴到班级墙上吧！', focus: ['bus'] },
        {
          say: '小红跑到校车的正前方，咔嚓，拍了一张。',
          acts: [
            { op: 'move', id: 'red', to: [1100, 780], ms: 0 },
            { op: 'show', id: 'red' },
            { op: 'move', id: 'red', to: [960, 640], ms: 1500, walk: true },
          ],
        },
        {
          say: '小明跑到校车的左边，咔嚓，也拍了一张。',
          acts: [
            { op: 'move', id: 'ming', to: [640, 640], ms: 0 },
            { op: 'show', id: 'ming' },
            { op: 'move', id: 'ming', to: [700, 470], ms: 1500, walk: true },
          ],
        },
        { say: '小红说：我拍的校车，有大玻璃和两个圆圆的车灯！', who: 'red', acts: [{ op: 'hop', id: 'red' }] },
        { say: '小明说：不对！我拍的是一排车窗，还有车门！', who: 'ming', acts: [{ op: 'hop', id: 'ming' }] },
        { say: '同一辆车，照片怎么不一样？我们走到他们的位置看一看。', focus: ['bus'] },
        { say: '先走到小红那里，从前面看。', focus: ['red'], task: { type: 'view', dir: 'front', hint: '点上面的「从前面看」' } },
        {
          say: '小红拍到的是哪一张？',
          ask: {
            q: '小红从前面拍，拍到的是哪一张？',
            options: [{ asset: 'math.bus-front' }, { asset: 'math.bus-side' }, { asset: 'math.bus-top' }],
            answer: 0,
            explain: '从前面看，只看得到车头。小红没说错！',
            wrong: [null, { say: '这一张有一排车窗，要站到旁边才拍得到。', acts: [{ op: 'view', view: 'left' }] }, { say: '这一张是车顶，要飞到天上才拍得到。', acts: [{ op: 'view', view: 'top' }] }],
          },
        },
        { say: '再走到小明那里。把书转过来，从左面看。', focus: ['ming'], task: { type: 'view', dir: 'left', hint: '点上面的「从左面看」' } },
        {
          say: '小明拍到的是哪一张？',
          ask: {
            q: '小明从左面拍，拍到的是哪一张？',
            options: [{ asset: 'math.bus-back' }, { asset: 'math.bus-side' }, { asset: 'math.bus-front' }],
            answer: 1,
            explain: '从左面看，看到一排车窗和车门。小明也没说错！',
            wrong: [{ say: '这是车尾，要站到车后面才看得到。', acts: [{ op: 'view', view: 'back' }] }, null, { say: '这是车头，那是小红站的地方。', acts: [{ op: 'view', view: 'front' }] }],
          },
        },
        { say: '这时，小鸟啾啾飞来了：我在天上也拍了一张！', who: 'bird', acts: [{ op: 'show', id: 'bird' }, { op: 'hop', id: 'bird' }] },
        { say: '我们也飞上去，从上面往下看。', focus: ['bird'], task: { type: 'view', dir: 'top', hint: '点上面的「从上面看」' } },
        // 2026-12-21 验收 S6：第一章减到 2 道题，啾啾这里只讲不问
        { say: '从上面看，只看得到长长的车顶。这就是啾啾拍的照片。', who: 'bird', acts: [{ op: 'hop', id: 'bird' }] },
        { say: '小红说：我还想拍车尾！', who: 'red', view: HOME, acts: [{ op: 'hop', id: 'red' }] },
        { say: '小红不用走过去，转一转转盘，让车尾对着她就行。', focus: ['wheel'], task: { type: 'set', id: 'wheel', value: 180, hint: '按住转盘，转半圈' } },
        {
          say: '车尾转过来了！原来大家都没说错：从不同的位置看，看到的样子可能不一样。',
          focus: ['bus'],
          acts: [{ op: 'hop', id: 'red' }, { op: 'hop', id: 'ming' }],
        },
        { say: '三张照片贴上了墙，我们也收好一套。', acts: [{ op: 'gain', emoji: '📷', name: '三张校车照片' }] },
        { say: '小明眨眨眼：放学后，我也要考考你们！翻到下一页看看。', who: 'ming', acts: [{ op: 'hop', id: 'ming' }] },
      ],
    },
    // ---------------------------------------------------------------- ② 小明的秘密造型
    {
      title: '小明的秘密造型',
      art: 'art:小明的房间',
      left: { prints: [{ t: 'title', text: '小明的秘密造型', sub: '观察物体 · 第二章' }] },
      right: {},
      items: [
        { kind: 'flap', id: 'f-front', x: 150, y: 480, w: 140, h: 170, cover: '前面', color: '#e0775a', under: { t: 'views', cubes: SHAPE, dir: 'front', label: '从前面看' } },
        { kind: 'flap', id: 'f-left', x: 300, y: 480, w: 140, h: 170, cover: '左面', color: '#4a90d9', under: { t: 'views', cubes: SHAPE, dir: 'left', label: '从左面看' } },
        { kind: 'flap', id: 'f-top', x: 450, y: 480, w: 140, h: 170, cover: '上面', color: '#5bb36a', under: { t: 'views', cubes: SHAPE, dir: 'top', label: '从上面看' } },
        { kind: 'blocks', id: 'shape', x: 900, y: 440, size: 72, cubes: SHAPE, color: '#f5a742', hidden: true },
        { kind: 'sign', x: 1100, y: 620, text: '前面', w: 90 },
        { kind: 'stand', id: 'ming2', asset: 'person.kid-blue', x: 700, y: 600, w: 52, label: '小明', hidden: true },
        { kind: 'stand', id: 'cat', asset: 'emoji:🐱', x: 1150, y: 560, w: 66, hidden: true },
      ],
      view: HOME,
      lookAt: { pivot: [900, 440], zoom: 1.2 },
      free: FREE,
      steps: [
        {
          say: '放学了，小明在房间里，用小正方体搭了一个秘密造型。',
          acts: [
            { op: 'move', id: 'ming2', to: [640, 690], ms: 0 },
            { op: 'show', id: 'ming2' },
            { op: 'move', id: 'ming2', to: [700, 600], ms: 1200, walk: true },
            { op: 'show', id: 'shape' },
          ],
        },
        { say: '小明说：猜猜我用了几块小正方体？', who: 'ming2', acts: [{ op: 'hop', id: 'ming2' }] },
        {
          say: '数一数，一共用了几块？',
          focus: ['shape'],
          ask: {
            q: '一共用了几个小正方体？',
            options: [{ text: '4 个' }, { text: '5 个' }, { text: '6 个' }],
            answer: 1,
            explain: '是 5 个，后面还藏着一块。',
            wrong: [
              { say: '斜着转到后面看看，后面还藏着一块哦！', acts: [{ op: 'view', view: SLANT }] },
              null,
              { say: '斜着看，一块一块数一数，没有 6 块那么多哦。', acts: [{ op: 'view', view: SLANT }] },
            ],
          },
        },
        { say: '小红拿来相机，要给造型拍三张照片：前面、左面、上面。' },
        // 2026-12-21 验收 S6：前面、左面让孩子自己认形状图，再掀翻盖对答案
        { say: '先转到前面，看一看。', task: { type: 'view', dir: 'front', hint: '点上面的「从前面看」' } },
        {
          say: '从前面看到的是哪一幅？',
          ask: {
            q: '从前面看到的是哪一幅？',
            options: [{ views: { cubes: TOP_RIGHT, dir: 'front' } }, { views: { cubes: SHAPE, dir: 'front' } }, { views: { cubes: NO_TOP, dir: 'front' } }],
            answer: 1,
            explain: '下面三块，上面左边一块。',
            wrong: [{ say: '上面那块在左边，再看看。', acts: [{ op: 'view', view: 'front' }] }, null, { say: '上面还有一块哦，再看看。', acts: [{ op: 'view', view: 'front' }] }],
          },
        },
        { say: '掀开红色的「前面」翻盖，对一对答案。', focus: ['f-front'], task: { type: 'open', id: 'f-front', hint: '掀开红色的「前面」' } },
        { say: '再转到左面看。', task: { type: 'view', dir: 'left', hint: '点上面的「从左面看」' } },
        {
          say: '从左面看到的是哪一幅？',
          ask: {
            q: '从左面看到的是哪一幅？',
            options: [{ views: { cubes: SHAPE, dir: 'left' } }, { views: { cubes: SHAPE, dir: 'right' } }],
            answer: 0,
            explain: '下面两块，上面右边一块。站在左面看，造型的前面在你的右手边，所以上面那块在右边。',
            wrong: [null, { say: '站在左面看，造型的前面在你的右手边，所以上面那块在右边。', acts: [{ op: 'view', view: 'left' }] }],
          },
        },
        { say: '掀开蓝色的「左面」翻盖，对一对。', focus: ['f-left'], task: { type: 'open', id: 'f-left', hint: '掀开蓝色的「左面」' } },
        { say: '最后从上面看。', task: { type: 'view', dir: 'top', hint: '点上面的「从上面看」' } },
        { say: '从上面看：前面一排三块，后面右边还藏着一块。', acts: [{ id: 'f-top', op: 'open' }], focus: ['f-top'] },
        { say: '三张照片拍好了，收进书包。', view: HOME, acts: [{ op: 'gain', emoji: '🖼️', name: '秘密造型的照片' }] },
        {
          say: '哗啦！小猫跳过来，把造型撞倒了！',
          acts: [{ op: 'show', id: 'cat' }, { op: 'move', id: 'cat', to: [990, 480], ms: 600 }, { op: 'hide', id: 'shape' }, { op: 'hop', id: 'cat' }],
        },
        { say: '小明急得快哭了：明天还要拿给老师看呢！', who: 'ming2', acts: [{ op: 'hop', id: 'ming2' }] },
        { say: '别急，我们有照片！翻到下一页，照着照片把它搭回去。' },
      ],
    },
    // ---------------------------------------------------------------- ③ 照着照片搭回去
    {
      title: '照着照片搭回去',
      art: 'art:小明的房间傍晚',
      left: {
        prints: [
          { t: 'title', text: '照着照片搭回去', sub: '观察物体 · 第三章' },
          { t: 'views', cubes: SHAPE, dir: 'front', label: '照片：从前面拍', cell: 36 },
          { t: 'views', cubes: SHAPE, dir: 'top', label: '照片：从上面拍', cell: 36 },
        ],
      },
      right: {},
      items: [
        { kind: 'blocks', id: 'pick', x: 900, y: 420, size: 72, cubes: NO_BACK, variants: [NO_BACK, TOP_RIGHT, SHAPE], color: '#8e6cc9' },
        { kind: 'pull', id: 'tab', x: 900, y: 630, len: 360, stops: ['①', '②', '③'], drives: 'pick', color: '#c98a55' },
        { kind: 'stand', id: 'ming3', asset: 'person.kid-blue', x: 680, y: 560, w: 52, label: '小明', hidden: true },
        { kind: 'stand', id: 'cat2', asset: 'emoji:🐱', x: 1140, y: 340, w: 60 },
      ],
      view: HOME,
      lookAt: { pivot: [900, 420], zoom: 1.15 },
      free: FREE,
      steps: [
        {
          say: '天快黑了，台灯亮了。小明试着搭回去，搭出了三种样子。',
          acts: [
            { op: 'move', id: 'ming3', to: [620, 680], ms: 0 },
            { op: 'show', id: 'ming3' },
            { op: 'move', id: 'ming3', to: [680, 560], ms: 1200, walk: true },
          ],
        },
        { say: '左边是书包里的两张照片。哪一种和两张照片都对得上？', focus: ['pick'] },
        {
          say: '拉动拉条，一个一个试，转过来看看。',
          focus: ['tab'],
          task: {
            type: 'set',
            id: 'tab',
            value: 2,
            hint: '拉动拉条，找到和两张照片都对得上的',
            wrong: { 0: '从上面看，后面右边少了一块，和上面那张照片对不上。', 1: '从前面看，上面那块跑到右边了，和前面那张照片对不上。' },
          },
        },
        { say: '就是第三个！转到上面，看看后面右边那块在不在。', focus: ['pick'], task: { type: 'view', dir: 'top', hint: '转到上面，看看后面右边那块在不在' } },
        { say: '后面右边那块也在！再转到前面，看看上面那块在哪边。', focus: ['pick'], task: { type: 'view', dir: 'front', hint: '转到前面，看看上面那块在哪边' } },
        { say: '上面那块在左边。两张照片都对上了！', focus: ['pick'] },
        { say: '只看一张照片，有时候猜不出它的样子；多从几个方向看，就能把它搭对。', view: HOME },
        { say: '小明开心地跳起来：谢谢你，小小观察家！', who: 'ming3', acts: [{ op: 'hop', id: 'ming3' }, { op: 'gain', emoji: '🏅', name: '小小观察家' }] },
      ],
    },
  ],
  homework: [
    {
      type: 'choice',
      stem: '站在校车的正后方，看到的是什么？',
      options: ['车头', '车尾', '侧面'],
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

/** 有立体书脚本的课：先按课名对样课，以后从后端取。《观察物体》样课只给人教版四年级下册（2026-12-21 S8：二上到五下都有“观察物体”，内容对不上）；不知道是哪本书时不给 */
export function findPopLesson(subject: string, title: string, book?: { grade: number; term: number }): PopLesson | null {
  if (subject === 'math' && title.includes('观察物体') && book?.grade === 4 && book.term === 2) return observeLesson;
  return null;
}
