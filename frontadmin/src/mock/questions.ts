/**
 * 演示题库：按学科与题型准备的题目池，模拟“AI 出题”
 */
import type { Question, QuestionType } from '@/api/practice';

type Draft = Partial<Question> & { type: QuestionType; stem: string };

const WORDS: Draft[] = [
  { type: 'word', stem: 'apple', phonetic: '/ˈæpl/', meaning: '苹果', example: 'I eat an apple every day.', emoji: '🍎' },
  { type: 'word', stem: 'panda', phonetic: '/ˈpændə/', meaning: '熊猫', example: 'The panda likes bamboo.', emoji: '🐼' },
  { type: 'word', stem: 'tiger', phonetic: '/ˈtaɪɡər/', meaning: '老虎', example: 'The tiger is big and strong.', emoji: '🐯' },
  { type: 'word', stem: 'rabbit', phonetic: '/ˈræbɪt/', meaning: '兔子', example: 'The rabbit has long ears.', emoji: '🐰' },
  { type: 'word', stem: 'elephant', phonetic: '/ˈelɪfənt/', meaning: '大象', example: 'An elephant has a long nose.', emoji: '🐘' },
  { type: 'word', stem: 'monkey', phonetic: '/ˈmʌŋki/', meaning: '猴子', example: 'The monkey can climb trees.', emoji: '🐵' },
  { type: 'word', stem: 'bird', phonetic: '/bɜːrd/', meaning: '小鸟', example: 'A bird is singing in the tree.', emoji: '🐦' },
  { type: 'word', stem: 'banana', phonetic: '/bəˈnænə/', meaning: '香蕉', example: 'Monkeys love bananas.', emoji: '🍌' },
];

