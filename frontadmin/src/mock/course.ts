/**
 * 课程库演示数据：三年级上册 语文（统编版）/ 数学（人教版）/ 英语（人教 PEP）
 *
 * 单元与篇目按 2025~2026 学年在用的新教材目录整理；现代课文只放篇名，古诗文放公版原文。
 * 单元要点、知识点和英语句型是教研整理的参考，不是教材原文，家长和老师可以在课程库里修改。
 * 数学“综合与实践”不编单元号；单元序号按目录顺序编排，请对照课本核对。
 */
import type { CourseBook, CourseLesson, CoursePoint, CourseUnit, LessonKind, PointKind } from '@/api/course';
import type { Question } from '@/api/practice';

const T0 = Math.floor(Date.now() / 1000) - 86400 * 40;

/** 知识点：[类型, 标题, 要求, 条目?, 分钟?, 等级?] */
type P = [PointKind, string, string, string[]?, number?, (1 | 2 | 3)?];
interface L {
  kind: LessonKind;
  no?: string;
  title: string;
  optional?: boolean;
  author?: string;
  content?: string;
  points?: P[];
}
interface U {
  no: string;
  title: string;
  goal: string;
  weeks: number;
  lessons?: L[];
  points?: P[];
}
interface B extends Pick<CourseBook, 'edition' | 'version' | 'subject' | 'grade' | 'term' | 'title' | 'cover'> {
  units: U[];
}

// ---------------------------------------------------------------- 语文
const poem = (title: string, author: string, lines: string) => ({ title, author, lines });
const WANG_DONGTING = poem('望洞庭', '[唐] 刘禹锡', '湖光秋月两相和，潭面无风镜未磨。遥望洞庭山水翠，白银盘里一青螺。');
const SHAN_XING = poem('山行', '[唐] 杜牧', '远上寒山石径斜，白云生处有人家。停车坐爱枫林晚，霜叶红于二月花。');
const YESHU = poem('夜书所见', '[宋] 叶绍翁', '萧萧梧叶送寒声，江上秋风动客情。知有儿童挑促织，夜深篱落一灯明。');
const LU_ZHAI = poem('鹿柴', '[唐] 王维', '空山不见人，但闻人语响。返景入深林，复照青苔上。');
const TIANMEN = poem('望天门山', '[唐] 李白', '天门中断楚江开，碧水东流至此回。两岸青山相对出，孤帆一片日边来。');
const XIHU = poem('饮湖上初晴后雨', '[宋] 苏轼', '水光潋滟晴方好，山色空蒙雨亦奇。欲把西湖比西子，淡妆浓抹总相宜。');
const poemsContent = (...ps: ReturnType<typeof poem>[]) => ps.map((p) => `${p.title}\n${p.author}\n${p.lines}`).join('\n\n');
const recite = (p: ReturnType<typeof poem>): P => ['recite', `背诵《${p.title}》`, `先借助注释说说诗句的意思，再分句背诵，最后背给家长听（${p.author}）`, [p.lines], 10, 2];
const chars = (title: string): P => ['chars', `《${title}》生字词`, '认读本课生字，书写会写字（注意笔顺和间架结构），给生字组词', [], 15, 1];
const readText = (title: string, need: string): P => ['read', `朗读《${title}》`, need, [], 10, 1];

