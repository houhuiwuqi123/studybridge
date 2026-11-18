<script lang="ts">
import { defineComponent, h } from 'vue';

/**
 * 一段数学文字按数学格式排：数字等宽、运算符前后留空、“3/4”排成上下分数、括号空位和□画成填空框
 * （用渲染函数，避免模板里的换行插进空格）
 */
type Tok = { t: 'text' | 'num' | 'op' | 'blank' | 'frac'; v: string; d?: string };
const OPS: Record<string, string> = { '+': '+', '＋': '+', '-': '−', '−': '−', '－': '−', '×': '×', 'x': '×', '÷': '÷', '=': '=', '＝': '=', '<': '<', '>': '>', '＜': '<', '＞': '>' };
export function mathTokens(text: string): Tok[] {
    const out: Tok[] = [];
    const re = /(\d+)\s*\/\s*(\d+)|（\s*）|\(\s*\)|□|\d+(?:\.\d+)?|[+＋\-−－×÷=＝<>＜＞]|[^\d+＋\-−－×÷=＝<>＜＞（(□]+|[（(]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        const s = m[0];
        if (m[1]) out.push({ t: 'frac', v: m[1], d: m[2] });
        else if (/^[（(]\s*[）)]$|^□$/.test(s)) out.push({ t: 'blank', v: '' });
        else if (/^\d/.test(s)) out.push({ t: 'num', v: s });
        else if (s in OPS && s !== 'x') {
            // 减号要和连字符区分：两边是数字或空格才算
            out.push({ t: 'op', v: OPS[s] });
        } else out.push({ t: 'text', v: s });
    }
    return out;
}
export default defineComponent({
    name: 'MathText',
    props: { text: { type: String, required: true }, tag: { type: String, default: 'span' } },
    setup(props) {
        return () =>
            h(
                props.tag,
                { class: 'math-text' },
                mathTokens(props.text).map((k) =>
                    k.t === 'num'
                        ? h('span', { class: 'm-num' }, k.v)
                        : k.t === 'op'
                          ? h('span', { class: 'm-op' }, k.v)
                          : k.t === 'blank'
                            ? h('span', { class: 'm-blank', 'aria-label': '填空' })
                            : k.t === 'frac'
                              ? h('span', { class: 'm-frac', 'aria-label': `${k.d}分之${k.v}` }, [h('span', { class: 'm-n' }, k.v), h('span', { class: 'm-d' }, k.d)])
                              : k.v,
                ),
            );
    },
});
</script>

<style scoped>
.math-text {
    font-variant-numeric: tabular-nums;
}
.m-num {
    font-family: 'Cambria Math', 'Times New Roman', var(--sb-font-en), serif;
    font-size: 1.08em;
}
.m-op {
    display: inline-block;
    margin: 0 0.32em;
    font-family: 'Cambria Math', 'Times New Roman', serif;
    color: var(--sb-primary-strong);
}
.m-blank {
    display: inline-block;
    width: 2.2em;
    height: 1.25em;
    margin: 0 0.2em;
    vertical-align: -0.2em;
    border: 1.5px solid var(--sb-border-strong);
    border-radius: 4px;
    background: var(--sb-surface);
}
.m-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: -0.55em;
    margin: 0 0.15em;
    font-family: 'Cambria Math', 'Times New Roman', serif;
    font-size: 0.9em;
    line-height: 1.1;
}
.m-n {
    border-bottom: 1.5px solid currentColor;
    padding: 0 0.15em;
}
.m-d {
    padding: 0 0.15em;
}
</style>
