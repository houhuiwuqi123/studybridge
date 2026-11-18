/**
 * 内容自动化的演示数据与规则：故事题目池（公版的历史故事、寓言、神话、成语）、视频订阅源
 * 演示模式里 AI 写出来的是带分段和思考题的草稿骨架；接上大模型后才是完整的故事
 */
import type { AutoRun, StoryAutoSetting, VideoAutoSetting, VideoSourceSub } from '@/api/auto';
import type { Story } from '@/api/story';
import type { VideoSentence, VideoWord } from '@/api/video';

const now = Math.floor(Date.now() / 1000);

export const storyAutoSetting: StoryAutoSetting = { enabled: true, per_week: 3, fill_gaps: true, by_interest: true, categories: [], publish: 'review' };
export const storyAutoRuns: AutoRun[] = [{ id: 1, at: now - 86400 * 3, by: 'schedule', added: 2, note: '补了 2 篇：春秋战国 · 中国 1、古罗马 · 世界 1' }];

/** 题目池：都是公版故事，按时代 / 地区 / 类型挑 */
export const STORY_TOPICS: { topic: string; category: Story['category']; region: Story['region']; era: Story['era']; year: number | null; tags: string[] }[] = [
  { topic: '大禹治水', category: 'history', region: 'cn', era: 'early', year: -2070, tags: ['治水', '坚持'] },
  { topic: '仓颉造字', category: 'myth', region: 'cn', era: 'legend', year: null, tags: ['文字'] },
  { topic: '金字塔是怎么建起来的', category: 'history', region: 'world', era: 'early', year: -2560, tags: ['建筑', '古埃及'] },
  { topic: '孔子周游列国', category: 'history', region: 'cn', era: 'axial', year: -497, tags: ['学习'] },
  { topic: '阿基米德洗澡想到的办法', category: 'history', region: 'world', era: 'axial', year: -250, tags: ['科学', '浮力'] },
  { topic: '纸上谈兵', category: 'idiom', region: 'cn', era: 'axial', year: -260, tags: ['成语'] },
  { topic: '张骞出使西域', category: 'history', region: 'cn', era: 'empire', year: -138, tags: ['丝绸之路', '探险'] },
  { topic: '罗马人修的大路', category: 'history', region: 'world', era: 'axial', year: -312, tags: ['建筑', '交通'] },
  { topic: '蔡伦改进造纸术', category: 'history', region: 'cn', era: 'empire', year: 105, tags: ['发明'] },
  { topic: '玄奘西行取经', category: 'history', region: 'cn', era: 'tang', year: 629, tags: ['探险', '坚持'] },
  { topic: '巴格达的智慧宫', category: 'history', region: 'world', era: 'tang', year: 830, tags: ['科学', '图书馆'] },
  { topic: '毕昇发明活字印刷', category: 'history', region: 'cn', era: 'song', year: 1045, tags: ['发明'] },
  { topic: '马可·波罗来到中国', category: 'history', region: 'world', era: 'song', year: 1275, tags: ['旅行'] },
  { topic: '郑和下西洋', category: 'history', region: 'cn', era: 'ming', year: 1405, tags: ['航海', '探险'] },
  { topic: '哥伦布的航行', category: 'history', region: 'world', era: 'ming', year: 1492, tags: ['航海'] },
  { topic: '伽利略看见木星的卫星', category: 'history', region: 'world', era: 'ming', year: 1610, tags: ['科学', '天文'] },
  { topic: '瓦特和蒸汽机', category: 'history', region: 'world', era: 'ming', year: 1769, tags: ['发明'] },
  { topic: '詹天佑修京张铁路', category: 'history', region: 'cn', era: 'modern', year: 1909, tags: ['工程', '铁路'] },
  { topic: '莱特兄弟第一次飞上天', category: 'history', region: 'world', era: 'modern', year: 1903, tags: ['飞行', '发明'] },
  { topic: '人类第一次登上月球', category: 'history', region: 'world', era: 'modern', year: 1969, tags: ['太空'] },
  { topic: '中国人第一次飞上太空', category: 'history', region: 'cn', era: 'modern', year: 2003, tags: ['太空'] },
  { topic: '狐假虎威', category: 'fable', region: 'cn', era: 'axial', year: null, tags: ['寓言'] },
  { topic: '龟兔赛跑', category: 'fable', region: 'world', era: 'axial', year: null, tags: ['寓言', '坚持'] },
  { topic: '夸父追日', category: 'myth', region: 'cn', era: 'legend', year: null, tags: ['神话'] },
  { topic: '普罗米修斯盗火', category: 'myth', region: 'world', era: 'legend', year: null, tags: ['神话'] },
  { topic: '凿壁偷光', category: 'idiom', region: 'cn', era: 'empire', year: null, tags: ['学习', '成语'] },
];

