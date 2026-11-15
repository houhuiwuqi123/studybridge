/**
 * 演示视频：B 站来源没有填 BV 号（演示时播放器显示占位并可“快进看完”），上传来源没有真实文件。
 * 在「视频管理」里粘贴 B 站链接或上传本地视频后就能真实播放（上传的文件只保存在当前页面，刷新后失效）。
 */
import type { Question, QuestionType } from '@/api/practice';
import type { Video, VideoSetting, VideoWatch } from '@/api/video';
import { addDays, ymd } from '@/utils/study';
import { nextQuestionId } from './questions';

const now = () => Math.floor(Date.now() / 1000);
const T0 = now() - 86400 * 30;

type Seed = Partial<Video> & Pick<Video, 'title' | 'cover' | 'subject' | 'duration'>;
const SEEDS: Seed[] = [
  {
    title: 'Short a：cat 和 hat',
    cover: '🐱',
    summary: '短元音 a 的发音，跟着小猫一起读 cat、hat、bat、map',
    subject: 'english',
    series: '自然拼读入门',
    episode: 1,
    duration: 245,
    grade_min: 2,
    grade_max: 4,
    words: [
      { word: 'cat', meaning: '猫', emoji: '🐱' },
      { word: 'hat', meaning: '帽子', emoji: '👒' },
      { word: 'bat', meaning: '蝙蝠；球拍', emoji: '🦇' },
      { word: 'map', meaning: '地图', emoji: '🗺️' },
    ],
    sentences: [
      { text: 'The cat has a hat.', meaning: '小猫有一顶帽子。', at: 62 },
      { text: 'Look at the map.', meaning: '看这张地图。', at: 150 },
    ],
  },
  {
    title: 'Short e：red 和 bed',
    cover: '🛏️',
    summary: '短元音 e 的发音：red、bed、pen、ten',
    subject: 'english',
    series: '自然拼读入门',
    episode: 2,
    duration: 232,
    grade_min: 2,
    grade_max: 4,
    words: [
      { word: 'red', meaning: '红色', emoji: '🟥' },
      { word: 'bed', meaning: '床', emoji: '🛏️' },
      { word: 'pen', meaning: '钢笔', emoji: '🖊️' },
      { word: 'ten', meaning: '十', emoji: '🔟' },
    ],
    sentences: [
      { text: 'I have a red pen.', meaning: '我有一支红色的钢笔。', at: 70 },
      { text: 'Ten hens on the bed.', meaning: '床上有十只母鸡。', at: 160 },
    ],
  },
  {
    title: 'Short i：big pig',
    cover: '🐷',
    summary: '短元音 i 的发音：pig、big、six、sit',
    subject: 'english',
    series: '自然拼读入门',
    episode: 3,
    duration: 251,
    grade_min: 2,
    grade_max: 4,
    words: [
      { word: 'pig', meaning: '猪', emoji: '🐷' },
      { word: 'big', meaning: '大的', emoji: '🐘' },
      { word: 'six', meaning: '六', emoji: '6️⃣' },
      { word: 'fish', meaning: '鱼', emoji: '🐟' },
    ],
    sentences: [
      { text: 'The pig is big.', meaning: '这头猪很大。', at: 55 },
      { text: 'I see six fish.', meaning: '我看见六条鱼。', at: 140 },
    ],
  },
  {
    title: 'Short o：dog in a box',
    cover: '🐶',
    summary: '短元音 o 的发音：dog、box、fox、hot',
    subject: 'english',
    series: '自然拼读入门',
    episode: 4,
    duration: 238,
    grade_min: 2,
    grade_max: 4,
    words: [
      { word: 'dog', meaning: '狗', emoji: '🐶' },
      { word: 'box', meaning: '盒子', emoji: '📦' },
      { word: 'fox', meaning: '狐狸', emoji: '🦊' },
      { word: 'hot', meaning: '热的', emoji: '🔥' },
    ],
    sentences: [
      { text: 'The dog is in the box.', meaning: '小狗在盒子里。', at: 48 },
      { text: 'The fox is hot.', meaning: '狐狸很热。', at: 132 },
    ],
  },
  {
    title: 'Hello! 认识新朋友',
    cover: '👋',
    summary: '用 Hello、I’m…、Goodbye 打招呼和告别',
    subject: 'english',
    series: '英语启蒙小剧场',
    episode: 1,
    duration: 312,
    grade_min: 3,
    grade_max: 3,
    words: [
      { word: 'hello', meaning: '你好', emoji: '👋' },
      { word: 'goodbye', meaning: '再见', emoji: '🙋' },
      { word: 'friend', meaning: '朋友', emoji: '🧒' },
      { word: 'name', meaning: '名字', emoji: '🏷️' },
    ],
    sentences: [
      { text: "Hello! I'm Mimi.", meaning: '你好！我是米米。', at: 30 },
      { text: "What's your name?", meaning: '你叫什么名字？', at: 95 },
      { text: 'Goodbye! See you.', meaning: '再见！回头见。', at: 270 },
    ],
  },
  {
    title: 'Colours 彩色的世界',
    cover: '🌈',
    summary: '红黄蓝绿，用 I see… 说出看到的颜色',
    subject: 'english',
    series: '英语启蒙小剧场',
    episode: 2,
    duration: 286,
    grade_min: 3,
    grade_max: 4,
    words: [
      { word: 'red', meaning: '红色', emoji: '🍎' },
      { word: 'yellow', meaning: '黄色', emoji: '🍌' },
      { word: 'blue', meaning: '蓝色', emoji: '🐳' },
      { word: 'green', meaning: '绿色', emoji: '🐸' },
    ],
    sentences: [
      { text: 'I see red.', meaning: '我看见了红色。', at: 40 },
      { text: 'The frog is green.', meaning: '青蛙是绿色的。', at: 180 },
    ],
  },
  {
    title: 'Animals 动物朋友',
    cover: '🐼',
    summary: '熊猫、老虎、猴子……用 It’s a… 介绍动物',
    subject: 'english',
    series: '英语启蒙小剧场',
    episode: 3,
    duration: 298,
    grade_min: 3,
    grade_max: 4,
    words: [
      { word: 'panda', meaning: '熊猫', emoji: '🐼' },
      { word: 'tiger', meaning: '老虎', emoji: '🐯' },
      { word: 'monkey', meaning: '猴子', emoji: '🐵' },
      { word: 'bird', meaning: '小鸟', emoji: '🐦' },
    ],
    sentences: [
      { text: "What's this? It's a panda.", meaning: '这是什么？是一只熊猫。', at: 58 },
      { text: 'The monkey can climb.', meaning: '猴子会爬树。', at: 210 },
    ],
  },
  {
    title: 'Numbers 1 到 10',
    cover: '🔢',
    summary: '一边数苹果一边学数字，最后唱数字歌',
    subject: 'english',
    series: '英语启蒙小剧场',
    episode: 4,
    duration: 265,
    grade_min: 2,
    grade_max: 3,
    source: 'upload',
    words: [
      { word: 'one', meaning: '一', emoji: '1️⃣' },
      { word: 'three', meaning: '三', emoji: '3️⃣' },
      { word: 'five', meaning: '五', emoji: '5️⃣' },
      { word: 'ten', meaning: '十', emoji: '🔟' },
    ],
    sentences: [
      { text: 'How many apples? Five!', meaning: '有几个苹果？五个！', at: 120 },
      { text: 'I can count to ten.', meaning: '我能数到十。', at: 230 },
    ],
  },
  {
    title: '天空为什么是蓝色的？',
    cover: '🌤️',
    summary: '阳光里藏着七种颜色，蓝光最容易被空气“弹”来弹去',
    subject: 'science',
    series: '身边的科学',
    episode: 1,
    duration: 360,
    grade_min: 2,
    grade_max: 6,
    sentences: [
      { text: '阳光看起来是白色的，其实是由七种颜色的光混合成的。', meaning: '', at: 45 },
      { text: '蓝光最容易被空气散射，所以天空看起来是蓝色的。', meaning: '', at: 200 },
    ],
  },
  {
    title: '古诗动画《咏鹅》',
    cover: '🦢',
    summary: '骆宾王七岁写的诗：白毛浮绿水，红掌拨清波',
    subject: 'chinese',
    series: '古诗动画',
    episode: 1,
    duration: 150,
    grade_min: 1,
    grade_max: 3,
    source: 'upload',
    sentences: [
      { text: '鹅，鹅，鹅，曲项向天歌。', meaning: '弯着脖子向天唱歌', at: 20 },
      { text: '白毛浮绿水，红掌拨清波。', meaning: '白色的羽毛浮在绿水上，红色的脚掌拨动清波', at: 60 },
    ],
  },
  {
    title: '分一分，认识几分之一',
    cover: '🍕',
    summary: '把一张饼平均分给小伙伴，每人得到几分之一？',
    subject: 'math',
    series: '',
    episode: 0,
    duration: 330,
    grade_min: 3,
    grade_max: 3,
    sentences: [{ text: '把一个物体平均分成两份，每份是它的二分之一，写作 1/2。', meaning: '', at: 90 }],
  },
];

