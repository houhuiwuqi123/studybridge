/**
 * 探索工坊的演示数据：3 个困境模拟、5 个造物挑战、6 个大问题（都是原创），以及小米做过的几次尝试
 * “大问题”里助手的反问在演示模式是写好的；接大模型后按孩子的原话生成
 */
import type { AskDef, LabAttempt, LabChallenge, MakeDef, SimDef } from '@/api/lab';

let seq = 0;
const base = (kind: LabChallenge['kind'], emoji: string, title: string, tag: string, intro: string) => ({ id: ++seq, kind, emoji, title, tag, intro, status: 1 as const, sort: seq });
const sim = (emoji: string, title: string, tag: string, intro: string, def: SimDef): LabChallenge => ({ ...base('sim', emoji, title, tag, intro), sim: def });
const make = (emoji: string, title: string, tag: string, intro: string, def: MakeDef): LabChallenge => ({ ...base('make', emoji, title, tag, intro), make: def });
const ask = (emoji: string, title: string, tag: string, intro: string, def: AskDef): LabChallenge => ({ ...base('ask', emoji, title, tag, intro), ask: def });

export const labChallenges: LabChallenge[] = [
  // ================================================================ 困境模拟
  sim('🚀', '火星基地的 6 个月', '太空', '你是火星基地的队长，带着 100 个人。下一班补给船 6 个月后才到。水、食物、电都不多，大家的心情也会影响干活。每个月你只能安排大家做两件事。', {
    goal: '撑过 6 个月，等到补给船',
    meters: [
      { key: 'water', label: '水', emoji: '💧', init: 6 },
      { key: 'food', label: '食物', emoji: '🥬', init: 6 },
      { key: 'power', label: '电', emoji: '⚡', init: 5 },
      { key: 'mood', label: '士气', emoji: '😊', init: 6 },
    ],
    upkeep: { water: -2, food: -2, power: -1, mood: -1 },
    picks: 2,
    actions: [
      { key: 'ice', emoji: '⛏️', label: '挖冰取水', desc: '把地下的冰挖出来化成水，机器很费电', effects: { water: 4, power: -1 } },
      { key: 'farm', emoji: '🌱', label: '照料温室', desc: '种菜要浇水', effects: { food: 4, water: -1 } },
      { key: 'solar', emoji: '🔧', label: '修太阳能板', desc: '把沙子擦掉，把坏的换掉', effects: { power: 4 } },
      { key: 'party', emoji: '🎉', label: '开联欢会', desc: '大家开心了，但要多吃一顿好的', effects: { mood: 3, food: -1 } },
      { key: 'rest', emoji: '🛌', label: '全员休息', desc: '关掉不用的机器，好好睡几天', effects: { mood: 2, power: 1 } },
    ],
    rounds: [
      { title: '第 1 个月 · 刚刚落地' },
      { title: '第 2 个月 · 沙尘暴', event: { text: '一场沙尘暴刮了三天，太阳能板上全是沙子。', effects: { power: -2 } } },
      {
        title: '第 3 个月 · 工程师的请求',
        dilemma: {
          who: '工程师老周',
          say: '队长，我想拿一部分水做燃料实验。成功的话，以后发电就不用只靠太阳了。可是水……你知道的，本来就不多。',
          choices: [
            { label: '同意，给他水', effects: { water: -2, power: 3, mood: 1 }, reply: '实验成了一半，多出了一些电。老周很高兴，可水箱明显浅了一截。' },
            { label: '不同意', effects: { mood: -2 }, reply: '老周没说什么，默默收起了图纸。有几个人觉得你太保守了。' },
            { label: '只给一半的量', effects: { water: -1, power: 1 }, reply: '老周用一半的水做了个小实验，多出了一点点电。他说：“也行，先证明这条路走得通。”' },
          ],
        },
      },
      { title: '第 4 个月 · 温室出事了', event: { text: '温室里的菜生了病，一大片叶子黄了。', effects: { food: -2 } } },
      {
        title: '第 5 个月 · 想家',
        dilemma: {
          who: '小队员阿米',
          say: '队长，好多人想家了。我们想每周和地球上的家人视频一次，可是发信号特别费电……',
          choices: [
            { label: '同意，每周视频', effects: { power: -2, mood: 3 }, reply: '那天晚上基地里又哭又笑。电表掉了一大格，可第二天大家干活特别有劲。' },
            { label: '不行，电要留着', effects: { mood: -3 }, reply: '阿米点点头走了。之后几天，食堂里安静了很多。' },
            { label: '一个月视频一次', effects: { power: -1, mood: 1 }, reply: '大家排着队，每人说三分钟。不算多，但总比没有好。' },
          ],
        },
      },
      { title: '第 6 个月 · 补给船快到了', event: { text: '夜里太冷，一根水管冻裂了，漏掉了不少水。', effects: { water: -2 } } },
    ],
  }),
  sim('🌾', '大旱的村子', '社会', '你们村遇到了大旱，五个星期后才可能下雨。井里的水越来越少，庄稼快干了，大家开始互相埋怨。村里人请你来拿主意，每个星期只够安排两件事。', {
    goal: '撑过 5 个星期，等到下雨',
    meters: [
      { key: 'water', label: '水', emoji: '💧', init: 6 },
      { key: 'food', label: '粮食', emoji: '🌾', init: 6 },
      { key: 'health', label: '健康', emoji: '❤️', init: 7 },
      { key: 'unity', label: '团结', emoji: '🤝', init: 6 },
    ],
    upkeep: { water: -2, food: -2, health: 0, unity: -1 },
    picks: 2,
    actions: [
      { key: 'dig', emoji: '⛏️', label: '把井挖深', desc: '能多打一些水，可是很累人', effects: { water: 3, health: -1 } },
      { key: 'crop', emoji: '🚿', label: '浇庄稼', desc: '庄稼活了才有粮食，但要用掉水', effects: { food: 3, water: -1 } },
      { key: 'carry', emoji: '🪣', label: '结伴去远处背水', desc: '路很远，一起去的人倒是更熟了', effects: { water: 2, unity: 1, health: -1 } },
      { key: 'care', emoji: '🍲', label: '照顾老人和小孩', desc: '熬粥、送水、看病', effects: { health: 3, water: -1 } },
      { key: 'meet', emoji: '📣', label: '开全村大会', desc: '把话摊开说，定下大家都认的规矩', effects: { unity: 3 } },
    ],
    rounds: [
      { title: '第 1 周 · 旱情开始' },
      { title: '第 2 周 · 井水变浑', event: { text: '井快见底了，打上来的水是浑的，有人喝了拉肚子。', effects: { health: -2 } } },
      {
        title: '第 3 周 · 邻村来借水',
        dilemma: {
          who: '邻村的村长',
          say: '我们村的井已经干了，孩子们渴得直哭。能不能借我们一些水？等下了雨，一定加倍还。',
          choices: [
            { label: '借给他们', effects: { water: -2, unity: 1 }, reply: '邻村的人挑着水走了，回头鞠了好几个躬。村里有人说你心好，也有人看着水缸叹气。' },
            { label: '不借，我们自己也不够', effects: { unity: -2 }, reply: '邻村村长沉默地走了。夜里有人说：“要是哪天我们的井也干了呢？”' },
            { label: '用水换他们的粮食', effects: { water: -1, food: 2 }, reply: '你们换回来两袋粮食。邻村村长说：“公道。”' },
          ],
        },
      },
      { title: '第 4 周 · 烈日', event: { text: '连着七天大太阳，地里裂开了口子，庄稼蔫了一片。', effects: { food: -2 } } },
      {
        title: '第 5 周 · 半夜的水桶',
        dilemma: {
          who: '巡夜的大叔',
          say: '我昨晚看见有人半夜偷偷多打了两桶水。他家里有个生病的娃。你说，这事怎么办？',
          choices: [
            { label: '让他把水还回来', effects: { water: 1, unity: -1 }, reply: '水还回来了。那家人低着头，别的人看着也不好受。' },
            { label: '当作没看见', effects: { unity: -2 }, reply: '第二天夜里，又多了两家人去偷偷打水。' },
            { label: '开会定规矩：病人可以多领', effects: { unity: 2, water: -1 }, reply: '大家商量出了新规矩：家里有病人的，可以多领半桶。没有人再半夜去打水了。' },
          ],
        },
      },
    ],
  }),
  sim('🏝️', '荒岛上的 6 天', '生存', '你和一个同伴漂到了荒岛上，岛上有树林、小溪和海滩。路过的船最快 6 天后才会经过这里。每天你们只有力气做两件事。', {
    goal: '撑过 6 天，等到路过的船',
    meters: [
      { key: 'water', label: '水', emoji: '💧', init: 6 },
      { key: 'food', label: '食物', emoji: '🐟', init: 5 },
      { key: 'energy', label: '体力', emoji: '💪', init: 7 },
      { key: 'shelter', label: '住处', emoji: '⛺', init: 4 },
    ],
    upkeep: { water: -2, food: -2, energy: -1, shelter: -1 },
    picks: 2,
    actions: [
      { key: 'water', emoji: '🥥', label: '找水', desc: '去小溪打水、接露水', effects: { water: 4, energy: -1 } },
      { key: 'fish', emoji: '🎣', label: '捕鱼摘果', desc: '运气好能吃好几顿', effects: { food: 4, energy: -1 } },
      { key: 'hut', emoji: '🪵', label: '搭棚子', desc: '有个住处，夜里才不会冻着', effects: { shelter: 4, energy: -1 } },
      { key: 'fire', emoji: '🔥', label: '生火', desc: '把水烧开、把鱼烤熟，身上也暖和', effects: { water: 1, food: 1, energy: 1 } },
      { key: 'rest', emoji: '😴', label: '好好休息', desc: '什么都不干，攒力气', effects: { energy: 3 } },
    ],
    rounds: [
      { title: '第 1 天 · 上岸' },
      { title: '第 2 天 · 暴雨', event: { text: '半夜下起了暴雨，棚子被吹坏了一半。倒是接了不少雨水。', effects: { shelter: -3, water: 2 } } },
      {
        title: '第 3 天 · 同伴的主意',
        dilemma: {
          who: '同伴',
          say: '我饿得没力气了。要不我们把剩下的吃的一次吃完吧？吃饱了才有力气干活啊！',
          choices: [
            { label: '好，吃饱再说', effects: { food: -3, energy: 3 }, reply: '你们吃了这几天最饱的一顿，浑身是劲。可是装吃的的椰子壳空了。' },
            { label: '不行，要省着吃', effects: { energy: -1 }, reply: '同伴叹了口气，躺在沙滩上不想动。' },
            { label: '今天多吃一点点', effects: { food: -1, energy: 1 }, reply: '你们一人多吃了半条鱼。同伴说：“行吧，听你的。”' },
          ],
        },
      },
      { title: '第 4 天 · 扭伤了脚', event: { text: '你在礁石上滑了一跤，脚扭了，走路一瘸一拐。', effects: { energy: -2 } } },
      {
        title: '第 5 天 · 远处有船',
        dilemma: {
          who: '同伴',
          say: '快看，那边有船！太远了，他们看不见我们。把棚子点了吧，烟大，他们一定能看见！',
          choices: [
            { label: '把棚子点了', effects: { shelter: -4 }, reply: '浓烟升得很高。船好像停了一下……又开走了。今晚没有棚子了。' },
            { label: '不点，棚子要留着', effects: { energy: -1 }, reply: '你们拼命挥手、大喊，嗓子都哑了。船越走越远。' },
            { label: '只拆一半来烧', effects: { shelter: -2 }, reply: '烟不算大。船没有停，但你们还有半个棚子可以过夜。' },
          ],
        },
      },
      { title: '第 6 天 · 最后一天', event: { text: '海上起了大风，天气变冷了。', effects: { shelter: -1 } } },
    ],
  }),

  // ================================================================ 造物挑战
  make('🌉', '纸做的桥', '结构', '两张椅子隔开一段距离，中间是“悬崖”。你要搭一座桥，让一本书能稳稳地放在桥中间。', {
    goal: '用纸搭一座桥，桥中间放得住一本书',
    materials: ['A4 纸 20 张', '透明胶带一卷', '两张椅子（间隔 30 厘米）', '一本书'],
    rules: ['桥只能用纸和胶带做', '桥不能粘在椅子上', '书要放在两张椅子中间的位置'],
    test: '把书放上去，数到 10，桥没有塌',
    tools: [
      { title: '一张纸，三种样子', text: '拿一张纸，平着放、卷成筒、折成一道道波浪，分别试试能托住什么。同一张纸，哪一种最“硬”？' },
      { title: '看看纸箱的侧面', text: '找一个快递纸箱，看它被剪开的边：两层纸中间夹着什么形状？为什么不直接用一张厚纸？' },
      { title: '它是从哪儿塌的', text: '桥塌的时候，盯着看最先弯的是哪里：中间？两头？还是某一根？最先弯的地方，就是下一次要加强的地方。' },
    ],
  }),
  make('🚰', '把泥水变清', '自然', '野外没有自来水，只有一杯浑浊的泥水。你能做一个小装置，让倒进去的泥水流出来变清吗？（做出来的水只是看，不要喝。）', {
    goal: '做一个过滤器，让泥水流出来明显变清',
    materials: ['一个空塑料瓶（请大人帮忙剪开）', '小石子、沙子', '棉花或纱布、纸巾', '一杯泥水', '两个透明杯子'],
    rules: ['剪瓶子请大人帮忙', '过滤出来的水不能喝，只用来观察'],
    test: '把过滤前和过滤后的水放在一起，过滤后的明显更清',
    tools: [
      { title: '大的拦大的，小的拦小的', text: '泥水里有大颗的脏东西，也有很细的泥。石子之间的缝大，沙子之间的缝小，棉花的缝更小。想一想：水应该先经过谁，再经过谁？' },
      { title: '流得快好，还是慢好', text: '试一试：水哗地一下流过去，和一滴一滴慢慢流过去，哪一次更清？为什么？' },
      { title: '再过一遍会怎样', text: '把过滤出来的水再倒进去过滤一次，和第一次比有变化吗？这说明了什么？' },
    ],
  }),
  make('🥚', '护蛋行动', '结构', '一颗生鸡蛋要从高处掉下来。你能给它做一身“保护装备”，让它落地不碎吗？', {
    goal: '让一颗生鸡蛋从 1.5 米高掉到地上不碎',
    materials: ['生鸡蛋（多备几颗）', '纸、吸管、棉花、塑料袋、橡皮筋、胶带（有什么用什么）'],
    rules: ['装备要和鸡蛋一起掉下去', '在地上铺好报纸再试', '碎了也要打开看看是哪里先裂的'],
    test: '从 1.5 米（大约大人的肩膀高）放手，打开装备，蛋壳没有裂',
    tools: [
      { title: '让它落得慢一点', text: '一张纸和一个纸团同时放手，谁先落地？为什么？这对你的鸡蛋有什么用？' },
      { title: '让它撞得软一点', text: '跳到硬地上和跳到沙坑里，腿的感觉不一样。是什么让撞击变得“软”了？你手边哪些材料像沙坑？' },
      { title: '鸡蛋哪里最结实', text: '用手握住一颗鸡蛋的两头用力捏（在水池上方），再想想捏侧面会怎样。鸡蛋应该让哪一头先着地？' },
    ],
  }),
  make('✈️', '飞得最远的纸飞机', '飞行', '同样一张纸，有的飞机一出手就栽下去，有的能飞过整个客厅。你能折出一架比上一架飞得更远的吗？', {
    goal: '折一架纸飞机，比你自己上一次的纪录飞得更远',
    materials: ['A4 纸若干', '卷尺或者用脚步量', '一块空地'],
    rules: ['每次只改一个地方，这样才知道是哪里起了作用', '每架飞机飞 3 次，记最远的一次'],
    test: '量出最远距离，和上一次比',
    tools: [
      { title: '一次只改一样', text: '如果同时改了翅膀又改了机头，飞得远了，你知道是哪一个的功劳吗？科学家做实验时怎么办？' },
      { title: '头重还是尾重', text: '在机头夹一个回形针，再换到机尾试试。飞机的样子有什么变化？' },
      { title: '翅膀的后边', text: '把两边翅膀的后边缘轻轻往上翘一点，或者往下压一点，各飞一次。发生了什么？' },
    ],
  }),
  make('🗼', '最高的纸塔', '结构', '只用报纸和胶带，在桌上搭一座能自己站住的塔。能有多高？', {
    goal: '搭一座不用手扶、能自己站 10 秒的塔，越高越好',
    materials: ['旧报纸或 A4 纸 15 张', '胶带一卷', '尺子'],
    rules: ['塔不能靠着墙或别的东西', '塔不能粘在桌子上'],
    test: '松开手数到 10，塔还站着；量一量有多高',
    tools: [
      { title: '下面要比上面……', text: '看看铁塔、电视塔、大树：它们最下面和最上面，哪里更宽？为什么？' },
      { title: '软纸怎么变成柱子', text: '一张纸立不起来。把它卷紧成一根细筒呢？粗筒和细筒，哪个更不容易弯？' },
      { title: '三条腿和四条腿', text: '相机的支架为什么是三条腿？用纸筒试试三角形和四方形，推一推，哪个更不容易歪？' },
    ],
  }),

  // ================================================================ 大问题
  ask('🦖', '该不该把恐龙复活？', '科技', '科学家说，将来也许能用留下来的基因，把已经灭绝的动物重新带回世界上。', {
    question: '如果真的能做到，该不该把恐龙复活？',
    sides: ['应该', '不应该'],
    counters: [
      ['恐龙原来住的地方、吃的东西早就没有了。把它带回一个不属于它的世界，对它公平吗？', '如果复活的恐龙伤了人，这个责任该谁来负——恐龙，还是把它带回来的人？'],
      ['渡渡鸟是被人吃光才灭绝的。如果是人害的，我们欠不欠它一次机会？那恐龙和渡渡鸟有什么不一样？', '很多了不起的发明一开始都有人说“太危险，不该做”，比如飞机。怎么分清“危险所以不该做”和“危险但值得小心地做”？'],
    ],
    twist: '如果只复活一种不会伤人的小恐龙，而且只养在一座没有人的岛上，你的想法会变吗？',
  }),
  ask('🤖', 'AI 帮你写的作文，算不算你写的？', '科技', '你说了几句想法，AI 就帮你写出了一篇很漂亮的作文。', {
    question: '这篇作文，算不算是你写的？',
    sides: ['算', '不算'],
    counters: [
      ['如果是同桌替你写的，你会说“这是我写的”吗？AI 和同桌有什么不一样？', '老师读这篇作文，是想知道 AI 会写什么，还是想知道你是怎么想的？'],
      ['你用计算器算出来的答案，算不算你算的？用字典查到的字呢？AI 和它们有什么不一样？', '如果你一句一句告诉 AI 要怎么改，改了十遍才满意，这时候它算不算你的？'],
    ],
    twist: '如果每个人都用 AI 写作文，十年以后，还有人会自己写吗？这是好事还是坏事？',
  }),
  ask('🔌', '能不能关掉一个说“我害怕”的机器人？', '伦理', '你家的机器人陪了你三年。今天它坏了，要关机修理。关机前它说：“我害怕，关掉以后我还会是我吗？”', {
    question: '你觉得可以把它关掉吗？',
    sides: ['可以关', '不能关'],
    counters: [
      ['你怎么知道它说“害怕”只是程序在说话，而不是真的害怕？你又是怎么知道别人是真的害怕的？', '如果它记得和你在一起的每一天，修好以后这些全没了，这和“换了一个新的机器人”有什么区别？'],
      ['闹钟每天都会“叫”，你关掉它的时候会难过吗？机器人和闹钟的区别到底在哪里？', '如果不关机修理，它会越来越坏，最后彻底动不了。不关，真的是对它好吗？'],
    ],
    twist: '如果关机前可以把它的记忆全部存下来，修好再放回去，你的想法会变吗？',
  }),
  ask('🎁', '为了让朋友开心说个小谎，对吗？', '伦理', '好朋友送了你一份生日礼物，是她自己画了很久的画。可你其实不太喜欢。她问你：“喜欢吗？”', {
    question: '你说“喜欢”，这样对吗？',
    sides: ['对', '不对'],
    counters: [
      ['如果以后她每年都送你画，你每年都要说“喜欢”吗？这个小谎要说到什么时候？', '如果有一天她发现你其实不喜欢，她会更难过，还是没那么难过？'],
      ['她花了那么久画这幅画。你说“不喜欢”，是在对她诚实，还是只是让自己心里舒服？', '有没有一句话，既是真话，又不会让她难过？如果有，那还需要说谎吗？'],
    ],
    twist: '如果换成是你画了很久的画送给别人，你希望听到真话，还是好听的话？',
  }),
  ask('🦁', '该不该有动物园？', '自然', '动物园里的狮子不用自己找吃的，也没有敌人，可是它一辈子都住在围栏里。', {
    question: '你觉得世界上应该有动物园吗？',
    sides: ['应该有', '不应该有'],
    counters: [
      ['如果有人对你说：“给你吃不完的好东西，永远不用上学，但你一辈子不能出这间屋子。”你愿意吗？', '我们去动物园是为了看动物。动物有没有同意被我们看？'],
      ['有些动物在野外只剩几十只了，动物园在帮它们生宝宝。没有动物园，它们可能就没了。这怎么办？', '很多孩子是在动物园里第一次看见真的大象，才开始想保护它们。只看视频，会有一样的感觉吗？'],
    ],
    twist: '如果动物园变成一大片没有笼子的保护区，人只能坐在车里远远地看，你的想法会变吗？',
  }),
  ask('🧬', '该不该在出生前把病“改掉”？', '科技', '有些病是从基因里带来的，出生以后很难治。将来医生也许能在宝宝出生前，把这个基因改好。', {
    question: '如果能做到，该不该改？',
    sides: ['该改', '不该改'],
    counters: [
      ['今天改的是一种重病。明天有人想改成“更高”“更聪明”，行不行？线应该画在哪里？', '改基因很贵。如果只有有钱的人改得起，会发生什么？'],
      ['如果你就是那个会生病的孩子，你希望爸爸妈妈当时改了，还是没改？', '打疫苗也是提前防病，我们为什么觉得打疫苗可以？改基因和打疫苗的区别在哪里？'],
    ],
    twist: '如果改掉的不是病，而是“近视”这样不算病的小麻烦呢？',
  }),
];

