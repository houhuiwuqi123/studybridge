/** 学科、兴趣类别、状态等常量与日期工具 */

export interface SubjectMeta {
  value: string;
  label: string;
  emoji: string;
  color: string;
}

/** 主线：校内必修课 */
export const SUBJECTS: SubjectMeta[] = [
  { value: 'chinese', label: '语文', emoji: '📖', color: '#e8590c' },
  { value: 'math', label: '数学', emoji: '🔢', color: '#1971c2' },
  { value: 'english', label: '英语', emoji: '🔤', color: '#2f9e44' },
];

/** 支线：兴趣拓展 */
export const CATEGORIES: SubjectMeta[] = [
  { value: 'ai', label: '人工智能', emoji: '🤖', color: '#7048e8' },
  { value: 'history', label: '历史', emoji: '🏺', color: '#a0522d' },
  { value: 'art', label: '美术', emoji: '🎨', color: '#d6336c' },
  { value: 'science', label: '科学', emoji: '🔬', color: '#0c8599' },
  { value: 'music', label: '音乐', emoji: '🎵', color: '#c2255c' },
  { value: 'sport', label: '运动', emoji: '⚽', color: '#5c940d' },
  { value: 'reading', label: '课外阅读', emoji: '📚', color: '#e67700' },
  { value: 'other', label: '其他', emoji: '✨', color: '#868e96' },
];

const ALL = [...SUBJECTS, ...CATEGORIES];
export const subjectMeta = (v: string): SubjectMeta => ALL.find((s) => s.value === v) ?? { value: v, label: v || '-', emoji: '📌', color: '#868e96' };
export const subjectOptions = SUBJECTS.map((s) => ({ label: `${s.emoji} ${s.label}`, value: s.value }));
export const categoryOptions = CATEGORIES.map((s) => ({ label: `${s.emoji} ${s.label}`, value: s.value }));

export const TASK_STATUS: Record<number, { label: string; type: 'default' | 'info' | 'success' | 'warning' }> = {
  0: { label: '待开始', type: 'default' },
  1: { label: '进行中', type: 'info' },
  2: { label: '已完成', type: 'success' },
  3: { label: '已跳过', type: 'warning' },
};
export const taskStatusOptions = Object.entries(TASK_STATUS).map(([v, s]) => ({ label: s.label, value: Number(v) }));

export const TASK_SOURCE: Record<string, string> = { manual: '手动', outline: '大纲拆解', blindbox: '兴趣盲盒', wish: '愿望清单', course: '课程库' };

export const WISH_STATUS: Record<number, { label: string; type: 'default' | 'info' | 'success' | 'warning' | 'error' }> = {
  0: { label: '待审核', type: 'warning' },
  1: { label: '已通过', type: 'info' },
  2: { label: '已完成', type: 'success' },
  3: { label: '未通过', type: 'default' },
};

export const DIFFICULTY: Record<number, string> = { 1: '简单', 2: '适中', 3: '挑战' };

export const GRADES = Array.from({ length: 9 }, (_, i) => ({ label: `${['一', '二', '三', '四', '五', '六', '七', '八', '九'][i]}年级`, value: i + 1 }));
export const gradeLabel = (g: number) => GRADES.find((x) => x.value === g)?.label ?? '-';

export const MOODS = ['', '😢', '😕', '😐', '🙂', '🤩'];
export const MOOD_LABELS = ['', '不开心', '有点难', '一般', '开心', '超棒'];

export const BADGE_RULES: Record<string, { label: string; unit: string }> = {
  streak: { label: '连续打卡', unit: '天' },
  tasks: { label: '累计完成任务', unit: '个' },
  subject: { label: '学科完成任务', unit: '个' },
  side: { label: '完成支线任务', unit: '个' },
  points: { label: '累计积分', unit: '分' },
  perfect: { label: '练习全对', unit: '次' },
  mastered: { label: '掌握错题', unit: '道' },
  story: { label: '读完故事', unit: '篇' },
  creature: { label: '收集异兽', unit: '只' },
  era: { label: '走过的时代', unit: '个' },
  video: { label: '看完学习视频', unit: '个' },
  manual: { label: '家长颁发', unit: '' },
};
export const BADGE_LEVELS: Record<number, { label: string; color: string }> = {
  1: { label: '铜', color: '#c08457' },
  2: { label: '银', color: '#9aa5b1' },
  3: { label: '金', color: '#f2b705' },
};

export const RELATIONS = ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆', '其他'];

/** 头像可选的 emoji */
export const AVATARS = ['🐯', '🐰', '🐼', '🦊', '🐨', '🐸', '🦁', '🐧', '🐳', '🦄', '🐻', '🐱'];

// ---------------------------------------------------------------- 日期
const pad = (n: number) => String(n).padStart(2, '0');

export const ymd = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (s: string, n: number) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

/** 所在周的周一 */
export const weekStart = (s: string = ymd()) => {
  const d = parseYmd(s);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return ymd(d);
};

const WEEK_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
export const weekday = (s: string) => `周${WEEK_NAMES[parseYmd(s).getDay()]}`;

/** 2026-11-09 → 11/09 */
export const md = (s: string) => s.slice(5).replace('-', '/');

export const weekLabel = (start: string) => `${md(start)} ~ ${md(addDays(start, 6))}`;

/** 最近 n 周（含本周）的周一选项，最新在前 */
export const weekOptions = (n = 12, ahead = 2) => {
  const cur = weekStart();
  const list = [];
  for (let i = -ahead; i < n; i++) {
    const start = addDays(cur, -7 * i);
    list.push({ label: `${weekLabel(start)}${i === 0 ? '（本周）' : i === -1 ? '（下周）' : ''}`, value: start });
  }
  return list;
};

/** n 分钟 → 1 小时 20 分 */
export const duration = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} 小时${n % 60 ? ` ${n % 60} 分` : ''}` : `${n} 分钟`);

export const QUESTION_TYPES: Record<string, { label: string; emoji: string }> = {
  choice: { label: '选择题', emoji: '🔘' },
  judge: { label: '判断题', emoji: '✅' },
  fill: { label: '填空 / 计算', emoji: '✏️' },
  word: { label: '单词卡', emoji: '🃏' },
  read: { label: '跟读', emoji: '🎙️' },
  dictation: { label: '听写', emoji: '🎧' },
  recite: { label: '背诵检查', emoji: '📜' },
  listen: { label: '听音选图', emoji: '👂' },
  match: { label: '连连看', emoji: '🔗' },
  order: { label: '拼句子', emoji: '🧩' },
  dialog: { label: '情景对话', emoji: '💬' },
  make: { label: '造句', emoji: '✍️' },
};
export const questionTypeOptions = Object.entries(QUESTION_TYPES).map(([value, t]) => ({ label: `${t.emoji} ${t.label}`, value }));

/** 得分 → 星级 */
export const starsOf = (score: number) => (score >= 90 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0);