export const videos: Video[] = SEEDS.map((s, i) => ({
  id: i + 1,
  cover_url: '',
  summary: '',
  source: 'bilibili',
  bvid: '',
  page: 1,
  file_url: '',
  file_name: '',
  file_size: 0,
  series: '',
  episode: 0,
  grade_min: 1,
  grade_max: 6,
  points: 5,
  words: [],
  sentences: [],
  status: 1,
  view_count: (i * 7) % 11,
  created_on: T0 + i * 3600,
  ...s,
  ...(s.source === 'upload' ? { file_name: `${s.title}.mp4`, file_size: s.duration * 180_000 } : {}),
}));

// ---------------------------------------------------------------- 按单词和句子出题（模拟 AI 出题）
const enSentence = (t: string) => /^[\x20-\x7e’]+$/.test(t);
const shuffle = <T>(arr: T[], seed: number) => arr.map((x, i) => ({ x, k: (i * 7919 + seed * 104729) % 997 })).sort((a, b) => a.k - b.k).map((o) => o.x);
const blank = (type: QuestionType, v: Video, extra: Partial<Question>): Question => ({
  id: 0,
  task_id: 0,
  video_id: v.id,
  type,
  stem: '',
  options: [],
  answer: [],
  explain: '',
  lang: 'en-US',
  phonetic: '',
  meaning: '',
  example: '',
  emoji: '',
  sort: 0,
  ...extra,
});

