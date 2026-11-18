/**
 * 学习助手的互动内容：戳一戳、甩出去、跟我走的台词，猜拳、猜谜语、小知识，以及走到不同页面时说的话
 */
export const POKE_HEAD_LINES = ['嘿，谁在敲我的头？', '咚咚咚，有人在家吗～', '头顶痒痒的，嘻嘻'];
export const POKE_BELLY_LINES = ['哈哈哈好痒！别挠啦～', '肚子是我的痒痒肉！', '咯咯咯……饶了我吧'];
export const POKE_FOOT_LINES = ['哎呀，踩到我的脚啦！', '跳！你抓不到我的脚～', '脚底板最怕痒了'];
export const POKE_MUCH_LINES = ['别戳啦别戳啦，我要晕了……', '再戳我就要转圈圈了 😵'];
export const FLING_LINES = ['哇啊啊啊——', '我会飞啦！', '起飞——'];
export const DIZZY_LINES = ['转……转晕了 😵', '眼前全是小星星……', '下次轻一点嘛'];
export const CATCH_LINES = ['接住啦，谢谢你！', '呼，好险好险'];
export const FOLLOW_LINES = ['好呀，我跟着你！', '出发！你去哪儿我去哪儿', '等等我～'];
export const FOLLOW_END_LINES = ['走累啦，我就待在这儿吧', '呼，歇一会儿', '这里不错，我站这儿啦'];
export const OUTFIT_LINES = ['好看吗？', '我喜欢这个！', '嘿嘿，换新造型啦', '是不是很神气？'];
export const OUTFIT_OFF_LINES = ['还是原来的样子舒服', '收起来下次再戴～'];
export const LOCKED_LINES = ['这个要升到 Lv.{n} 才能戴哦，完成任务我就会长大'];

// ---------------------------------------------------------------- 猜拳
export const RPS = [
  { key: 'rock', emoji: '✊', name: '石头' },
  { key: 'scissors', emoji: '✌️', name: '剪刀' },
  { key: 'paper', emoji: '🖐️', name: '布' },
] as const;
export type RpsKey = (typeof RPS)[number]['key'];
/** 1 孩子赢 / 0 平 / -1 助手赢 */
export const rpsResult = (me: RpsKey, pet: RpsKey): 1 | 0 | -1 => {
  if (me === pet) return 0;
  return (me === 'rock' && pet === 'scissors') || (me === 'scissors' && pet === 'paper') || (me === 'paper' && pet === 'rock') ? 1 : -1;
};
export const RPS_WIN_LINES = ['哇，你赢了！再来一次我可不让你', '厉害厉害，甘拜下风～', '你是不是会读心术？'];
export const RPS_LOSE_LINES = ['耶，我赢啦！再来？', '嘿嘿，这次是我运气好', '赢了赢了！不过下一把可说不准'];
export const RPS_DRAW_LINES = ['想到一块儿去啦！', '平手！我们真有默契', '再来再来，这把不算'];

