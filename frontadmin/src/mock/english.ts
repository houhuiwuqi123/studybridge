/**
 * 英语精读演示数据：按三年级上册 PEP 各单元主题编写的原创短文（不是教材原文），以及配套的小词典和生词本
 * 家长对照课本录入的课文用 source=family 保存，只在自己家里可见
 */
import type { DictEntry, EnSentence, EnSeries, EnText, WordItem } from '@/api/english';
import LIB from './enlib.json';
import DICT from './endict.json';
import { addDays, ymd } from '@/utils/study';

const now = () => Math.floor(Date.now() / 1000);
const T0 = now() - 86400 * 30;

/** “说话人|英文|中文” */
const S = (...lines: string[]): EnSentence[] =>
  lines.map((l) => {
    const [speaker, en, zh] = l.split('|');
    return { speaker, en, zh };
  });

/** [单元序号（Unit 1 = 1）, 标题, 导读, 句子] */
const DEMO: [number, string, string, EnSentence[]][] = [
  [
    1,
    'A New Friend',
    '开学第一天，汤姆和米米认识了，成了好朋友。',
    S(
      "Tom|Hello! What's your name?|你好！你叫什么名字？",
      'Mimi|Hi! My name is Mimi.|嗨！我叫米米。',
      "Tom|I'm Tom. Nice to meet you.|我是汤姆。很高兴认识你。",
      'Mimi|Nice to meet you, too.|我也很高兴认识你。',
      "Tom|Let's be friends!|我们做朋友吧！",
      'Mimi|OK! I can share my crayons with you.|好呀！我可以和你分享我的蜡笔。',
      'Tom|Thank you! You are a good friend.|谢谢你！你是个好朋友。',
    ),
  ],
  [
    2,
    'My Family Photo',
    '米米给莉莉看全家福，介绍自己的家人。',
    S(
      'Mimi|Look! This is my family.|看！这是我的家人。',
      'Lily|Who is he?|他是谁？',
      'Mimi|He is my dad. And this is my mum.|他是我爸爸。这是我妈妈。',
      'Lily|Is she your sister?|她是你的姐姐吗？',
      'Mimi|Yes. And this is my baby brother.|是的。这是我的小弟弟。',
      'Lily|You have a big family!|你家人真多！',
      'Mimi|Yes. I love my family.|是的。我爱我的家人。',
    ),
  ],
  [
    3,
    'At the Zoo',
    '周末汤姆和米米去动物园，说说自己喜欢的动物。',
    S(
      "Tom|Look at the panda! It's cute.|看那只大熊猫！它真可爱。",
      'Mimi|I like pandas.|我喜欢大熊猫。',
      "Tom|What's this?|这是什么？",
      "Mimi|It's a tiger. It's big.|是一只老虎。它很大。",
      'Tom|I like monkeys. They can climb.|我喜欢猴子。它们会爬树。',
      'Mimi|The elephant has a long nose.|大象有长长的鼻子。',
    ),
  ],
  [
    4,
    'On the Farm',
    '莉莉带汤姆参观爷爷的农场，认识果树和植物。',
    S(
      "Lily|Welcome to my grandpa's farm!|欢迎来到我爷爷的农场！",
      "Tom|What's this?|这是什么？",
      "Lily|It's an apple tree.|这是一棵苹果树。",
      'Tom|I see oranges and grapes, too.|我还看到了橙子和葡萄。',
      'Lily|Plants give us food.|植物给我们食物。',
      'Tom|And they make the air clean.|它们还让空气变干净。',
    ),
  ],
  [
    5,
    'A Rainbow',
    '雨后天上出现了彩虹，米米和汤姆数一数有哪些颜色。',
    S(
      'Mimi|Look! A rainbow!|看！一道彩虹！',
      "Tom|Wow! It's so beautiful.|哇！真漂亮。",
      'Mimi|I see red, yellow and green.|我看到了红色、黄色和绿色。',
      'Tom|I see blue, too.|我还看到了蓝色。',
      'Mimi|What colour do you like?|你喜欢什么颜色？',
      'Tom|I like blue.|我喜欢蓝色。',
    ),
  ],
  [
    6,
    'How Many Apples?',
    '妈妈让汤姆数一数苹果，再分给妹妹。',
    S(
      'Mum|How many apples do you have?|你有几个苹果？',
      'Tom|One, two, three, four, five. I have five apples.|一、二、三、四、五。我有五个苹果。',
      'Mum|Give two to your sister, please.|请给你妹妹两个。',
      'Tom|OK. Now I have three.|好的。现在我有三个了。',
      'Mum|Good boy! You can count well.|好孩子！你数得真好。',
    ),
  ],
];

/**
 * 演示词典：词 → 释义与音标（英式音标，和教材一致）。人名、缩写一并收录
 * 后端可以接入正式的词典库；这里只收演示课文用到的词
 */