export function makeVideoQuestions(v: Video, types: QuestionType[] = ['word', 'listen', 'match', 'order'], count = 4, seed = v.id): Question[] {
  const out: Question[] = [];
  const words = v.words;
  const en = v.sentences.filter((s) => enSentence(s.text));
  const zh = v.sentences.filter((s) => !enSentence(s.text));
  const makers: Partial<Record<QuestionType, (i: number) => Question | null>> = {
    word: (i) => {
      const w = words[i % words.length];
      if (!w) return null;
      const ex = en.find((s) => s.text.toLowerCase().includes(w.word.toLowerCase()));
      return blank('word', v, { stem: w.word, meaning: w.meaning, emoji: w.emoji, example: ex?.text ?? '' });
    },
    listen: (i) => {
      if (words.length < 3) return null;
      const w = words[(i + 1) % words.length];
      const opts = shuffle(words.filter((x) => x.emoji).slice(0, 4), seed + i);
      const k = opts.findIndex((x) => x.word === w.word);
      if (k < 0) return null;
      return blank('listen', v, { stem: w.word, options: opts.map((x) => x.emoji), answer: [String(k)], meaning: `${w.word} ${w.meaning}` });
    },
    match: () => (words.length >= 3 ? blank('match', v, { stem: '把单词和图片连起来', options: words.slice(0, 4).map((w) => `${w.word}|${w.emoji || w.meaning}`) }) : null),
    order: (i) => {
      const s = en[i % (en.length || 1)];
      return s ? blank('order', v, { stem: '把单词排成视频里的句子', answer: [s.text], meaning: s.meaning }) : null;
    },
    dictation: (i) => {
      const w = words[(i + 2) % (words.length || 1)];
      return w ? blank('dictation', v, { stem: w.word, meaning: `${w.meaning} ${w.emoji}` }) : null;
    },
    read: (i) => {
      const s = (en.length ? en : zh)[i % ((en.length || zh.length) || 1)];
      return s ? blank('read', v, { stem: s.text, meaning: s.meaning, lang: enSentence(s.text) ? 'en-US' : 'zh-CN' }) : null;
    },
    choice: (i) => {
      if (words.length >= 3) {
        const w = words[i % words.length];
        const opts = shuffle(words.slice(0, 4).map((x) => x.meaning), seed + i);
        return blank('choice', v, { stem: `“${w.word}” 的意思是？`, options: opts, answer: [String(opts.indexOf(w.meaning))], lang: 'zh-CN', explain: `${w.word}：${w.meaning} ${w.emoji}` });
      }
      const s = zh[i % (zh.length || 1)];
      if (!s) return null;
      return blank('judge', v, { stem: `视频里说：${s.text}`, answer: ['1'], lang: 'zh-CN', explain: s.meaning || '这是视频里讲到的内容。' });
    },
  };
  for (let i = 0; out.length < count && i < count * 3; i++) {
    const type = types[i % types.length];
    const q = (makers[type] ?? makers.choice!)(Math.floor(i / types.length));
    if (q && !out.some((x) => x.type === q.type && x.stem === q.stem && x.answer[0] === q.answer[0])) out.push(q);
  }
  return out;
}

