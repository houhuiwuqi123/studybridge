/**
 * 讲一讲（白板课）用到的小工具：竖式怎么排、讲解词怎么读、孩子的回答对不对
 */
import type { Talk, TalkStep } from '@/api/course';

// ---------------------------------------------------------------- 竖式
export interface VRow {
    /** 运算符（只在第二行） */
    op: string;
    text: string;
    /** 往左错几位（乘法的部分积） */
    shift: number;
    /** 这一行下面画横线 */
    line?: boolean;
    result?: boolean;
}
export interface Vertical {
    rows: VRow[];
    /** 一共几列（不含运算符那一列） */
    width: number;
    /** 第几列（从右数，个位是 0）上面写进位“1” / 借位点 */
    carry: Record<number, string>;
}
const digitAt = (s: string, i: number) => Number(s[s.length - 1 - i] ?? 0);

/** 两个整数的竖式：加、减写进位和退位点；乘数是多位数时写出每一步的部分积 */
export function vertical(op: string, a: string, b: string): Vertical {
    const A = Number(a);
    const B = Number(b);
    const carry: Record<number, string> = {};
    const rows: VRow[] = [
        { op: '', text: a, shift: 0 },
        { op, text: b, shift: 0, line: true },
    ];
    if (op === '+') {
        let c = 0;
        const n = Math.max(a.length, b.length);
        for (let i = 0; i < n; i++) {
            c = digitAt(a, i) + digitAt(b, i) + c >= 10 ? 1 : 0;
            // 最高位的进位直接写进得数，不用再标
            if (c && i + 1 < n) carry[i + 1] = '1';
        }
        rows.push({ op: '', text: String(A + B), shift: 0, result: true });
    } else if (op === '-') {
        let borrow = 0;
        for (let i = 0; i < a.length; i++) {
            const d = digitAt(a, i) - borrow - digitAt(b, i);
            borrow = d < 0 ? 1 : 0;
            if (borrow) carry[i + 1] = '·';
        }
        rows.push({ op: '', text: String(A - B), shift: 0, result: true });
    } else {
        const ds = b.split('').reverse().map(Number);
        const parts = ds.map((d, i) => ({ d, i })).filter((x) => x.d !== 0);
        if (ds.length > 1 && parts.length > 1) {
            parts.forEach((x, k) => rows.push({ op: '', text: String(A * x.d), shift: x.i, line: k === parts.length - 1 }));
        }
        rows.push({ op: '', text: String(A * B), shift: 0, result: true });
    }
    const width = Math.max(...rows.map((r) => r.text.length + r.shift));
    return { rows, width, carry };
}

/** 除法竖式的一行：数字的最后一位落在被除数的第 end 位（从左数，0 开始） */
export interface DRow {
    text: string;
    end: number;
    /** 这一行下面画横线（商乘除数的积） */
    line?: boolean;
}
export interface Division {
    /** 商的每一位写在被除数的第几位上面 */
    quotient: { d: string; col: number }[];
    rows: DRow[];
    q: number;
    r: number;
}
/**
 * 除法竖式（一位数 / 两位数除）：按课本的写法——
 *   商写在被除数对应数位的上面；每一步写出积、画横线，再写余数并移下下一位；
 *   中间不够商 1 的那一位商 0，不写积，直接接着移下一位
 */
export function longDivision(a: string, b: string): Division {
    const B = Number(b);
    const ds = a.split('').map(Number);
    const quotient: Division['quotient'] = [];
    const rows: DRow[] = [];
    let cur = 0;
    let started = false;
    let pending = -1;
    ds.forEach((d, i) => {
        cur = cur * 10 + d;
        if (pending >= 0) rows[pending] = { text: String(cur), end: i };
        if (!started && cur < B && i < ds.length - 1) return;
        started = true;
        const qd = Math.floor(cur / B);
        quotient.push({ d: String(qd), col: i });
        if (qd === 0) return;
        const rem = cur - qd * B;
        rows.push({ text: String(qd * B), end: i, line: true });
        if (i < ds.length - 1) {
            rows.push({ text: String(rem * 10 + ds[i + 1]), end: i + 1 });
            pending = rows.length - 1;
        } else {
            rows.push({ text: String(rem), end: i });
            pending = -1;
        }
        cur = rem;
    });
    return { quotient, rows, q: Math.floor(Number(a) / B), r: Number(a) % B };
}