const CHINESE: B = {
  edition: '统编版',
  version: '2024 年审定 · 2026 秋',
  subject: 'chinese',
  grade: 3,
  term: 1,
  title: '语文 三年级上册',
  cover: '📖',
  units: [
    {
      no: '第一单元',
      title: '多彩的校园生活',
      goal: '阅读时关注有新鲜感的词语和句子；试着写出一个人的特点（参考）',
      weeks: 2,
      lessons: [
        { kind: 'text', no: '1', title: '大青树下的小学', points: [chars('大青树下的小学'), readText('大青树下的小学', '正确、流利地朗读课文，圈出读起来有新鲜感的词句，说说为什么喜欢')] },
        { kind: 'text', no: '2', title: '花的学校', points: [chars('花的学校'), readText('花的学校', '有感情地朗读，找出把花当作孩子来写的句子，体会想象')] },
        { kind: 'text', no: '3', title: '不懂就要问', optional: true, points: [['comprehend', '读懂《不懂就要问》', '默读课文，说说主人公为什么要问、问了以后怎样，联系自己说说遇到不懂的问题怎么办', [], 10, 1]] },
        { kind: 'oral', title: '口语交际：我的暑假生活', points: [['oral', '讲讲我的暑假生活', '选一件暑假里印象深的事，按顺序讲给家长听，说清楚时间、地点、做了什么', [], 10, 2]] },
        { kind: 'writing', title: '习作：猜猜他是谁', points: [['write', '习作：猜猜他是谁', '选一位同学，写出他外貌、性格或爱好上的一两个特点，不写名字，读给家长猜', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
    {
      no: '第二单元',
      title: '金秋时节',
      goal: '运用多种方法理解难懂的词语；学习写日记（参考）',
      weeks: 2,
      lessons: [
        { kind: 'poem', no: '4', title: '古诗三首', author: '刘禹锡 / 杜牧 / 叶绍翁', content: poemsContent(WANG_DONGTING, SHAN_XING, YESHU), points: [recite(WANG_DONGTING), recite(SHAN_XING), recite(YESHU)] },
        { kind: 'text', no: '5', title: '铺满金色巴掌的水泥道', points: [chars('铺满金色巴掌的水泥道'), ['words', '理解难懂的词语', '用联系上下文、看插图、生活经验等方法理解课文中难懂的词语，说给家长听', [], 10, 2]] },
        { kind: 'text', no: '6', title: '秋天的雨', points: [chars('秋天的雨'), readText('秋天的雨', '有感情地朗读，找出写秋天颜色的句子，摘抄喜欢的词语')] },
        { kind: 'text', no: '7', title: '听听，秋的声音', optional: true, points: [['read', '朗读《听听，秋的声音》', '读出诗歌的节奏，说说你听到过哪些秋天的声音，仿照课文说一两句', [], 10, 3]] },
        { kind: 'writing', title: '习作：写日记', points: [['write', '学写日记', '了解日记的格式（日期、星期、天气），写一篇日记，记一件今天的事或看到的景物', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
    {
      no: '第三单元',
      title: '预测',
      goal: '一边读一边预测，顺着故事情节去猜想；尝试续编故事（阅读策略单元，参考）',
      weeks: 2,
      lessons: [
        { kind: 'text', no: '8', title: '总也倒不了的老屋', points: [chars('总也倒不了的老屋'), ['comprehend', '边读边预测', '读到旁批处停下来，猜猜接下来会发生什么，说说根据是什么，再读下去验证', [], 15, 2]] },
        { kind: 'text', no: '9', title: '犟龟', optional: true, points: [['comprehend', '读《犟龟》，预测故事发展', '用学过的预测方法自己读，读完说说哪些地方猜对了、哪些和想的不一样', [], 10, 2]] },
        { kind: 'text', no: '10', title: '小狗学叫', optional: true, points: [['comprehend', '给《小狗学叫》预测结局', '读到故事中间停下，自己编一个结局讲给家长听，再和课文的几种结局比一比', [], 10, 3]] },
        { kind: 'oral', title: '口语交际：名字里的故事', points: [['oral', '讲讲我名字的由来', '问问家长自己名字的意思和来历，讲给家人听，也听听别人名字里的故事', [], 10, 1]] },
        { kind: 'writing', title: '习作：续写故事', points: [['write', '习作：续写故事', '看图了解故事开头，展开想象续写故事，写清楚后来发生了什么', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
    {
      no: '第四单元',
      title: '奇妙的童话',
      goal: '感受童话丰富的想象；试着自己编童话（参考）',
      weeks: 2,
      lessons: [
        { kind: 'text', no: '11', title: '宝葫芦的秘密（节选）', points: [chars('宝葫芦的秘密'), ['comprehend', '感受童话的想象', '说说宝葫芦有什么本领，如果你有一个宝葫芦想用它做什么、可能带来什么麻烦', [], 10, 2]] },
        { kind: 'text', no: '12', title: '在牛肚子里旅行', points: [chars('在牛肚子里旅行'), ['comprehend', '画出“旅行”路线', '按顺序说说红头在牛肚子里经过了哪些地方，体会青头是怎样帮助朋友的', [], 15, 2]] },
        { kind: 'text', no: '13', title: '一块奶酪', points: [chars('一块奶酪'), ['comprehend', '读懂蚂蚁队长', '找出蚂蚁队长心理变化的句子，说说他是个怎样的队长', [], 10, 2]] },
        { kind: 'writing', title: '习作：我来编童话', points: [['write', '习作：我来编童话', '选几个词语（角色、时间、地点）展开想象，编一个完整的童话故事', [], 15, 3]] },
        { kind: 'garden', title: '语文园地' },
        { kind: 'reading', title: '快乐读书吧：在那奇妙的王国里', points: [['read', '童话整本书阅读', '选一本童话书，每天读 15 分钟，记下喜欢的角色和情节，和家长交流', [], 15, 3]] },
      ],
    },
    {
      no: '第五单元',
      title: '留心观察',
      goal: '体会作者是怎样留心观察周围事物的；仔细观察，把观察所得写下来（习作单元，参考）',
      weeks: 2,
      lessons: [
        { kind: 'text', no: '14', title: '搭船的鸟', points: [chars('搭船的鸟'), ['comprehend', '找找作者的观察', '画出作者观察翠鸟外形和捕鱼动作的句子，说说从哪里看出观察得很仔细', [], 10, 2]] },
        { kind: 'text', no: '15', title: '金色的草地', points: [chars('金色的草地'), ['comprehend', '草地为什么会变颜色', '读课文，说说草地早上、中午、傍晚的颜色和原因，体会连续观察的好处', [], 10, 2]] },
        { kind: 'writing', title: '习作：我们眼中的缤纷世界', points: [['write', '观察一种事物并写下来', '选一种植物、动物或场景连续观察几天，调动多种感官，把观察到的写下来（可参考习作例文）', [], 15, 3]] },
      ],
    },
    {
      no: '第六单元',
      title: '祖国山河',
      goal: '借助关键语句理解一段话的意思；习作时试着围绕一个意思写（参考）',
      weeks: 2,
      lessons: [
        { kind: 'text', no: '16', title: '富饶的西沙群岛', points: [chars('富饶的西沙群岛'), ['comprehend', '找关键句', '找出每个自然段的关键句，说说这一段围绕这句话写了什么', [], 10, 2]] },
        { kind: 'text', no: '17', title: '海滨小城', points: [chars('海滨小城'), ['comprehend', '借助关键句理解段意', '读课文后半部分，用关键句说说小城的特点', [], 10, 2]] },
        { kind: 'text', no: '18', title: '美丽的小兴安岭', points: [chars('美丽的小兴安岭'), readText('美丽的小兴安岭', '按春夏秋冬的顺序朗读，说说每个季节有什么景物')] },
        { kind: 'text', no: '19', title: '香港，璀璨的明珠', optional: true, points: [['comprehend', '读《香港，璀璨的明珠》', '默读课文，借助关键句说说香港为什么被称为“璀璨的明珠”', [], 10, 3]] },
        { kind: 'writing', title: '习作：这儿真美', points: [['write', '习作：这儿真美', '选一处自己熟悉的地方，围绕一个意思写，把景物的美写出来', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
    {
      no: '第七单元',
      title: '我与自然',
      goal: '感受课文生动的语言，积累喜欢的语句；有想法可以写下来（参考）',
      weeks: 2,
      lessons: [
        { kind: 'poem', no: '20', title: '古诗三首', author: '王维 / 李白 / 苏轼', content: poemsContent(LU_ZHAI, TIANMEN, XIHU), points: [recite(LU_ZHAI), recite(TIANMEN), recite(XIHU)] },
        { kind: 'text', no: '21', title: '大自然的声音', points: [chars('大自然的声音'), readText('大自然的声音', '有感情地朗读，体会风、水、动物的声音写得生动在哪里，积累喜欢的语句')] },
        { kind: 'text', no: '22', title: '读不完的大书', points: [chars('读不完的大书'), ['comprehend', '大自然这本书', '说说作者从大自然这本“书”里读到了什么，你也读读身边的大自然', [], 10, 2]] },
        { kind: 'oral', title: '口语交际：身边的“小事”', points: [['oral', '说说身边的“小事”', '观察生活里值得表扬或需要改进的小事，说清楚自己的看法和理由', [], 10, 1]] },
        { kind: 'writing', title: '习作：我有一个想法', points: [['write', '习作：我有一个想法', '针对生活中的一个现象，写清楚现象、自己的想法和改进的办法', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
    {
      no: '第八单元',
      title: '美好品质',
      goal: '了解故事的主要内容；体会人物的美好品质（参考）',
      weeks: 2,
      lessons: [
        {
          kind: 'poem',
          no: '23',
          title: '司马光',
          author: '文言文',
          content: '群儿戏于庭，一儿登瓮，足跌没水中。众皆弃去，光持石击瓮破之，水迸，儿得活。',
          points: [
            ['recite', '背诵《司马光》', '借助注释和插图说说每句话的意思，按停顿朗读，再背诵', ['群儿戏于庭，一儿登瓮，足跌没水中。众皆弃去，光持石击瓮破之，水迸，儿得活。'], 10, 2],
            ['comprehend', '用自己的话讲《司马光》', '不看书，用自己的话把故事讲给家长听，说说司马光是个怎样的孩子', [], 10, 2],
          ],
        },
        { kind: 'text', no: '24', title: '一定要争气', points: [chars('一定要争气'), ['comprehend', '说说故事的主要内容', '抓住起因、经过、结果，用几句话说说课文讲了什么', [], 10, 2]] },
        { kind: 'text', no: '25', title: '手术台就是阵地', points: [chars('手术台就是阵地'), ['comprehend', '体会人物品质', '找出描写人物动作、语言的句子，说说从中感受到人物怎样的品质', [], 10, 2]] },
        { kind: 'text', no: '26', title: '一个粗瓷大碗', optional: true, points: [['comprehend', '读《一个粗瓷大碗》', '默读课文，说说故事的主要内容和你的感受', [], 10, 3]] },
        { kind: 'oral', title: '口语交际：请教', points: [['oral', '学会请教', '想一个想弄明白的问题去请教家长或长辈，注意礼貌，没听懂要追问', [], 10, 1]] },
        { kind: 'writing', title: '习作：那次经历真难忘', points: [['write', '习作：那次经历真难忘', '写一次难忘的经历，把事情的经过写清楚，写出当时的感受', [], 15, 2]] },
        { kind: 'garden', title: '语文园地' },
      ],
    },
  ],
};

// ---------------------------------------------------------------- 数学（练习条目写成“算式=答案”，排课时生成填空题）
const MATH: B = {
  edition: '人教版',
  version: '2024 年审定 · 2025 秋起使用',
  subject: 'math',
  grade: 3,
  term: 1,
  title: '数学 三年级上册',
  cover: '🔢',
  units: [
    {
      no: '第一单元',
      title: '观察物体',
      goal: '从不同方向观察物体，辨认看到的形状；能根据看到的形状摆出简单的立体图形（参考）',
      weeks: 1,
      points: [
        ['concept', '从不同方向观察物体', '用家里的盒子、杯子，从前面、侧面、上面看一看，画出看到的形状', [], 10, 1],
        ['concept', '根据看到的形状摆小正方体', '用积木（或骰子）按给出的“前面 / 上面看到的形状”摆一摆，想想有几种摆法', [], 15, 2],
      ],
    },
    {
      no: '第二单元',
      title: '混合运算',
      goal: '掌握两三步混合运算的运算顺序（含小括号），用混合运算解决问题（参考）',
      weeks: 3,
      points: [
        ['calc', '同级运算：从左往右算', '只有加减或只有乘除的算式，从左往右依次计算，先说顺序再算', ['48 - 15 + 22=55', '6 × 8 ÷ 4=12', '90 ÷ 9 × 7=70'], 10, 1],
        ['calc', '先乘除，后加减', '有乘除又有加减的算式，先算乘除再算加减；用脱式写出每一步', ['36 + 4 × 6=60', '50 - 42 ÷ 7=44', '8 × 5 + 18 ÷ 3=46'], 15, 2],
        ['calc', '有小括号先算括号里的', '比较有无括号时运算顺序和结果的不同', ['(36 + 4) × 6=240', '(50 - 42) ÷ 4=2', '72 ÷ (3 + 5)=9'], 15, 2],
        ['solve', '用混合运算解决问题', '先说清楚先求什么、再求什么，列分步式后改写成综合算式', [], 15, 3],
      ],
    },
    {
      no: '第三单元',
      title: '毫米、分米和千米',
      goal: '认识长度单位毫米、分米、千米，建立长度观念，会进行简单换算和估测（参考）',
      weeks: 1,
      points: [
        ['measure', '认识毫米和分米', '用尺子量一量橡皮、书本的长和厚，说说 1 毫米、1 分米大约有多长', ['1 分米 =（ ）厘米=10', '3 厘米 =（ ）毫米=30', '50 毫米 =（ ）厘米=5'], 15, 1],
        ['measure', '认识千米', '和家长走 100 米数一数步数，估一估走 1 千米要多少步、多长时间', ['2 千米 =（ ）米=2000', '5000 米 =（ ）千米=5'], 10, 2],
        ['solve', '长度的估测与计算', '给生活中的物体选合适的长度单位，解决与路程有关的简单问题', [], 10, 2],
      ],
    },
    {
      no: '',
      title: '综合与实践：曹冲称象的故事',
      goal: '在故事中体会“等量替换”“化整为零”的思想，动手称一称、比一比（参考）',
      weeks: 1,
      points: [['solve', '曹冲称象的办法', '读曹冲称象的故事，说说曹冲是怎样称出大象重量的；用替换的办法比较两样东西的轻重', [], 15, 2]],
    },
    {
      no: '第四单元',
      title: '多位数乘一位数',
      goal: '会口算整十、整百数乘一位数，会笔算多位数乘一位数并能估算（参考）',
      weeks: 3,
      points: [
        ['calc', '口算：整十、整百数乘一位数', '想乘法口诀，再看末尾有几个 0', ['40 × 6=240', '300 × 3=900', '200 × 5=1000'], 10, 1],
        ['calc', '笔算：两三位数乘一位数', '相同数位对齐，从个位乘起，哪一位满几十就向前一位进几', ['123 × 3=369', '246 × 4=984', '157 × 6=942'], 15, 2],
        ['calc', '因数中间或末尾有 0 的乘法', '0 和任何数相乘都得 0，注意进位要加上', ['305 × 4=1220', '260 × 3=780', '408 × 5=2040'], 15, 2],
        ['solve', '估算与解决问题', '把多位数看作整十、整百数估一估，判断结果是否合理', [], 15, 3],
      ],
    },
    {
      no: '',
      title: '综合与实践：数字编码',
      goal: '了解数字编码在生活中的应用，尝试设计简单的编码（参考）',
      weeks: 1,
      points: [['concept', '生活中的数字编码', '了解邮政编码、身份证号码中数字的含义，为家里的书或同学设计一个编号', [], 15, 2]],
    },
    {
      no: '第五单元',
      title: '线和角',
      goal: '认识线段、射线、直线和角，会比较角的大小（参考）',
      weeks: 2,
      points: [
        ['concept', '线段、射线和直线', '说说三种线有几个端点、能不能量长度，找找生活中的例子', [], 10, 1],
        ['concept', '认识角', '找找身边的角，指出角的顶点和边，用两根小棒做一个角', [], 10, 1],
        ['concept', '比较角的大小', '用活动角体会角的大小和边张开的大小有关、和边的长短无关', [], 15, 2],
      ],
    },
    {
      no: '第六单元',
      title: '分数的初步认识',
      goal: '初步认识几分之一、几分之几，会比较简单分数的大小，会计算同分母分数加减（参考）',
      weeks: 2,
      points: [
        ['concept', '认识几分之一', '折一折、涂一涂：把一张纸平均分成 2 份、4 份，每份是它的几分之一', [], 10, 1],
        ['concept', '比较几分之一的大小', '同样大的饼，平均分的份数越多，每份越小', [], 10, 2],
        ['concept', '认识几分之几', '用图形表示 3/4、2/5，说说分子、分母各表示什么', [], 10, 2],
        ['calc', '同分母分数加减法', '分母不变，分子相加减', ['1/5 + 2/5=3/5', '3/7 + 2/7=5/7', '5/8 - 3/8=2/8'], 15, 2],
        ['solve', '分数的简单应用', '把一些物体看作一个整体，求它的几分之一是多少', [], 15, 3],
      ],
    },
    {
      no: '第七单元',
      title: '复习与关联',
      goal: '整理本学期所学，把知识联系起来（参考）',
      weeks: 2,
      points: [['solve', '整理本学期知识', '用思维导图整理混合运算、乘法、长度单位、线和角、分数，挑错题本里的题再做一遍', [], 15, 2]],
    },
  ],
};

// ---------------------------------------------------------------- 英语（单词条目“单词|释义|emoji”，句型条目为整句）
const enUnit = (no: string, title: string, goal: string, words: string[][], sentences: string[], project: string): U => ({
  no,
  title,
  goal,
  weeks: 2,
  lessons: [
    {
      kind: 'part',
      title: 'Part A',
      points: [
        ['words', `${title}：单词（一）`, '听读单词，认读并会说，指着实物或图片说出单词', words.slice(0, Math.ceil(words.length / 2)).map((w) => w.join('|')), 10, 1],
        ['read', `${title}：课文精读`, '打开「英语精读」读本单元的课文：先开着词义读懂每一句，再从头朗读一遍，把不会的词标出来', [], 10, 2],
      ],
    },
    {
      kind: 'part',
      title: 'Part B',
      points: [
        ['words', `${title}：单词（二）`, '听读单词，认读并会说，和家长玩“我说你指”', words.slice(Math.ceil(words.length / 2)).map((w) => w.join('|')), 10, 1],
        ['sentence', `${title}：常用句型`, '跟读句子，和家长用句型进行问答', sentences, 15, 2],
      ],
    },
    { kind: 'part', title: 'Part C · Project', points: [['oral', `${title}：Project`, project, [], 15, 3]] },
  ],
});

const ENGLISH: B = {
  edition: '人教 PEP',
  version: '三年级起点 · 2024 秋新教材',
  subject: 'english',
  grade: 3,
  term: 1,
  title: '英语 三年级上册',
  cover: '🔤',
  units: [
    enUnit(
      'Unit 1',
      'Making friends',
      '用英语打招呼、介绍自己，认识身体部位，学做好朋友（参考）',
      [
        ['name', '名字', '🏷️'],
        ['friend', '朋友', '🧒'],
        ['nice', '友好的', '😊'],
        ['share', '分享', '🤝'],
        ['ear', '耳朵', '👂'],
        ['eye', '眼睛', '👁️'],
        ['mouth', '嘴', '👄'],
        ['hand', '手', '✋'],
      ],
      ["Hello! I'm Mimi.", "What's your name?", 'Nice to meet you.'],
      '做一张交友卡片：画上自己，写上名字，用英语向家人介绍自己',
    ),
    enUnit(
      'Unit 2',
      'Different families',
      '介绍家庭成员，说说自己的家（参考）',
      [
        ['mum', '妈妈', '👩'],
        ['dad', '爸爸', '👨'],
        ['grandma', '奶奶；姥姥', '👵'],
        ['grandpa', '爷爷；姥爷', '👴'],
        ['sister', '姐；妹', '👧'],
        ['brother', '哥；弟', '👦'],
        ['baby', '婴儿', '👶'],
        ['family', '家庭', '👨‍👩‍👧'],
      ],
      ['This is my family.', 'This is my mum.', 'I have a big family.'],
      '画一棵家庭树，用 This is my … 向家人介绍每位成员',
    ),
    enUnit(
      'Unit 3',
      'Amazing animals',
      '认识常见动物，说说喜欢的动物（参考）',
      [
        ['dog', '狗', '🐶'],
        ['cat', '猫', '🐱'],
        ['rabbit', '兔', '🐰'],
        ['bird', '鸟', '🐦'],
        ['panda', '大熊猫', '🐼'],
        ['monkey', '猴子', '🐵'],
        ['tiger', '老虎', '🐯'],
        ['elephant', '大象', '🐘'],
      ],
      ['I like dogs.', "What's this? It's a panda.", "It's cute."],
      '做一本小小动物书：每页画一种动物，写上单词，读给家人听',
    ),
    enUnit(
      'Unit 4',
      'Plants around us',
      '认识身边的植物和水果（参考）',
      [
        ['apple', '苹果', '🍎'],
        ['banana', '香蕉', '🍌'],
        ['orange', '橙子', '🍊'],
        ['grape', '葡萄', '🍇'],
        ['farm', '农场', '🚜'],
        ['school', '学校', '🏫'],
      ],
      ["What's this? It's an apple.", 'I like bananas.'],
      '观察家里或小区的一种植物，画下来并用英语说出它的名字和颜色',
    ),
    enUnit(
      'Unit 5',
      'The colourful world',
      '说出常见的颜色，描述物体的颜色（参考）',
      [
        ['red', '红色', '🟥'],
        ['yellow', '黄色', '🟨'],
        ['blue', '蓝色', '🟦'],
        ['green', '绿色', '🟩'],
        ['black', '黑色', '⬛'],
        ['white', '白色', '⬜'],
      ],
      ['What colour is it?', "It's red."],
      '画一道彩虹，给每种颜色标上英语单词，讲给家人听',
    ),
    enUnit(
      'Unit 6',
      'Useful numbers',
      '会说 1~10，用数字解决生活中的小问题（参考）',
      [
        ['one', '一', '1️⃣'],
        ['two', '二', '2️⃣'],
        ['three', '三', '3️⃣'],
        ['four', '四', '4️⃣'],
        ['five', '五', '5️⃣'],
        ['six', '六', '6️⃣'],
        ['seven', '七', '7️⃣'],
        ['eight', '八', '8️⃣'],
        ['nine', '九', '9️⃣'],
        ['ten', '十', '🔟'],
      ],
      ['How many apples?', 'I have ten pencils.'],
      '找出家里的电话号码、门牌号，用英语读出来',
    ),
    {
      no: 'Revision',
      title: 'Being a good guest',
      goal: '综合复习本册内容：做一个有礼貌的小客人（参考）',
      weeks: 1,
      points: [['oral', '复习：做一个有礼貌的小客人', '和家长模拟做客：打招呼、介绍家人、说说喜欢的东西和颜色，把本册的句子用起来', [], 15, 2]],
    },
  ],
};

// ---------------------------------------------------------------- 展开成表
/** 国家中小学智慧教育平台教材专区；管理员可以换成具体某一册的地址 */
export const EBOOK_HOME = 'https://basic.smartedu.cn/tchMaterial';
export const courseBooks: CourseBook[] = [];
export const courseUnits: CourseUnit[] = [];
export const courseLessons: CourseLesson[] = [];
export const coursePoints: CoursePoint[] = [];

const toPoint = (p: P, unit_id: number, lesson_id: number, sort: number): CoursePoint => ({
  id: coursePoints.length + 1,
  unit_id,
  lesson_id,
  kind: p[0],
  title: p[1],
  detail: p[2],
  items: p[3] ?? [],
  minutes: p[4] ?? 10,
  level: p[5] ?? 1,
  sort,
});

[CHINESE, MATH, ENGLISH].forEach(({ units, ...b }, bi) => {
  const book_id = bi + 1;
  courseBooks.push({ ...b, id: book_id, ebook_url: EBOOK_HOME, status: 1, sort: bi, created_on: T0, owner_id: 0 });
  units.forEach((u, ui) => {
    const unit_id = courseUnits.length + 1;
    courseUnits.push({ id: unit_id, book_id, no: u.no, title: u.title, goal: u.goal, weeks: u.weeks, sort: ui });
    let ps = 0;
    (u.points ?? []).forEach((p) => coursePoints.push(toPoint(p, unit_id, 0, ps++)));
    (u.lessons ?? []).forEach((l, li) => {
      const lesson_id = courseLessons.length + 1;
      courseLessons.push({ id: lesson_id, unit_id, kind: l.kind, no: l.no ?? '', title: l.title, optional: !!l.optional, author: l.author ?? '', content: l.content ?? '', page: null, sort: li });
      (l.points ?? []).forEach((p) => coursePoints.push(toPoint(p, unit_id, lesson_id, ps++)));
    });
  });
});

/** 一本书的知识点按 单元 → 课 → 知识点 的顺序 */
export const orderedPoints = (bookId: number) => {
  const units = courseUnits.filter((u) => u.book_id === bookId).sort((a, b) => a.sort - b.sort);
  return units.flatMap((u) => {
    const lessonSort = (id: number) => (id ? (courseLessons.find((l) => l.id === id)?.sort ?? 0) : -1);
    return coursePoints.filter((p) => p.unit_id === u.id).sort((a, b) => lessonSort(a.lesson_id) - lessonSort(b.lesson_id) || a.sort - b.sort);
  });
};

// ---------------------------------------------------------------- 知识点 → 练习题（后端排课时按同样规则生成）

const q = (extra: Partial<Question> & Pick<Question, 'type' | 'stem'>): Question => ({
  id: 0,
  task_id: 0,
  options: [],
  answer: [],
  explain: '',
  lang: 'zh-CN',
  phonetic: '',
  meaning: '',
  example: '',
  emoji: '',
  sort: 0,
  ...extra,
});

/**
 * 按知识点的条目生成练习题：
 *   英语单词（单词|释义|emoji）：单词卡 + 听音选图（≥3 个带图的词）+ 连连看
 *   英语句型：跟读 + 拼句子（第一句）
 *   背诵：背诵检查（原文盖住）
 *   数学“算式=答案”：填空题
 * 没有条目的知识点不生成，孩子开始任务时计时打卡（家长也可以在任务里 AI 出题）
 */
export function pointQuestions(p: CoursePoint, subject: string): Question[] {
  const items = p.items.filter((x) => x.trim());
  if (!items.length) return [];
  if (subject === 'english' && p.kind === 'words') {
    const words = items.map((x) => {
      const [word, meaning = '', emoji = ''] = x.split('|');
      return { word: word.trim(), meaning: meaning.trim(), emoji: emoji.trim() };
    });
    const out = words.slice(0, 4).map((w) => q({ type: 'word', stem: w.word, meaning: w.meaning, emoji: w.emoji, lang: 'en-US' }));
    const pics = words.filter((w) => w.emoji).slice(0, 4);
    if (pics.length >= 3) {
      const target = pics[1];
      out.push(q({ type: 'listen', stem: target.word, options: pics.map((w) => w.emoji), answer: ['1'], meaning: `${target.word} ${target.meaning}`, lang: 'en-US' }));
      out.push(q({ type: 'match', stem: '把单词和图片连起来', options: pics.map((w) => `${w.word}|${w.emoji}`), lang: 'en-US' }));
    }
    return out;
  }
  if (subject === 'english' && p.kind === 'sentence') {
    const out = items.slice(0, 3).map((s) => q({ type: 'read', stem: s, lang: 'en-US' }));
    out.push(q({ type: 'order', stem: '把单词排成正确的句子', answer: [items[0]], lang: 'en-US' }));
    return out;
  }
  if (p.kind === 'recite') {
    const title = p.title.replace(/^背诵/, '');
    return [q({ type: 'recite', stem: items.join(''), meaning: title, lang: subject === 'english' ? 'en-US' : 'zh-CN' })];
  }
  if (subject === 'math') {
    return items
      .filter((x) => x.includes('='))
      .map((x) => {
        const i = x.lastIndexOf('=');
        const left = x.slice(0, i).trim();
        const ans = x.slice(i + 1).trim();
        return q({ type: 'fill', stem: left.includes('（ ）') ? left : `${left} = ？`, answer: [ans], explain: `${left.replace('（ ）', `（${ans}）`)}${left.includes('（ ）') ? '' : ` = ${ans}`}` });
      });
  }
  return [];
}