const D: Record<string, [string, string]> = {
  a: ['一（个）', '/ə/'],
  air: ['空气', '/eə(r)/'],
  and: ['和；而且', '/ænd/'],
  an: ['一（个），用在元音前', '/ən/'],
  apple: ['苹果', '/ˈæpl/'],
  are: ['是', '/ɑː(r)/'],
  at: ['在；向', '/æt/'],
  baby: ['婴儿；小宝宝', '/ˈbeɪbi/'],
  be: ['是；成为', '/biː/'],
  beautiful: ['美丽的；漂亮的', '/ˈbjuːtɪfl/'],
  big: ['大的', '/bɪɡ/'],
  blue: ['蓝色；蓝色的', '/bluː/'],
  boy: ['男孩', '/bɔɪ/'],
  brother: ['哥哥；弟弟', '/ˈbrʌðə(r)/'],
  can: ['能；会', '/kæn/'],
  clean: ['干净的', '/kliːn/'],
  climb: ['爬；攀登', '/klaɪm/'],
  colour: ['颜色', '/ˈkʌlə(r)/'],
  count: ['数数', '/kaʊnt/'],
  crayon: ['蜡笔', '/ˈkreɪən/'],
  cute: ['可爱的', '/kjuːt/'],
  dad: ['爸爸', '/dæd/'],
  do: ['做；（助动词，构成问句）', '/duː/'],
  elephant: ['大象', '/ˈelɪfənt/'],
  family: ['家；家庭', '/ˈfæməli/'],
  farm: ['农场', '/fɑːm/'],
  five: ['五', '/faɪv/'],
  food: ['食物', '/fuːd/'],
  four: ['四', '/fɔː(r)/'],
  friend: ['朋友', '/frend/'],
  give: ['给', '/ɡɪv/'],
  good: ['好的', '/ɡʊd/'],
  grandpa: ['爷爷；姥爷', '/ˈɡrænpɑː/'],
  "grandpa's": ['爷爷的', '/ˈɡrænpɑːz/'],
  grape: ['葡萄', '/ɡreɪp/'],
  green: ['绿色；绿色的', '/ɡriːn/'],
  has: ['有（他 / 她 / 它）', '/hæz/'],
  have: ['有', '/hæv/'],
  he: ['他', '/hiː/'],
  hello: ['你好', '/həˈləʊ/'],
  hi: ['嗨；你好', '/haɪ/'],
  how: ['怎样；多么', '/haʊ/'],
  i: ['我', '/aɪ/'],
  "i'm": ['我是（= I am）', '/aɪm/'],
  is: ['是', '/ɪz/'],
  it: ['它', '/ɪt/'],
  "it's": ['它是（= it is）', '/ɪts/'],
  "let's": ['让我们（= let us）', '/lets/'],
  like: ['喜欢', '/laɪk/'],
  lily: ['莉莉（人名）', '/ˈlɪli/'],
  long: ['长的', '/lɒŋ/'],
  look: ['看', '/lʊk/'],
  love: ['爱', '/lʌv/'],
  make: ['使；做', '/meɪk/'],
  many: ['许多', '/ˈmeni/'],
  meet: ['遇见；认识', '/miːt/'],
  mimi: ['米米（人名）', '/ˈmiːmi/'],
  monkey: ['猴子', '/ˈmʌŋki/'],
  mum: ['妈妈', '/mʌm/'],
  my: ['我的', '/maɪ/'],
  name: ['名字', '/neɪm/'],
  nice: ['令人愉快的；友好的', '/naɪs/'],
  nose: ['鼻子', '/nəʊz/'],
  now: ['现在', '/naʊ/'],
  ok: ['好的', '/əʊˈkeɪ/'],
  on: ['在……上', '/ɒn/'],
  one: ['一', '/wʌn/'],
  orange: ['橙子；橙色的', '/ˈɒrɪndʒ/'],
  panda: ['大熊猫', '/ˈpændə/'],
  plant: ['植物', '/plɑːnt/'],
  please: ['请', '/pliːz/'],
  rainbow: ['彩虹', '/ˈreɪnbəʊ/'],
  red: ['红色；红色的', '/red/'],
  see: ['看见', '/siː/'],
  share: ['分享', '/ʃeə(r)/'],
  she: ['她', '/ʃiː/'],
  sister: ['姐姐；妹妹', '/ˈsɪstə(r)/'],
  so: ['这么；非常', '/səʊ/'],
  thank: ['感谢', '/θæŋk/'],
  the: ['这；那（特指）', '/ðə/'],
  they: ['他们；它们', '/ðeɪ/'],
  this: ['这；这个', '/ðɪs/'],
  three: ['三', '/θriː/'],
  tiger: ['老虎', '/ˈtaɪɡə(r)/'],
  to: ['到；向', '/tuː/'],
  tom: ['汤姆（人名）', '/tɒm/'],
  too: ['也', '/tuː/'],
  tree: ['树', '/triː/'],
  two: ['二', '/tuː/'],
  us: ['我们（宾格）', '/ʌs/'],
  well: ['好地', '/wel/'],
  welcome: ['欢迎', '/ˈwelkəm/'],
  "what's": ['是什么（= what is）', '/wɒts/'],
  what: ['什么', '/wɒt/'],
  who: ['谁', '/huː/'],
  with: ['和……一起', '/wɪð/'],
  wow: ['哇', '/waʊ/'],
  yellow: ['黄色；黄色的', '/ˈjeləʊ/'],
  yes: ['是；是的', '/jes/'],
  you: ['你；你们', '/juː/'],
  your: ['你的；你们的', '/jɔː(r)/'],
};
/** 词典：采集的 ECDICT 词条（scripts/en_collect.py 按读物和词表用到的词筛出来的）打底，上面手写的常用词释义更适合孩子，优先 */
export const dictionary: Record<string, DictEntry> = {
  ...Object.fromEntries(Object.entries((DICT as unknown as { words: Record<string, [string, string]> }).words).map(([k, [zh, phonetic]]) => [k, { zh, phonetic }])),
  ...Object.fromEntries(Object.entries(D).map(([k, [zh, phonetic]]) => [k, { zh, phonetic }])),
};
/** 不规则变化 → 原形（went → go） */
export const wordBase = (DICT as unknown as { base: Record<string, string> }).base;