// ---------------------------------------------------------------- 讲解词朗读
export interface SpeechPart {
    text: string;
    lang: 'zh-CN' | 'en-US';
}
/** 中文语音念算式：符号换成中文读法，分数读成“几分之几” */
export function speakable(text: string) {
    return text
        .replace(/(\d+)\s*\/\s*(\d+)/g, '$2分之$1')
        .replace(/(\d)\s*[-−－]\s*(?=\d)/g, '$1减')
        .replace(/[+＋]/g, '加')
        .replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1乘')
        .replace(/×/g, '乘')
        .replace(/÷/g, '除以')
        .replace(/[=＝]\s*[?？]/g, '等于多少')
        .replace(/[=＝]/g, '等于')
        .replace(/[<＜]/g, '小于')
        .replace(/[>＞]/g, '大于')
        .replace(/[（(]\s*[）)]|□/g, '几');
}

/**
 * 讲解词拆成一段段来读：英语课里成串的英文用英文语音读；每段不超过 100 字（太长有的浏览器会读到一半停）
 */
export function speechParts(text: string, english: boolean): SpeechPart[] {
    const out: SpeechPart[] = [];
    const pushZh = (s: string) => {
        for (const piece of s.match(/[^。！？；!?;]+[。！？；!?;]*/g) ?? []) {
            const t = speakable(piece).trim();
            if (t) out.push({ text: t.slice(0, 100), lang: 'zh-CN' });
        }
    };
    if (!english) {
        pushZh(text);
        return out;
    }
    const re = /[A-Za-z][A-Za-z'’]*(?:[ ,.!?-]+[A-Za-z'’]+)*[.!?]?/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
        const s = m[0];
        // 只有一两个字母（A、B 选项）的就跟着中文一起读
        if (s.replace(/[^A-Za-z]/g, '').length < 3) continue;
        pushZh(text.slice(last, m.index));
        out.push({ text: s, lang: 'en-US' });
        last = (m.index ?? 0) + s.length;
    }
    pushZh(text.slice(last));
    return out;
}

/** 没有声音时（静音、浏览器不支持）一段讲解词停留多久 */
export const readMs = (text: string) => Math.max(1800, text.length * 230);

// ---------------------------------------------------------------- 回答
const FW = /[！-～]/g;
export const normAnswer = (s: string) =>
    s
        .replace(FW, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[\s。.，,！!？?、]/g, '')
        .replace(/个|张|只|本|元|厘米|米|cm|m$/gi, (u, i, all) => (i === all.length - u.length ? '' : u))
        .toLowerCase();
/** 填空：和任何一个可以接受的答案一样就算对（全角半角、空格、末尾的单位不计较） */
export const fillRight = (input: string, answers: string[]) => {
    const x = normAnswer(input);
    return !!x && answers.some((a) => normAnswer(a) === x);
};

/**
 * 英语开口说：孩子说的（语音识别出来的）和参考说法对一对，看哪些词说到了
 *   不打分，只给鼓励：说到八成以上“读得真准”，一半以上“再读一遍会更好”
 */
export function enMatch(heard: string, sample: string) {
    const words = (s: string): string[] => s.toLowerCase().replace(/[’']/g, "'").match(/[a-z']+/g) ?? [];
    const pool = words(heard);
    const list = words(sample).map((w) => {
        const i = pool.indexOf(w);
        if (i >= 0) pool.splice(i, 1);
        return { w, ok: i >= 0 };
    });
    const score = list.length ? list.filter((x) => x.ok).length / list.length : 0;
    return { list, score };
}

// ---------------------------------------------------------------- 讲稿
export interface FlatStep {
    key: string;
    sec: number;
    idx: number;
    /** 全课第几步（从 0 数） */
    n: number;
    step: TalkStep;
}
export const flatSteps = (t: Talk | null): FlatStep[] => {
    const out: FlatStep[] = [];
    t?.sections.forEach((s, sec) => s.steps.forEach((step, idx) => out.push({ key: `${sec}-${idx}`, sec, idx, n: out.length, step })));
    return out;
};
export const hasPendingImage = (t: Talk | null) => !!t?.sections.some((s) => s.steps.some((st) => st.show.some((e) => e.t === 'image' && e.status === 'pending')));
