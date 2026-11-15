<template>
    <div class="page">
        <div class="head card-box">
            <div>
                <h2>📚 我的课本</h2>
                <div class="muted">课本里的每个知识点学完都会亮起来 ✅，看看这学期已经走了多远</div>
            </div>
            <div v-if="books.length" class="stats">
                <div v-for="b in books" :key="b.id" class="stat" :style="{ background: `${subjectMeta(b.subject).color}14` }">
                    <b :style="{ color: subjectMeta(b.subject).color }">{{ percent(b) }}<small>%</small></b>
                    <span>{{ subjectMeta(b.subject).emoji }} {{ subjectMeta(b.subject).label }}</span>
                </div>
            </div>
        </div>

        <div v-if="!family.currentId" class="card-box empty">请先在顶部选择一个孩子</div>
        <div v-else-if="!loading && !books.length" class="card-box empty">
            课程库里还没有{{ family.current ? gradeLabel(family.current.grade) : '' }}的课本，请爸爸妈妈先在「课程库」里添加
        </div>

        <div v-else class="card-box">
            <div class="tabs" role="tablist">
                <button v-for="b in books" :key="b.id" type="button" role="tab" class="tab" :class="{ on: bookId === b.id }" :aria-selected="bookId === b.id" @click="bookId = b.id">
                    {{ b.cover }} {{ b.title }}
                    <small>{{ b.done }}/{{ b.point_count }}</small>
                </button>
            </div>
            <CourseProgress v-if="bookId" :child-id="family.currentId" :book-id="bookId" kid />
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import CourseProgress from '@/components/course/CourseProgress.vue';
import { childBooks, type CourseBookItem } from '@/api/course';
import { useCurrentChild } from '@/utils/child';
import { gradeLabel, subjectMeta } from '@/utils/study';

type Book = CourseBookItem & { done: number; planned: number };
const books = ref<Book[]>([]);
const bookId = ref(0);
const loading = ref(false);
const percent = (b: Book) => (b.point_count ? Math.round((b.done / b.point_count) * 100) : 0);

const { family } = useCurrentChild(async (childId) => {
    loading.value = true;
    try {
        books.value = await childBooks(childId);
        if (!books.value.some((b) => b.id === bookId.value)) bookId.value = books.value[0]?.id ?? 0;
    } finally {
        loading.value = false;
    }
});
</script>

<style scoped>
.page {
    display: grid;
    gap: 16px;
}
.card-box {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 18px 20px;
}
.head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
}
.head h2 {
    margin: 0 0 4px;
}
.stats {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
}
.stat {
    border-radius: 14px;
    padding: 8px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.stat b {
    font-size: 24px;
}
.stat small {
    font-size: 13px;
}
.stat span {
    font-size: 13px;
    color: var(--sb-text-3);
}
.empty {
    text-align: center;
    color: var(--sb-text-3);
}
.tabs {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 14px;
}
.tab {
    border: none;
    background: var(--sb-fill);
    border-radius: 18px;
    padding: 6px 14px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text-2);
}
.tab small {
    margin-left: 4px;
    opacity: 0.7;
}
.tab.on {
    background: var(--sb-primary-light);
    color: #fff;
}
.tab:focus-visible {
    outline: 3px solid #4dabf7;
}
@media (max-width: 640px) {
    .card-box {
        padding: 14px;
    }
    .stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        width: 100%;
    }
    .stat {
        padding: 8px 4px;
    }
}
</style>