const POOLS: Record<string, Partial<Record<QuestionType, Draft[]>>> = {
  english: {
    word: WORDS,
    read: [
      { type: 'read', stem: "What's this? It's a panda.", meaning: '这是什么？这是一只熊猫。' },
      { type: 'read', stem: 'I like rabbits. They are cute.', meaning: '我喜欢兔子，它们很可爱。' },
      { type: 'read', stem: 'The elephant has a long nose.', meaning: '大象有一个长鼻子。' },
      { type: 'read', stem: 'monkey' },
    ],
    choice: [
      { type: 'choice', stem: '“tiger” 的意思是？', options: ['狮子', '老虎', '熊猫', '猴子'], answer: ['1'], explain: 'tiger /ˈtaɪɡər/ 老虎。' },
      { type: 'choice', stem: '“兔子”用英语怎么说？', options: ['rabbit', 'bird', 'apple', 'dog'], answer: ['0'], explain: 'rabbit 兔子，它有长长的耳朵 🐰' },
      { type: 'choice', stem: "— What's this?\n— ______ a bird.", options: ['It', "It's", 'This', 'Is'], answer: ['1'], explain: "回答“这是什么”用 It's（= It is）……" },
    ],
    fill: [
      { type: 'fill', stem: '补全单词：ap_le（苹果）', answer: ['p'], explain: 'apple 中间是两个 p。' },
      { type: 'fill', stem: '补全单词：pan_a（熊猫）', answer: ['d'], explain: 'panda：p-a-n-d-a。' },
    ],
    judge: [{ type: 'judge', stem: '“elephant” 的意思是大象。', answer: ['1'], explain: 'elephant 就是大象 🐘' }],
    dictation: [
      { type: 'dictation', stem: 'apple', phonetic: '/ˈæpl/', meaning: '苹果 🍎', explain: 'a-p-p-l-e，中间有两个 p。' },
      { type: 'dictation', stem: 'panda', phonetic: '/ˈpændə/', meaning: '熊猫 🐼', explain: 'p-a-n-d-a。' },
      { type: 'dictation', stem: 'tiger', phonetic: '/ˈtaɪɡər/', meaning: '老虎 🐯', explain: 't-i-g-e-r，结尾是 er。' },
      { type: 'dictation', stem: 'rabbit', phonetic: '/ˈræbɪt/', meaning: '兔子 🐰', explain: 'r-a-b-b-i-t，中间有两个 b。' },
      { type: 'dictation', stem: 'monkey', phonetic: '/ˈmʌŋki/', meaning: '猴子 🐵', explain: 'm-o-n-k-e-y，结尾是 ey。' },
    ],
    recite: [{ type: 'recite', stem: "Good morning! How are you? I'm fine, thank you.", meaning: 'Unit 1 对话' }],
    listen: [
      { type: 'listen', stem: 'panda', options: ['🐯', '🐼', '🐵', '🐰'], answer: ['1'], meaning: '熊猫' },
      { type: 'listen', stem: 'a red apple', options: ['🍌', '🍇', '🍎', '🍊'], answer: ['2'], meaning: '一个红苹果' },
      { type: 'listen', stem: 'The bird is in the tree.', options: ['🐦🌳', '🐟🌊', '🐱🛋️', '🐶🏠'], answer: ['0'], meaning: '小鸟在树上。' },
      { type: 'listen', stem: 'elephant', options: ['🦒', '🦁', '🐘', '🦓'], answer: ['2'], meaning: '大象' },
    ],
    match: [
      { type: 'match', stem: '动物连连看', options: ['tiger|🐯', 'monkey|🐵', 'rabbit|🐰', 'bird|🐦'] },
      { type: 'match', stem: '水果连连看', options: ['apple|苹果', 'banana|香蕉', 'orange|橙子', 'grape|葡萄'] },
    ],
    order: [
      { type: 'order', stem: '拼句子', answer: ['I like rabbits.'], options: ['I', 'like', 'rabbits.'], meaning: '我喜欢兔子。' },
      { type: 'order', stem: '拼句子', answer: ["What's this? It's a panda."], options: ["What's", 'this?', "It's", 'a', 'panda.'], meaning: '这是什么？这是一只熊猫。' },
      { type: 'order', stem: '拼句子', answer: ['The monkey can climb trees.'], options: ['The', 'monkey', 'can', 'climb', 'trees.'], meaning: '猴子会爬树。' },
    ],
    dialog: [
      {
        type: 'dialog',
        stem: '你在水果店，想买苹果',
        emoji: '🧑‍🌾',
        options: [
          "Hello! What would you like?|apple|I'd like some apples, please.",
          'How many apples?|one,two,three,four,five,six|Two apples, please.',
          "Here you are. That's five yuan.|thank,ok,okay,here|Thank you!",
        ],
        explain: "买东西可以说 I'd like …, please. 礼貌又好用。",
      },
      {
        type: 'dialog',
        stem: '动物园里遇到新朋友 Tom',
        emoji: '👦',
        options: [
          "Hi! I'm Tom. What's your name?|name,i'm,i am|My name is Xiaomi.",
          'What animal do you like?|like,panda,tiger,monkey,rabbit,elephant,bird|I like pandas.',
          "Me too! Let's go and see them!|ok,okay,yes,let's,go|OK! Let's go!",
        ],
        explain: "介绍自己可以说 My name is … / I'm …",
      },
    ],
  },
  math: {
    choice: [
      { type: 'choice', stem: '把一个蛋糕平均分成 4 份，1 份是这个蛋糕的（　　）。', options: ['1/2', '1/3', '1/4', '4/1'], answer: ['2'], explain: '平均分成 4 份，每份就是 4 份中的 1 份，写作 1/4。' },
      { type: 'choice', stem: '下面哪个分数最大？', options: ['1/2', '1/3', '1/5', '1/8'], answer: ['0'], explain: '分子都是 1 时，分母越小，每份越大，所以 1/2 最大。' },
      { type: 'choice', stem: '涂色部分是 3/5 的意思是（　　）。', options: ['分成 3 份涂了 5 份', '平均分成 5 份涂了 3 份', '分成 5 份涂了 2 份', '涂了 3 份'], answer: ['1'], explain: '分母 5 表示平均分成 5 份，分子 3 表示取其中 3 份。' },
    ],
    fill: [
      { type: 'fill', stem: '1/5 + 2/5 = ?', answer: ['3/5'], explain: '分母相同，分子相加：1 + 2 = 3，结果是 3/5。' },
      { type: 'fill', stem: '7/8 − 3/8 = ?', answer: ['4/8', '1/2', '0.5'], explain: '分母不变，分子相减：7 − 3 = 4，得 4/8，也就是 1/2。' },
      { type: 'fill', stem: '12 × 3 = ?', answer: ['36'], explain: '10 × 3 = 30，2 × 3 = 6，合起来是 36。' },
      { type: 'fill', stem: '一盒彩笔有 24 支，平均分给 4 个小朋友，每人分到几支？', answer: ['6', '6支'], explain: '24 ÷ 4 = 6（支）。' },
    ],
    judge: [
      { type: 'judge', stem: '1/3 比 1/2 大。', answer: ['0'], explain: '把同样大的饼分成 3 份和 2 份，分成 2 份的每份更大，所以 1/3 < 1/2。' },
      { type: 'judge', stem: '把一根绳子剪成 2 段，每段一定是它的 1/2。', answer: ['0'], explain: '必须是“平均分”才是 1/2，随便剪两段不一定一样长。' },
    ],
  },
  chinese: {
    read: [
      { type: 'read', stem: '天门中断楚江开，碧水东流至此回。', meaning: '《望天门山》李白' },
      { type: 'read', stem: '两岸青山相对出，孤帆一片日边来。', meaning: '《望天门山》李白' },
      { type: 'read', stem: '清早，我到公园去玩，一进门就闻到一阵清香。', meaning: '《荷花》' },
    ],
    choice: [
      { type: 'choice', stem: '“荷叶挨挨挤挤的”中，“挨挨挤挤”说明荷叶（　　）。', options: ['很大', '很多很密', '很绿', '很圆'], answer: ['1'], explain: '“挨挨挤挤”形容很多东西紧紧靠在一起，说明荷叶又多又密。' },
      { type: 'choice', stem: '下面哪个词语是比喻句里常用的词？', options: ['因为', '像', '虽然', '而且'], answer: ['1'], explain: '比喻句常用“像、好像、仿佛”把一种事物比作另一种事物。' },
      { type: 'choice', stem: '《望天门山》的作者是（　　）。', options: ['杜甫', '白居易', '李白', '王维'], answer: ['2'], explain: '《望天门山》是唐代诗人李白写的。' },
    ],
    judge: [
      { type: 'judge', stem: '“白荷花在这些大圆盘之间冒出来”中，“大圆盘”指的是荷叶。', answer: ['1'], explain: '作者把圆圆的荷叶比作大圆盘。' },
      { type: 'judge', stem: '“碧水东流至此回”中的“回”是回家的意思。', answer: ['0'], explain: '这里的“回”是回旋、转向的意思，写江水在这里转了个弯。' },
    ],
    fill: [{ type: 'fill', stem: '两岸青山相对出，孤帆一片________。', answer: ['日边来'], explain: '“孤帆一片日边来”，一只小船从太阳升起的地方驶来。' }],
    dictation: [
      { type: 'dictation', stem: '荷花', phonetic: 'hé huā', meaning: '夏天池塘里开的花', example: '荷叶的荷，花朵的花', explain: '“荷”是草字头，下面是“何”。' },
      { type: 'dictation', stem: '清香', phonetic: 'qīng xiāng', meaning: '淡淡的、好闻的香味', example: '清水的清，香味的香', explain: '“清”是三点水，水很清。' },
      { type: 'dictation', stem: '莲蓬', phonetic: 'lián peng', meaning: '荷花开过以后长出的“小喷头”', example: '莲子的莲，蓬松的蓬', explain: '两个字都是草字头。' },
      { type: 'dictation', stem: '碧水', phonetic: 'bì shuǐ', meaning: '绿色的江水（《望天门山》）', example: '碧绿的碧，江水的水', explain: '“碧”下面是石字，不要写成“壁”。' },
      { type: 'dictation', stem: '孤帆', phonetic: 'gū fān', meaning: '一只小船（《望天门山》）', example: '孤单的孤，帆船的帆', explain: '“帆”是巾字旁，船上的布做的。' },
    ],
    recite: [
      { type: 'recite', stem: '天门中断楚江开，碧水东流至此回。两岸青山相对出，孤帆一片日边来。', meaning: '《望天门山》唐·李白' },
      { type: 'recite', stem: '荷叶挨挨挤挤的，像一个个碧绿的大圆盘。', meaning: '《荷花》第 2 自然段（节选）' },
    ],
    match: [{ type: 'match', stem: '古诗上下句', options: ['天门中断|楚江开', '碧水东流|至此回', '两岸青山|相对出', '孤帆一片|日边来'], explain: '《望天门山》每句七个字，前四后三。' }],
    order: [{ type: 'order', stem: '连词成句', answer: ['荷叶挨挨挤挤的，像一个个碧绿的大圆盘。'], options: ['荷叶', '挨挨挤挤的，', '像一个个', '碧绿的', '大圆盘。'], explain: '先说“谁（荷叶）”，再说“怎么样”，最后用“像……”打比方。' }],
  },
  other: {
    choice: [{ type: 'choice', stem: '完成这个任务最重要的是什么？', options: ['做得最快', '认真观察、动手尝试', '让别人帮忙做', '只看不做'], answer: ['1'], explain: '探索任务最重要的是自己观察和动手 🔍' }],
    judge: [{ type: 'judge', stem: '遇到不懂的问题，可以问 AI 导师或爸爸妈妈。', answer: ['1'], explain: '会提问是很棒的学习习惯！' }],
    read: [{ type: 'read', stem: '我会认真观察，大胆尝试。' }],
  },
};

