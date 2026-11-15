import type { CourseBook, LessonKind, PointKind, PointStatus } from '@/api/course';
import { gradeLabel } from './study';

export const TERMS: Record<number, string> = { 1: '上册', 2: '下册' };
export const termOptions = [
  { label: '上册', value: 1 },
  { label: '下册', value: 2 },
];
export const bookLabel = (b: Pick<CourseBook, 'grade' | 'term' | 'title'>) => b.title || `${gradeLabel(b.grade)}${TERMS[b.term]}`;

export const LESSON_KINDS: Record<LessonKind, { label: string; emoji: string }> = {
  text: { label: '课文', emoji: '📄' },
  poem: { label: '古诗文', emoji: '📜' },
  oral: { label: '口语交际', emoji: '🗣️' },
  writing: { label: '习作', emoji: '✏️' },
  garden: { label: '语文园地', emoji: '🌱' },
  reading: { label: '快乐读书吧', emoji: '📚' },
  part: { label: '分部分', emoji: '🧩' },
  practice: { label: '综合与实践', emoji: '🔧' },
};
export const lessonKindOptions = (Object.keys(LESSON_KINDS) as LessonKind[]).map((k) => ({ label: `${LESSON_KINDS[k].emoji} ${LESSON_KINDS[k].label}`, value: k }));

export const POINT_KINDS: Record<PointKind, { label: string; color: string }> = {
  chars: { label: '识字写字', color: '#e8590c' },
  words: { label: '词语 / 单词', color: '#2f9e44' },
  recite: { label: '背诵', color: '#c2255c' },
  read: { label: '朗读', color: '#d9480f' },
  comprehend: { label: '阅读理解', color: '#1971c2' },
  write: { label: '习作', color: '#7048e8' },
  oral: { label: '口语表达', color: '#0c8599' },
  concept: { label: '概念', color: '#1864ab' },
  calc: { label: '计算', color: '#5f3dc4' },
  solve: { label: '解决问题', color: '#087f5b' },
  measure: { label: '测量', color: '#a61e4d' },
  sentence: { label: '句型', color: '#2b8a3e' },
  phonics: { label: '语音', color: '#5c940d' },
};
export const pointKindOptions = (Object.keys(POINT_KINDS) as PointKind[]).map((k) => ({ label: POINT_KINDS[k].label, value: k }));
export const POINT_LEVELS: Record<number, string> = { 1: '基础', 2: '重点', 3: '拓展' };
export const pointLevelOptions = [1, 2, 3].map((v) => ({ label: POINT_LEVELS[v], value: v }));

export const POINT_STATUS: Record<PointStatus, { label: string; emoji: string }> = {
  0: { label: '未学', emoji: '⚪' },
  1: { label: '已排课', emoji: '📅' },
  2: { label: '已学', emoji: '✅' },
};

/** 条目的填写说明：排课时按它自动生成练习题 */
export const ITEM_TIPS: Partial<Record<PointKind, string>> = {
  words: '英语单词每行一个：单词|释义|emoji，如 apple|苹果|🍎（生成单词卡、听音选图、连连看）',
  sentence: '每行一句（生成跟读，第一句生成拼句子）',
  recite: '要背诵的原文（生成背诵检查，原文盖住）',
  calc: '每行一道：算式=答案，如 36 + 4 × 6=60（生成填空题）',
  measure: '每行一道：题目=答案，括号写成（ ），如 1 分米 =（ ）厘米=10',
};