// ---------------------------------------------------------------- 猜谜语（民间谜语）
export interface Riddle {
  q: string;
  a: string;
  /** 猜错时的提示 */
  hint: string;
}
export const RIDDLES: Riddle[] = [
  { q: '千条线，万条线，掉到水里看不见。', a: '雨', hint: '它从天上来' },
  { q: '麻屋子，红帐子，里面住着白胖子。', a: '花生', hint: '剥开壳才能吃' },
  { q: '红公鸡，绿尾巴，身体钻到地底下。', a: '胡萝卜', hint: '小兔子最爱吃' },
  { q: '弟兄七八个，围着柱子坐，只要一分开，衣服就扯破。', a: '大蒜', hint: '厨房里的调味料，味道有点冲' },
  { q: '身穿绿衣裳，肚里水汪汪，生的子儿多，个个黑脸膛。', a: '西瓜', hint: '夏天吃最解渴' },
  { q: '一个小姑娘，生在水中央，身穿粉红衫，坐在绿船上。', a: '荷花', hint: '夏天开在池塘里' },
  { q: '耳朵长，尾巴短，只吃菜，不吃饭。', a: '兔子', hint: '它跳得很快' },
  { q: '上边毛，下边毛，中间一颗黑葡萄。', a: '眼睛', hint: '就长在你的脸上' },
  { q: '五个兄弟，住在一起，名字不同，高矮不齐。', a: '手指', hint: '写字的时候要用到它们' },
  { q: '屋子方方，有门没窗，屋外热烘，屋里冰霜。', a: '冰箱', hint: '家里放吃的东西的电器' },
  { q: '小小诸葛亮，独坐军中帐，摆下八卦阵，专捉飞来将。', a: '蜘蛛', hint: '它会织网' },
  { q: '有面没有口，有脚没有手，虽有四只脚，自己不会走。', a: '桌子', hint: '你每天在它上面写作业' },
  { q: '有头没有颈，身上冷冰冰，有翅不能飞，无脚也能行。', a: '鱼', hint: '它住在水里' },
  { q: '白天出现，晚上不见，又红又圆，照亮地面。', a: '太阳', hint: '抬头看看天' },
  { q: '说它是牛不是牛，力气不大背房子走。', a: '蜗牛', hint: '它走得非常非常慢' },
  { q: '小时四条腿，长大两条腿，老了三条腿。', a: '人', hint: '想想小宝宝怎么爬、老爷爷拿什么' },
];
/** 出一道谜语：正确答案 + 两个别的谜底，打乱 */
export function makeRiddle(exclude = '') {
  const pool = RIDDLES.filter((r) => r.q !== exclude);
  const r = pool[Math.floor(Math.random() * pool.length)];
  const others = RIDDLES.filter((x) => x.a !== r.a)
    .sort(() => Math.random() - 0.5)
    .slice(0, 2)
    .map((x) => x.a);
  return { ...r, options: [r.a, ...others].sort(() => Math.random() - 0.5) };
}
export const RIDDLE_RIGHT_LINES = ['答对啦！你怎么想到的？', '好聪明！再来一个？', '没错没错，就是它！'];
export const RIDDLE_WRONG_LINES = ['再想想～', '差一点点，换个角度想', '不是这个哦，别着急'];

// ---------------------------------------------------------------- 小知识（说完留一个问题，让孩子接着想）
export const FACTS: string[] = [
  '章鱼有三颗心脏，血是蓝色的。你猜为什么不是红色的？',
  '太阳光要跑大约 8 分钟才到地球。所以我们看到的是 8 分钟前的太阳！',
  '蜂鸟可以倒着飞。你觉得它的翅膀是怎么扇的？',
  '月球上没有风也没有雨，宇航员的脚印可以留很久很久。为什么地球上的脚印很快就没了？',
  '长颈鹿的脖子那么长，颈椎却和人一样只有 7 块。那它的每一块会是什么样？',
  '金星自转一圈比绕太阳一圈还久——在那里，“一天”比“一年”还长。',
  '蜜蜂会跳舞告诉同伴花在哪里。要是你来设计，会用什么办法指路？',
  '小宝宝大约有 300 块骨头，长大后只有 206 块。少掉的那些去哪儿了？',
  '闪电比太阳表面还要热好几倍。那为什么被闪电照到不会觉得烫？',
  '企鹅是鸟，但不会飞，游泳却很厉害。翅膀在水里能起什么作用？',
  '香蕉在植物学上算浆果，草莓反而不算。你觉得科学家是按什么分的？',
  '声音在水里比在空气里跑得快。那在太空里呢？',
];

// ---------------------------------------------------------------- 走到不同页面时说的话（按地址开头匹配）
export const PAGE_LINES: [string, string[]][] = [
  ['/story', ['故事馆到啦！今天想去哪个时代看看？', '我也想听故事，读到好玩的地方告诉我～']],
  ['/video', ['看视频的时候我陪你，看完记得答题哦', '坐远一点，保护眼睛～']],
  ['/course/book', ['翻开课本，今天学哪一课？', '读书的时候坐端正哦']],
  ['/english/read', ['大声读出来，我听着呢～', '遇到不认识的单词，点一下就知道啦']],
  ['/english/words', ['来复习单词吧，我考考你！']],
  ['/growth/badge', ['哇，看看你的勋章！每一枚都是你自己挣来的']],
  ['/growth/wrong', ['错题是宝贝，弄懂一道就厉害一点', '做错不可怕，怕的是不知道为什么错']],
  ['/lab', ['工坊到啦！今天想试哪个？没成也没关系', '这里没有标准答案，我想看看你会怎么做']],
  ['/study', ['今天的任务在这儿，先做哪一个？']],
];
export const pageLine = (path: string) => {
  const hit = PAGE_LINES.find(([prefix]) => path.startsWith(prefix));
  return hit ? hit[1][Math.floor(Math.random() * hit[1].length)] : '';
};
