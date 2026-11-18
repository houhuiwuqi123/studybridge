import type { ContentBlock, LessonContent, PageType } from '@/api/course';
import { HEADING } from './pdf';

/**
 * 把从电子课本里读出的文字整理成学习页的结构化内容（演示模式里代替大模型；接上模型后作为兜底）
 *   先判断页面类型：目录页、只有插图的页、几乎没字的页不整理
 *   语文：古诗 / 儿歌按行（诗题、作者、诗句），文章按段
 *   数学：拆出题号（1、2、（1））和小标题（做一做、想一想……），每一题一块，算式在显示时按数学格式排
 *   英语：一句一块，认出说话人（Zhang Peng: …），板块名（Let’s talk）当小标题
 */
export interface StructureHint {
  subject: string;
  lesson_kind: string;
  unit_title: string;
  title: string;
}

/** 编写人员、出版说明的行 */
const CREDIT_RE = /(主\s*编|副\s*主\s*编|编\s*委|编写人员|编\s*著|顾\s*问|责任\s*(编辑|校对|设计|印制)|美术编辑|封面设计|版式设计|插\s*图[：:]|审\s*定|出\s*版|发\s*行|印\s*刷|版\s*次|印\s*次|书\s*号|定\s*价|网\s*址|地\s*址|邮\s*编)/;
/** 页面类型：目录、人员名单、插图页、空页 */
export function pageTypeOf(paras: string[]): PageType {
  const body = paras.filter((p) => !p.startsWith(HEADING));
  const chars = body.join('').replace(/\s/g, '').length;
  if (!body.length) return 'empty';
  // 目录：一半以上的行以页码结尾，或者有“目录 / CONTENTS”
  const tocLike = body.filter((p) => /\S\s*\d{1,3}$/.test(p) && p.length <= 40).length;
  const all = body.join('');
  const dots = (all.match(/[.…·]/g) ?? []).length;
  if (/^(目\s*录|contents)/i.test(body[0].trim()) || body.some((p) => /^(目\s*录|contents)$/i.test(p.trim())) || (body.length >= 4 && tocLike / body.length > 0.5) || dots / Math.max(1, all.length) > 0.2) return 'toc';
  // 编写人员名单、出版说明（主编、责任校对、版次……）
  const credits = body.filter((p) => CREDIT_RE.test(p)).length;
  if (credits >= 2 && credits / body.length >= 0.25) return 'credits';
  // 插图页、单元封面：字很少
  if (chars < 24) return 'illustration';
  return 'content';
}

const MATH_HEAD = /^(做一做|想一想|说一说|算一算|填一填|练一练|圈一圈|比一比|量一量|试一试|摆一摆|你知道吗？?|练习[一二三四五六七八九十]+|整理和复习|小组讨论：?)/;

function mathBlocks(paras: string[]): ContentBlock[] {
  const out: ContentBlock[] = [];
  for (const raw of paras) {
    if (raw.startsWith(HEADING)) {
      out.push({ t: 'heading', text: raw.slice(HEADING.length) });
      continue;
    }
    // 一段里有好几道题：在“1把…”“（2）…”前面断开；“1.乘法的初步认识”这种小节标题单独拿出来
    const pieces = raw
      .replace(/(\d{1,2})\.\s*(?=[一-龥])/g, '\n§$1. ')
      .replace(/(?<=[。？！?）)])\s*(?=\d{1,2}[一-龥])/g, '\n')
      .replace(/(?<=\S)\s*(?=（\d）)/g, '\n')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    for (let p of pieces) {
      if (p.startsWith('§')) {
        // 小节标题后面跟着的单个数字是例题号，去掉
        out.push({ t: 'heading', text: p.slice(1).replace(/\d+$/, '').trim() });
        continue;
      }
      const h = p.match(MATH_HEAD);
      if (h) {
        out.push({ t: 'heading', text: h[1].replace(/[：:]$/, '') });
        p = p.slice(h[0].length).trim();
        if (!p) continue;
      }
      const sub = p.match(/^（(\d{1,2})）\s*(.*)$/);
      if (sub) {
        out.push({ t: 'math', no: sub[1], text: sub[2], sub: true });
        continue;
      }
      // “1把下面的气球分类。”：开头的数字是题号（后面紧跟汉字）
      const no = p.match(/^(\d{1,2})(?=[一-龥（])(.*)$/);
      if (no) out.push({ t: 'math', no: no[1], text: no[2], sub: false });
      else out.push({ t: 'math', no: '', text: p, sub: false });
    }
  }
  return out;
}