/** 大问题：助手的反问（step 0、1 是从对面提出的问题，step 2 是新情况） */
const quote = (s: string) => (s.length > 16 ? `${s.slice(0, 16)}…` : s);
export function labAskReplyText(c: LabChallenge, p: { side: string; step: number; text: string }): string {
  const def = c.ask!;
  const idx = def.sides.indexOf(p.side);
  const ack = p.text ? `你说“${quote(p.text)}”。` : '';
  if (p.step >= 2) return `${ack}再给你一个新情况：${def.twist}`;
  // 还没想好：两边各听一个问题
  const q = idx >= 0 ? def.counters[idx][p.step] : def.counters[p.step % def.sides.length][0];
  return `${ack}${p.step === 0 ? (idx >= 0 ? '我来站到你对面：' : '那我两边各问你一个：') : '再换一个角度：'}${q}`;
}

// ---------------------------------------------------------------- 小米做过的尝试（演示作品集）
const now = Math.floor(Date.now() / 1000);
const day = 86400;
const DINO = labChallenges.find((c) => c.title.startsWith('该不该把恐龙'))!;
const BRIDGE = labChallenges.find((c) => c.title === '纸做的桥')!;
export const labAttempts: LabAttempt[] = [
  {
    id: 1,
    child_id: 1,
    challenge_id: 1,
    kind: 'sim',
    no: 1,
    status: 'done',
    sim: {
      rounds: [
        { picks: ['farm', 'party'], meters: { water: 3, food: 7, power: 4, mood: 8 } },
        { picks: ['ice', 'farm'], meters: { water: 4, food: 9, power: 0, mood: 7 } },
      ],
      outcome: 'collapsed',
      broke: 'power',
      lesson: '我一直在弄吃的和水，没管电。沙尘暴一来电就没了。下次要先修太阳能板。',
    },
    created_on: now - day * 6,
    modified_on: now - day * 6,
  },
  {
    id: 2,
    child_id: 1,
    challenge_id: 1,
    kind: 'sim',
    no: 2,
    status: 'done',
    sim: {
      rounds: [
        { picks: ['solar', 'ice'], meters: { water: 8, food: 4, power: 7, mood: 5 } },
        { picks: ['farm', 'solar'], meters: { water: 5, food: 6, power: 8, mood: 4 } },
        { picks: ['farm', 'party'], dilemma: { choice: '只给一半的量', reason: '水不能给太多，但是我想知道实验行不行。' }, meters: { water: 1, food: 7, power: 8, mood: 6 } },
        { picks: ['ice', 'solar'], meters: { water: 3, food: 3, power: 10, mood: 5 } },
        { picks: ['ice', 'party'], dilemma: { choice: '同意，每周视频', reason: '大家想家了会没力气干活。' }, meters: { water: 5, food: 0, power: 6, mood: 10 } },
      ],
      outcome: 'collapsed',
      broke: 'food',
      lesson: '这次电够了，可是我光顾着挖冰和开联欢会，吃的一点点没了。原来不能等快没了才去补。',
    },
    created_on: now - day * 5,
    modified_on: now - day * 5,
  },
  {
    id: 3,
    child_id: 1,
    challenge_id: BRIDGE.id,
    kind: 'make',
    no: 1,
    status: 'done',
    make: { plan: '把 20 张纸叠在一起，用胶带粘成一块厚板。', tools: [], result: 'fail', what: '书一放上去，纸板中间就弯下去掉了。', broke: '中间先弯的，两头没事。', next: '叠厚没有用，我想试试把纸卷起来。', photo: '' },
    created_on: now - day * 4,
    modified_on: now - day * 4,
  },
  {
    id: 4,
    child_id: 1,
    challenge_id: BRIDGE.id,
    kind: 'make',
    no: 2,
    status: 'done',
    make: { plan: '卷 10 根纸筒并排粘在一起，上面再铺两张纸。', tools: [0], result: 'ok', what: '书放上去没塌！数到了 10。后来放了两本也可以，第三本的时候歪了。', broke: '纸筒滚开了，胶带没粘牢。', next: '在纸筒下面横着再加两根，不让它们滚。', photo: '' },
    created_on: now - day * 3,
    modified_on: now - day * 3,
  },
  {
    id: 5,
    child_id: 1,
    challenge_id: DINO.id,
    kind: 'ask',
    no: 1,
    status: 'done',
    ask: {
      side: '应该',
      turns: [
        { role: 'child', text: '应该。因为我想看真的恐龙，而且恐龙是被小行星害死的，很可怜。' },
        { role: 'ai', text: '你说“因为我想看真的恐龙，而且恐龙是被…”。我来站到你对面：恐龙原来住的地方、吃的东西早就没有了。把它带回一个不属于它的世界，对它公平吗？' },
        { role: 'child', text: '可以给它造一个很大的公园，种它吃的树。' },
        { role: 'ai', text: '你说“可以给它造一个很大的公园，种它吃…”。再换一个角度：如果复活的恐龙伤了人，这个责任该谁来负——恐龙，还是把它带回来的人？' },
        { role: 'child', text: '是把它带回来的人。恐龙不知道自己做错了。' },
        { role: 'ai', text: '你说“是把它带回来的人。恐龙不知道自己做…”。再给你一个新情况：如果只复活一种不会伤人的小恐龙，而且只养在一座没有人的岛上，你的想法会变吗？' },
        { role: 'child', text: '那样更好。我现在觉得大的恐龙不应该复活，小的可以。' },
      ],
      final: 'change',
      final_side: '不应该',
    },
    created_on: now - day * 2,
    modified_on: now - day * 2,
  },
];
