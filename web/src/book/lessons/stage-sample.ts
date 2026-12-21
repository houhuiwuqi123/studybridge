import { schoolyard as SC } from '../stage/scenes/schoolyard';
import { spot } from '../stage/scenes/types';
import type { PopItem, PopLesson } from '../types';

/**
 * 3D 舞台样课《我是中国人》（2026-12-09，#/sample?stage=1）：统编版一年级语文开篇，故事放在校园操场上。
 * 内容取自后台生成的草稿（course_story #8，原来在天安门广场），换到已经做好的校园场景：升国旗、56 个民族、读出自豪。
 * 人物和东西的位置用场景的地点名写（spot），镜头用场景的镜头名（place）。
 */
const at = (name: string, dx = 0, dz = 0) => {
  const [x, y] = spot(SC, name, dx, dz);
  return { x, y };
};
const kid = (id: string, asset: string, label: string, p: { x: number; y: number }, hidden = false): PopItem => ({ kind: 'stand', id, asset, label, w: 60, ...p, hidden: hidden || undefined });
const KIDS = (where: string, spread = 2.6): PopItem[] => [
  kid('xiaoming', 'kid.xiaoming', '小明', at(where, -spread)),
  kid('xiaohong', 'kid.xiaohong', '小红', at(where, 0, 0.4)),
  kid('xiaoxing', 'kid.xiaoxing', '小星', at(where, spread, 0.2)),
];
const emoji = (id: string, e: string, label: string, p: { x: number; y: number }, hidden = true): PopItem => ({ kind: 'stand', id, asset: `emoji:${e}`, label, w: 70, ...p, hidden: hidden || undefined });

/** 六个民族的小朋友（整张人物纸卡，stage/figures.ts）：站成一排弧形 */
const NATIONS: [string, string][] = [
  ['person.han', '汉族'],
  ['person.mongol', '蒙古族'],
  ['person.zang', '藏族'],
  ['person.uyghur', '维吾尔族'],
  ['person.miao', '苗族'],
  ['person.zhuang', '壮族'],
];
const figure = (id: string, asset: string, label: string, p: { x: number; y: number }): PopItem => ({ kind: 'stand', id, asset, label, w: 90, ...p, hidden: true });