interface LibText {
  key: string;
  series: string;
  level: number;
  title: string;
  intro: string;
  origin: string;
  sentences: { en: string; zh: string }[];
}
const lib = LIB as unknown as { series: EnSeries[]; texts: LibText[]; wordlists: { key: string; title: string; words: string[] }[] };
export const enSeries = lib.series;
export const wordLists = lib.wordlists;
/** 读物库的课文 id 从 1000 开始，和按单元的演示短文、家长导入的分开 */
export const LIBRARY_ID_BASE = 1000;
export const libraryTexts: EnText[] = lib.texts.map((t, i) => ({
  id: LIBRARY_ID_BASE + i,
  book_id: 0,
  unit_id: 0,
  title: t.title,
  intro: t.intro,
  sentences: t.sentences.map((x) => ({ speaker: '', en: x.en, zh: x.zh })),
  glossary: {},
  source: 'library',
  series: t.series,
  level: t.level,
  origin: t.origin,
  created_by: 0,
  created_on: T0,
}));

/** unitOf：第 n 个英语单元的 id（由 mock/index 按课程库数据传入） */
export function buildTexts(unitOf: (n: number) => { book_id: number; unit_id: number } | null): EnText[] {
  return DEMO.flatMap(([n, title, intro, sentences], i) => {
    const u = unitOf(n);
    return u ? [{ id: i + 1, ...u, title, intro, sentences, glossary: {}, source: 'demo' as const, series: '', level: 0, origin: '', created_by: 0, created_on: T0 }] : [];
  });
}

/** 小米的生词本：有今天到期的、逾期的、还没到期的、已巩固的 */
export function seedWords(childId: number): WordItem[] {
  const today = ymd();
  const w = (id: number, word: string, text_id: number, sentence: string, mark: WordItem['mark'], stage: number, next: number | null, note = ''): WordItem => ({
    id,
    child_id: childId,
    word,
    zh: dictionary[word]?.zh ?? '',
    phonetic: dictionary[word]?.phonetic ?? '',
    sentence,
    text_id,
    mark,
    note,
    stage,
    next_review: next === null ? '' : addDays(today, next),
    last_review: stage ? now() - 86400 * 2 : 0,
    created_on: now() - 86400 * (10 - id),
  });
  return [
    w(1, 'share', 1, 'OK! I can share my crayons with you.', 'meaning', 1, 0, '和 sh 开头的 she 一样读“嘘”'),
    w(2, 'crayon', 1, 'OK! I can share my crayons with you.', 'both', 0, 0),
    w(3, 'meet', 1, "I'm Tom. Nice to meet you.", 'sound', 2, -1),
    w(4, 'brother', 2, 'Yes. And this is my baby brother.', 'sound', 0, 0, 'th 要咬舌头'),
    w(5, 'family', 2, 'Look! This is my family.', 'meaning', 3, 3),
    w(6, 'elephant', 3, 'The elephant has a long nose.', 'both', 1, 0),
    w(7, 'climb', 3, 'I like monkeys. They can climb.', 'sound', 0, 1, '最后的 b 不发音'),
    w(8, 'cute', 3, "Look at the panda! It's cute.", 'meaning', 5, null),
  ];
}