/** 视频的练习题与任务题目放在同一张表（task_id = 0，video_id 标明所属视频） */
export const videoQuestionSeeds = (): Question[] =>
  videos
    .filter((v) => v.words.length || v.sentences.length)
    .flatMap((v) => makeVideoQuestions(v, v.words.length ? ['listen', 'match', 'order'] : ['choice', 'read'], v.words.length ? 3 : 2).map((q, i) => ({ ...q, id: nextQuestionId(), sort: i })));

// ---------------------------------------------------------------- 观看设置与记录
export const videoSettings: VideoSetting[] = [
  { child_id: 1, daily_minutes: 30, rest_minutes: 15, rest_seconds: 20, sources: ['bilibili', 'upload'] },
  { child_id: 2, daily_minutes: 45, rest_minutes: 20, rest_seconds: 20, sources: ['bilibili', 'upload'] },
];

type Watch = Omit<VideoWatch, 'child_name' | 'video_title' | 'subject'>;
export const videoWatches: Watch[] = (() => {
  const list: Watch[] = [];
  const add = (child_id: number, video_id: number, back: number, ratio: number, score: number | null, total = 3) => {
    const v = videos.find((x) => x.id === video_id)!;
    const completed = ratio >= 0.8 && (score !== null || total === 0);
    list.push({
      id: list.length + 1,
      child_id,
      video_id,
      date: addDays(ymd(), -back),
      seconds: Math.round(v.duration * ratio),
      completed,
      score,
      correct: score === null ? 0 : Math.round((score / 100) * total),
      total: score === null ? 0 : total,
      points: completed ? v.points : 0,
      modified_on: now() - back * 86400 - 3600 * 5,
    });
  };
  add(1, 1, 3, 1, 100);
  add(1, 2, 2, 1, 67);
  add(1, 5, 1, 0.9, 100);
  add(1, 6, 1, 0.4, null);
  add(2, 9, 2, 1, 100, 2);
  return list;
})();