export const stageSampleLesson: PopLesson = {
  key: 'stage-sample:wo-shi-zhongguoren',
  subject: 'chinese',
  title: '我是中国人',
  goal: '认识五星红旗，知道我国有 56 个民族，能自豪地朗读“我是中国人”。',
  stage: 'schoolyard',
  spreads: [
    {
      title: '操场上升国旗',
      place: '全景',
      left: {},
      right: {},
      items: KIDS('操场中间'),
      steps: [
        { who: 'xiaoming', say: '今天是星期一，我们要在操场上升国旗啦！', acts: [{ op: 'move', id: 'xiaoming', to: [at('升旗台前', -2.6).x, at('升旗台前', -2.6).y], ms: 1800, walk: true }] },
        // 2026-12-21 验收 S6：先让孩子自己找到国旗，再由小红说出它的名字（找一找只找国旗）
        {
          say: '升国旗，先要找到国旗。国旗在哪里？帮小星在画面里点一点。',
          task: {
            type: 'find',
            hint: '找一找，点一点',
            who: 'xiaoxing',
            things: Object.entries(SC.props).map(([id, word]) => ({ id, word })),
            asks: ['place.flag'],
          },
        },
        {
          who: 'xiaohong',
          say: '看，旗杆上飘着的就是五星红旗。',
          focus: ['place.flag'],
          acts: [
            { op: 'move', id: 'xiaohong', to: [at('升旗台前', 0, 0.4).x, at('升旗台前', 0, 0.4).y], ms: 1600, walk: true },
            { op: 'move', id: 'xiaoxing', to: [at('升旗台前', 2.6, 0.2).x, at('升旗台前', 2.6, 0.2).y], ms: 1400, walk: true },
          ],
        },
        {
          say: '升国旗的时候，我们应该怎么做？',
          ask: {
            q: '升国旗的时候，我们应该怎么做？',
            options: [
              { asset: 'emoji:🧍', text: '立正站好，看着国旗' },
              { asset: 'emoji:🏃', text: '跑来跑去' },
              { asset: 'emoji:📢', text: '大声说话' },
            ],
            answer: 0,
            // 一年级新生还不是少先队员，行注目礼（不是队礼）
            explain: '升国旗时要立正站好，眼睛看着国旗，这叫注目礼。',
            wrong: [null, { say: '升国旗的时候可不能跑来跑去哦。' }, { say: '升国旗的时候要安安静静的。' }],
          },
        },
        { say: '得到一面小红旗，放进书包！', acts: [{ op: 'gain', emoji: '🚩', name: '一面小红旗' }] },
      ],
    },
    {
      title: '五十六个民族是一家',
      place: '操场',
      left: {},
      right: {},
      items: [...KIDS('操场中间', 2.4), ...NATIONS.map(([k, name], i) => figure(`n${i}`, k, `${name}小朋友`, at('操场中间', (i - 2.5) * 2.0, -3.6 - Math.abs(i - 2.5) * 0.3))),
        { kind: 'flap', id: 'card56', ...at('操场中间', 4.5, 0.5), w: 105, h: 85, cover: '猜一猜', color: '#f6c453', under: { t: 'title', text: '56 个民族', sub: '是一家' } },
      ],
      steps: [
        { who: 'xiaoming', say: '咦，来了好多小朋友，衣服真漂亮，都不一样！', acts: NATIONS.map((_, i) => ({ op: 'show' as const, id: `n${i}` })) },
        { who: 'xiaohong', say: '他们和我们一样，都是中国人，只是民族不一样。', acts: [{ op: 'hop', id: 'n1' }] },
        { who: 'xiaoxing', say: '我国一共有多少个民族呢？答案藏在这张卡片里。', acts: [{ op: 'hop', id: 'card56' }] },
        { say: '点一点卡片，打开看看。', task: { type: 'open', id: 'card56', hint: '打开卡片' } },
        { who: 'xiaoxing', say: '五十六个民族，就像一个大家庭。', acts: [{ op: 'hop', id: 'n3' }, { op: 'hop', id: 'n5' }] },
        { say: '点一点藏族小朋友，听听他说什么。', task: { type: 'tap', id: 'n2', hint: '点一点藏族小朋友' } },
        { who: 'n2', say: '扎西德勒！我是藏族小朋友，我也是中国人！', acts: [{ op: 'hop', id: 'n2' }] },
        {
          say: '我国有多少个民族？',
          ask: {
            q: '我国有多少个民族？',
            options: [{ text: '6 个' }, { text: '56 个' }, { text: '50 个' }],
            answer: 1,
            explain: '我国有 56 个民族，大家都是中国人。',
            wrong: [{ say: '6 个太少啦，打开卡片再看看。' }, null, { say: '差一点点，再看看卡片上的数。' }],
          },
        },
        { say: '得到一张民族团结卡！', acts: [{ op: 'gain', emoji: '👫', name: '民族团结卡' }] },
      ],
    },
    {
      title: '我是中国人',
      place: '升旗台',
      left: {},
      right: {},
      items: [...KIDS('升旗台前', 2.4), emoji('speaker', '🔊', '小喇叭', at('花坛边', -1.0, -2.0), false)],
      steps: [
        { who: 'xiaoming', say: '我——是——中——国——人。' },
        { who: 'xiaohong', say: '别拖长音，要连起来读，读出高兴的语气！', focus: ['speaker'] },
        { say: '点一点小喇叭，听小星怎么读。', task: { type: 'tap', id: 'speaker', hint: '点一点小喇叭' } },
        { who: 'xiaoxing', say: '我是中国人！', acts: [{ op: 'hop', id: 'xiaoxing' }] },
        {
          say: '哪种读法读出了自豪？',
          ask: {
            q: '哪种读法读出了自豪？',
            options: [
              { asset: 'emoji:🐢', text: '慢慢拖长音' },
              { asset: 'emoji:🎉', text: '高兴地齐读' },
              { asset: 'emoji:🤫', text: '很小声地读' },
            ],
            answer: 1,
            explain: '高高兴兴、连起来读，才读得出自豪。',
            wrong: [{ say: '慢慢拖长音，听起来没精神哦。' }, null, { say: '太小声啦，别人听不见我们的自豪。' }],
          },
        },
        // 孩子自己读一次（不用语音识别，先给孩子一个开口的机会）
        { who: 'xiaoxing', say: '轮到你啦！高高兴兴地大声说：我是中国人！说完点一点小喇叭。', task: { type: 'tap', id: 'speaker', hint: '说完点一点小喇叭' } },
        { who: 'xiaoxing', say: '读得真响亮！', acts: [{ op: 'hop', id: 'speaker' }] },
        {
          say: '我们一起大声说：我是中国人！',
          acts: [
            { op: 'hop', id: 'xiaoming' },
            { op: 'hop', id: 'xiaohong' },
            { op: 'hop', id: 'xiaoxing' },
          ],
        },
        { say: '奖励一枚“小小中国人”徽章，你真棒！', acts: [{ op: 'gain', emoji: '🏅', name: '小小中国人' }] },
      ],
    },
  ],
  homework: [
    { type: 'judge', stem: '我们的国旗是五星红旗。', answer: 1, explain: '对，我们的国旗是五星红旗。' },
    { type: 'judge', stem: '升国旗时可以跑来跑去、大声说话。', answer: 0, explain: '升国旗时要立正站好，眼睛看着国旗。' },
    { type: 'judge', stem: '朗读“我是中国人”要读出自豪、高兴的语气。', answer: 1, explain: '对，要读出感情。' },
  ],
};