const DEFAULT_TYPES: Record<string, QuestionType[]> = {
  english: ['listen', 'word', 'dialog', 'order', 'match', 'dictation'],
  math: ['choice', 'fill', 'judge', 'fill', 'choice'],
  chinese: ['choice', 'dictation', 'recite', 'match', 'order', 'judge'],
  other: ['choice', 'judge', 'read'],
};

let qid = 0;
export const nextQuestionId = () => ++qid;

/**
 * 按学科生成题目；seed 用于让不同任务拿到不同的题
 */
export function makeQuestions(subject: string, taskId: number, count = 4, types?: QuestionType[], seed = taskId): Question[] {
  const pool = POOLS[subject] ?? POOLS.other;
  const order = (types?.length ? types : DEFAULT_TYPES[subject] ?? DEFAULT_TYPES.other).filter((t) => pool[t]?.length);
  if (!order.length) return [];
  const used = new Set<string>();
  const out: Question[] = [];
  for (let i = 0; out.length < count && i < count * 4; i++) {
    const type = order[i % order.length];
    const list = pool[type]!;
    const d = list[(seed + i * 3) % list.length];
    if (used.has(d.stem)) continue;
    used.add(d.stem);
    out.push({
      id: 0,
      task_id: taskId,
      options: [],
      answer: [],
      explain: '',
      lang: subject === 'english' || type === 'word' ? 'en-US' : 'zh-CN',
      phonetic: '',
      meaning: '',
      example: '',
      emoji: '',
      sort: out.length,
      ...d,
    } as Question);
  }
  return out;
}

