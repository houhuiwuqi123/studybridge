<script lang="ts">
import { defineComponent, h, type PropType } from 'vue';
import type { Seg } from '@/utils/annotate';

/**
 * 带下划线批注的一段文字（用渲染函数写，避免模板换行在中文里插进空格）
 *   注释的下划线是蓝色，知识点是橙色，两种都有是红色；点一下发出 pick（再点一下收起）
 */
export default defineComponent({
    name: 'AnnoText',
    props: {
        segs: { type: Array as PropType<Seg[]>, required: true },
        tag: { type: String, default: 'p' },
        /** 当前展开的是第几个片段（-1 表示这段文字里没有展开的） */
        active: { type: Number, default: -1 },
    },
    emits: ['pick'],
    setup(props, { emit, attrs }) {
        const kindOf = (ids: string[]) => {
            const note = ids.some((x) => x.startsWith('n'));
            const point = ids.some((x) => !x.startsWith('n'));
            return note && point ? 'both' : note ? 'note' : 'point';
        };
        return () =>
            h(
                props.tag,
                attrs,
                props.segs.map((sg, i) =>
                    sg.ids.length
                        ? h(
                              'button',
                              {
                                  type: 'button',
                                  class: ['anno', `anno-${kindOf(sg.ids)}`, { on: props.active === i }],
                                  'aria-expanded': props.active === i,
                                  title: '点一下看注释、知识点、注意事项和知识关联',
                                  onClick: () => emit('pick', i, sg.ids),
                              },
                              sg.text,
                          )
                        : sg.text,
                ),
            );
    },
});
</script>

<style scoped>
/* 和“英语精读”里标记单词的样子一致：底部一条粗彩色下划线，点中后浅色底加描边 */
.anno {
    display: inline;
    border: none;
    background: none;
    padding: 0 1px;
    margin: 0;
    font: inherit;
    color: inherit;
    letter-spacing: inherit;
    cursor: pointer;
    border-radius: 4px;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
    transition: background 0.15s;
}
.anno-note {
    box-shadow: inset 0 -3px 0 #4dabf7;
}
.anno-point {
    box-shadow: inset 0 -3px 0 #fab005;
}
.anno-both {
    box-shadow: inset 0 -3px 0 #ff8787;
}
.anno:hover {
    background: var(--sb-fill);
}
.anno:focus-visible {
    outline: 2px solid var(--sb-primary);
}
.anno.on {
    background: var(--sb-primary-soft);
    outline: 2px solid var(--sb-primary-border);
}
</style>