function englishBlocks(paras: string[]): ContentBlock[] {
  return paras.map((p): ContentBlock => {
    if (p.startsWith(HEADING)) return { t: 'heading', text: p.slice(HEADING.length) };
    const m = p.match(/^([A-Z][A-Za-z .']{0,18}):\s*(.+)$/);
    return { t: 'sentence', speaker: m ? m[1] : '', text: m ? m[2] : p, zh: '' };
  });
}

function chineseBlocks(paras: string[], hint: StructureHint): ContentBlock[] {
  const body = paras.filter((p) => !p.startsWith(HEADING));
  const verse = hint.lesson_kind === 'poem' || /识字/.test(hint.unit_title);
  if (!verse) return body.map((text): ContentBlock => ({ t: 'para', text }));
  // 古诗、儿歌：没有标点的短行是诗题，紧跟在诗题后面的是作者，其余是诗句
  const out: ContentBlock[] = [];
  let cur: Extract<ContentBlock, { t: 'poem' }> | null = null;
  let last = '';
  for (const p of body) {
    const plain = !/[，。！？、；：]/.test(p);
    if (plain && p.length <= 8 && (last === 'title' || /^[〔［[（(]/.test(p)) && cur && !cur.lines.length && !cur.author) {
      cur.author = p;
      last = 'author';
    } else if (plain && p.length <= 8 && hint.lesson_kind === 'poem') {
      cur = { t: 'poem', title: p, author: '', lines: [] };
      out.push(cur);
      last = 'title';
    } else {
      if (!cur) out.push((cur = { t: 'poem', title: '', author: '', lines: [] }));
      cur.lines.push(p);
      last = 'line';
    }
  }
  return out;
}

export function structureContent(raw: { paras: string[]; notes: Record<string, string> }, hint: StructureHint): LessonContent {
  const pageType = pageTypeOf(raw.paras);
  const blocks = pageType !== 'content' ? [] : hint.subject === 'math' ? mathBlocks(raw.paras) : hint.subject === 'english' ? englishBlocks(raw.paras) : chineseBlocks(raw.paras, hint);
  return { subject: hint.subject, pageType, blocks, notes: raw.notes, source: 'rules', built_on: Math.floor(Date.now() / 1000) };
}

/** 学习内容里的纯文字（练习页出题、找知识点用） */
export const contentText = (c: LessonContent | null) =>
  (c?.blocks ?? [])
    .map((b) => (b.t === 'poem' ? [b.title, ...b.lines].join('\n') : b.t === 'heading' ? '' : b.text))
    .filter(Boolean)
    .join('\n')
    .replace(/[①-⑳]/g, '');

/** 课本给学生的提示 / 学习要求（不是课文，同后端 course.IsTip）：放进注意事项，不进学习页正文 */
const TIP_HEAD = /^\s*(阅读提示|学习提示|提示[:：]|小贴士|交流平台|◎|★|☆)/;
const TIP_WORD = /默读课文|朗读课文|背诵课文|复述课文|背诵第|默读第|读课文|读了课文|读一读|说一说|(^|[。！？\s])说说|想一想|议一议|找一找|圈一圈|画一画|写一写|抄一抄|记下所用的时间|阅读视域|连词成句|一个字一个字地读|边读边|联系上下文|和同学交流|与同学交流|你还知道|课文中|课文里/;
export const isTip = (text: string) => {
  const t = text.trim();
  if (!t || [...t].length > 160) return false;
  if (TIP_HEAD.test(t)) return true;
  if (/[:：]“/.test(t)) return false;
  return TIP_WORD.test(t);
};
