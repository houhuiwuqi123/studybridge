/** 中文断行（书屋气泡、故事课字幕共用）：见 breakText */
/**
 * 气泡怎么断行（设计总监 放进书屋第 3 轮）：先只在标点后面断，断不出来再加上词边界，都不行退回平均宽度。
 * 每行 ≥ 4 个字（标点不算）、每行宽 ≤ 可用宽；行数最少的里面挑最长那行最短的。可用宽 308（带小头像 264）；
 * 头一行前面的道具、“名字：”占的宽只扣头一行
 */
const BREAK_AFTER = '，。！？；：～、…”’）》」』,.!?;:~)';
const PUNCT = /[\p{P}\p{S}\s]/u;
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
export function breakText(text: string, avail: number, first: number, width: (s: string) => number): string[] | null {
    if (width(text) <= avail - first) return [text];
    const chars = (s: string) => [...s].filter((c) => !PUNCT.test(c)).length;
    const punct: number[] = [];
    for (let i = 1; i < text.length; i++) if (BREAK_AFTER.includes(text[i - 1]) && !BREAK_AFTER.includes(text[i])) punct.push(i);
    const words: number[] = [];
    if (segmenter) for (const s of segmenter.segment(text)) if (s.index > 0) words.push(s.index);
    // 数字和后面的量词不拆开（“5 / 朵”）、数字中间不断（设计总监 数一数第 1 轮）
    const glued = (i: number) => /\d\s*$/.test(text.slice(Math.max(0, i - 3), i));
    for (const cuts of [punct, [...new Set([...punct, ...words])].sort((a, b) => a - b)]) {
        const pos = [0, ...cuts.filter((c) => c > 0 && c < text.length && !glued(c)), text.length];
        // best[j]：前 pos[j] 个字分好的 [行数, 最长那行]
        const best: ([number, number, number] | null)[] = pos.map(() => null);
        best[0] = [0, 0, -1];
        for (let j = 1; j < pos.length; j++)
            for (let i = 0; i < j; i++) {
                const b = best[i];
                if (!b) continue;
                const ln = text.slice(pos[i], pos[j]);
                const w = width(ln) + (i === 0 ? first : 0);
                if (w > avail || chars(ln) < 4) continue;
                const cand: [number, number, number] = [b[0] + 1, Math.max(b[1], w), i];
                const cur = best[j];
                if (!cur || cand[0] < cur[0] || (cand[0] === cur[0] && cand[1] < cur[1])) best[j] = cand;
            }
        if (!best[pos.length - 1]) continue;
        const out: string[] = [];
        for (let j = pos.length - 1; j > 0; j = best[j]![2]) out.unshift(text.slice(pos[best[j]![2]], pos[j]));
        return out;
    }
    return null;
}
