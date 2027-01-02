<template>
    <!-- 小检查：逻辑照用后台的 StarCheck（答错换一道同类的，全对才算学完），外面这一层只改样子（设计总监 STYLE 15.5.2 第 3、7 条；架构师 ARCH 11.4 第 6 条） -->
    <div class="ck" :class="{ still: reduced }">
        <StarCheck v-if="checks.length" :checks="checks" :points="points" @done="emit('done', $event)" />
        <p v-else class="ck-wait">正在准备小检查……</p>
    </div>
</template>

<script setup lang="ts">
import StarCheck from '@/components/lab/StarCheck.vue';
import type { TalkCheck } from '@/api/course';

defineProps<{ checks: TalkCheck[]; points: string[] }>();
const emit = defineEmits<{ done: [mastery: number] }>();
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

<style scoped>
.ck {
    color: #3b2f2a;
}
.ck-wait {
    font-size: 20px;
    opacity: 0.86;
    text-align: center;
    margin: 32px 0;
}
/* 题头：奶油纸上的 walnut 字，不出英文小标、不出分数 */
.ck :deep(.lk) {
    color: #7a5a44;
    font-size: 15px;
    letter-spacing: 0;
    text-transform: none;
}
.ck :deep(.point) {
    color: #7a5a44;
    font-size: 15px;
}
.ck :deep(.dots i) {
    background: #e0d2bb;
}
.ck :deep(.dots i.on) {
    background: #f5c542;
}
.ck :deep(.dots i.ok) {
    background: #8fb47a;
}
.ck :deep(.stem) {
    color: #3b2f2a;
    font-size: 20px;
    line-height: 1.6;
}
.ck :deep(.read) {
    min-width: 44px;
    min-height: 44px;
    font-size: 22px;
    background: transparent;
    border: none;
}
/* 选项：整行大按钮，高 ≥ 64，奶油底 + 2 px #e0d2bb 边，字 20 px，前面 A / B / C 17 px 0.86 */
.ck :deep(.opt) {
    min-height: 64px;
    padding: 10px 18px;
    border-radius: 16px;
    background: #fffaf0;
    border: 2px solid #e0d2bb;
    color: #3b2f2a;
    font-size: 20px;
    text-align: left;
    box-shadow: none;
}
.ck :deep(.opt:hover:not(:disabled)) {
    background: #fff4d6;
}
.ck :deep(.opt:disabled) {
    opacity: 1;
}
.ck :deep(.opt i) {
    font-size: 17px;
    font-style: normal;
    opacity: 0.86;
    background: transparent;
    color: #7a5a44;
}
/* 答对：sage 3 px 边 + 奶油勾；答错：terracotta 2 px 边，左右晃 2 px × 2（200 ms），不出红叉、不变红底 */
.ck :deep(.opt.right) {
    border: 3px solid #8fb47a;
    background: #fffaf0;
    color: #3b2f2a;
}
.ck :deep(.opt.right)::after {
    content: '✓';
    float: right;
    width: 28px;
    height: 28px;
    line-height: 28px;
    border-radius: 50%;
    text-align: center;
    background: #8fb47a;
    color: #fffaf0;
    font-weight: 800;
}
.ck :deep(.opt.wrong) {
    border: 2px solid #d9785a;
    background: #fffaf0;
    color: #3b2f2a;
    animation: ck-shake 200ms ease-in-out;
}
.ck.still :deep(.opt.wrong) {
    animation: none;
}
@keyframes ck-shake {
    0%,
    100% {
        transform: translateX(0);
    }
    25%,
    75% {
        transform: translateX(-2px);
    }
    50% {
        transform: translateX(2px);
    }
}
.ck :deep(.chip),
.ck :deep(.seq button),
.ck :deep(.fill input) {
    min-height: 56px;
    font-size: 20px;
    background: #fffaf0;
    border: 2px solid #e0d2bb;
    color: #3b2f2a;
    border-radius: 14px;
}
.ck :deep(.seq li.ok button) {
    border-color: #8fb47a;
}
.ck :deep(.seq li.bad button) {
    border-color: #d9785a;
}
/* 讲解：奶油 #fff4d6 条，不用红绿底 */
.ck :deep(.res) {
    background: #fff4d6;
    color: #5a4636;
    border: none;
    font-size: 18px;
    line-height: 1.6;
}
.ck :deep(.res.right),
.ck :deep(.res.wrong) {
    background: #fff4d6;
    color: #5a4636;
}
.ck :deep(.answer) {
    color: #5a4636;
    font-size: 18px;
}
/* “下一题 / 再来一道 / 完成”在卡片里是次按钮（一屏只有底下一个 terracotta 大按钮） */
.ck :deep(.go),
.ck :deep(.ghost) {
    min-height: 52px;
    padding: 0 22px;
    border-radius: 14px;
    background: #fffaf0;
    border: 1.5px solid #e0d2bb;
    color: #5a4636;
    font-size: 18px;
    font-weight: 700;
    box-shadow: none;
}
</style>
