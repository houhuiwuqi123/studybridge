/**
 * 助手讲的“好奇小知识”（产品 helper-talk-1231 B 第 3 类；先取“复习学过的课 / 点亮的星”，没有才用这里的）。
 * low：一、二年级，每句 ≤ 20 字、一共 ≤ 36 字；high：三年级以上。年级不知道时只用 low。
 * 2026-12-31 主 Claude 写；同日产品设计师评审通过（改了 l03 / l06 / l14 / l15 / h02 / h12，其余保留），可以接进书屋。
 */
export type Tip = { id: string; text: string; grade: 'low' | 'high' };

export const TIPS: Tip[] = [
  // ---- 低年级
  { id: 'l01', grade: 'low', text: '蜗牛有好几千颗小牙齿，长在舌头上！' },
  { id: 'l02', grade: 'low', text: '章鱼有三颗心，它的血是蓝色的。' },
  { id: 'l03', grade: 'low', text: '长颈鹿脖子里的骨头只有七节，和我们一样多！' },
  { id: 'l04', grade: 'low', text: '蜜蜂跳舞，是在告诉伙伴哪里有花蜜。' },
  { id: 'l05', grade: 'low', text: '企鹅是鸟，可它不会飞，游泳可厉害了。' },
  { id: 'l06', grade: 'low', text: '青蛙小时候是小蝌蚪，用尾巴游来游去。' },
  { id: 'l07', grade: 'low', text: '月亮自己不会发光，是太阳把它照亮的。' },
  { id: 'l08', grade: 'low', text: '地球一直在转，所以有白天，也有黑夜。' },
  { id: 'l09', grade: 'low', text: '树干里的年轮，差不多一圈就是一岁。' },
  { id: 'l10', grade: 'low', text: '猫咪的胡子能帮它试试，洞口钻不钻得过去。' },
  { id: 'l11', grade: 'low', text: '骆驼的驼峰里装的是脂肪，不是水哦。' },
  { id: 'l12', grade: 'low', text: '海星没有大脑，也能慢慢地爬。' },
  { id: 'l13', grade: 'low', text: '大熊猫一天要花十几个小时吃竹子。' },
  { id: 'l14', grade: 'low', text: '七加三等于十，三加七也等于十，换个位置还一样！' },
  { id: 'l15', grade: 'low', text: '一年有十二个月。你的生日在几月呀？' },
  { id: 'l16', grade: 'low', text: '“休”字是一个人靠着大树，在休息。' },
  // ---- 高年级
  { id: 'h01', grade: 'high', text: '阳光从太阳跑到地球，大约要 8 分钟。' },
  { id: 'h02', grade: 'high', text: '声音在水里跑的速度，是在空气里的 4 倍多。' },
  { id: 'h03', grade: 'high', text: '小蚂蚁能举起比自己重几十倍的东西。' },
  { id: 'h04', grade: 'high', text: '闪电的温度，比太阳表面还高好几倍。' },
  { id: 'h05', grade: 'high', text: '我们的身体里，一大半都是水。' },
  { id: 'h06', grade: 'high', text: '金星上的一天，比它的一年还要长。' },
  { id: 'h07', grade: 'high', text: '世界最高峰珠穆朗玛峰，在中国和尼泊尔的边界上。' },
  { id: 'h08', grade: 'high', text: '长江是中国最长的河，长六千三百多千米。' },
  { id: 'h09', grade: 'high', text: '蝙蝠靠回声找路：叫声碰到东西会弹回来。' },
  { id: 'h10', grade: 'high', text: '竹子其实是草，有的竹子一天能长将近一米。' },
  { id: 'h11', grade: 'high', text: '鲸用肺呼吸，所以要常常浮到海面上换气。' },
  { id: 'h12', grade: 'high', text: '圆的周长，大约是它直径的 3.14 倍。' },
  { id: 'h13', grade: 'high', text: '0 不能当除数：没法把东西分成 0 份。' },
  { id: 'h14', grade: 'high', text: '雪花大多是六个角的，可几乎找不到两片一模一样的。' },
  { id: 'h15', grade: 'high', text: '指南针的针总指着南北，因为地球是一块大磁铁。' },
];