// ---------------------------------------------------------------- 视频
export const videoAutoSetting: VideoAutoSetting = { enabled: true, extract: true, questions: true, publish: 'review' };
export const videoSources: VideoSourceSub[] = [
  { id: 1, url: 'https://space.bilibili.com/（示例 UP 主）/channel/collectiondetail?sid=（合集编号）', name: '英语启蒙动画（示例合集）', subject: 'english', grade_min: 1, grade_max: 4, enabled: true, count: 6, last_at: now - 86400 * 2 },
];
export const videoAutoRuns: AutoRun[] = [{ id: 1, at: now - 86400 * 2, by: 'schedule', added: 1, note: '英语启蒙动画（示例合集）：新增 1 集，提取 4 个单词、2 个句子，出了 3 道题' }];

/** 演示：订阅源里“新出的视频”。真实环境由后端读 B 站合集的分集列表、标题、封面、时长和字幕 */
export const DEMO_EPISODES: Record<string, { title: string; cover: string; summary: string; words: VideoWord[]; sentences: VideoSentence[] }[]> = {
  english: [
    { title: 'Colors：彩虹有几种颜色', cover: '🌈', summary: '认识 red、yellow、blue、green，说说你喜欢的颜色', words: [{ word: 'red', meaning: '红色', emoji: '🔴' }, { word: 'yellow', meaning: '黄色', emoji: '🟡' }, { word: 'blue', meaning: '蓝色', emoji: '🔵' }, { word: 'green', meaning: '绿色', emoji: '🟢' }], sentences: [{ text: 'What color is it?', meaning: '它是什么颜色？', at: 30 }, { text: 'It is red.', meaning: '它是红色的。', at: 42 }] },
    { title: 'Fruits：去水果店', cover: '🍎', summary: '在水果店里学 apple、banana、orange、grape', words: [{ word: 'apple', meaning: '苹果', emoji: '🍎' }, { word: 'banana', meaning: '香蕉', emoji: '🍌' }, { word: 'orange', meaning: '橙子', emoji: '🍊' }, { word: 'grape', meaning: '葡萄', emoji: '🍇' }], sentences: [{ text: 'I like apples.', meaning: '我喜欢苹果。', at: 25 }, { text: 'Can I have a banana?', meaning: '我可以要一根香蕉吗？', at: 51 }] },
    { title: 'Weather：今天天气怎么样', cover: '⛅', summary: 'sunny、rainy、windy、snowy，看天气说英语', words: [{ word: 'sunny', meaning: '晴朗的', emoji: '☀️' }, { word: 'rainy', meaning: '下雨的', emoji: '🌧️' }, { word: 'windy', meaning: '有风的', emoji: '💨' }, { word: 'snowy', meaning: '下雪的', emoji: '❄️' }], sentences: [{ text: "How's the weather today?", meaning: '今天天气怎么样？', at: 20 }, { text: "It's sunny.", meaning: '是晴天。', at: 33 }] },
  ],
  science: [
    { title: '水为什么会结冰', cover: '🧊', summary: '水变成冰、冰变成水，温度在其中起了什么作用', words: [], sentences: [{ text: '水在 0 摄氏度会开始结冰。', meaning: '', at: 60 }] },
    { title: '月亮为什么会变', cover: '🌙', summary: '从月牙到满月，月亮真的变了吗', words: [], sentences: [{ text: '月亮自己不发光，它反射的是太阳光。', meaning: '', at: 45 }] },
  ],
};