/** 答错时的提示：引导思考，不直接说答案 */
export function hintFor(q: Question): string {
  switch (q.type) {
    case 'choice':
      return '先把每个选项都读一遍，把明显不对的划掉，再在剩下的里面比一比 🤔';
    case 'judge':
      return '想一想题目里有没有藏着“一定”“平均”这样的关键词？换个例子试试看是不是总成立。';
    case 'listen':
      return '再点 🔊 听一遍，注意听最重要的那个词，它是什么东西？👂';
    case 'order':
      return q.lang === 'en-US' ? '英语句子一般是“谁 + 做什么 + 什么东西”，句号前面是最后一个词哦 🧩' : '先找出“谁”，再找“怎么样”，带句号的词块放最后 🧩';
    case 'fill':
      if (/[+\-−×÷=]/.test(q.stem)) return '别着急，把算式一步一步拆开：先看分母（或整十数），再算剩下的部分，最后检查一遍 ✏️';
      return '再读一读题目前后的句子，想想书上是怎么写的？';
    case 'dictation': {
      const word = (q.answer[0] ?? q.stem).replace(/\s+/g, '');
      if (q.lang === 'en-US') return `这个单词有 ${word.length} 个字母，第一个字母是“${word[0]}”。点“慢一点”再听一遍，一个音一个音地拼 🐢`;
      return `一共 ${[...word].length} 个字${q.phonetic ? `，拼音是 ${q.phonetic}` : ''}。想一想课文里这个词是怎么写的，注意偏旁哦 ✏️`;
    }
    default:
      return '先听一遍示范，跟着节奏慢慢读 🎧';
  }
}
