<template>
    <!-- 故事：读故事 / 在地图上看 -->
    <div v-if="item.story" class="ti ti-story" :class="item.region">
        <span class="cover" :style="{ background: STORY_CATEGORIES[item.story.category].bg }">{{ item.story.cover }}</span>
        <span class="body">
            <span class="tag">📖 {{ STORY_CATEGORIES[item.story.category].label }} · {{ item.year_label }}</span>
            <b>{{ item.title }}</b>
            <span class="desc">{{ item.desc }}</span>
        </span>
        <span class="acts">
            <button type="button" class="state" :class="item.story.read ? 'read' : 'go'" @click="emit('open', item.story.id)">{{ item.story.read ? '✓ 再读' : '读故事' }}</button>
            <button type="button" class="state map" title="在地图上看" @click="emit('locate', item.key)">📍 地图</button>
        </span>
    </div>
    <!-- 历史大事：点一下在地图上看 -->
    <button v-else type="button" class="ti ti-event" :class="item.region" title="在地图上看" @click="emit('locate', item.key)">
        <span class="e-emoji">{{ item.emoji }}</span>
        <span class="body">
            <span class="tag">{{ item.year_label }}</span>
            <b>{{ item.title }}</b>
            <span class="desc">{{ item.desc }}</span>
        </span>
        <span class="pin">📍</span>
    </button>
</template>

<script setup lang="ts">
import type { StoryItem, StoryRegion } from '@/api/story';
import { STORY_CATEGORIES } from '@/utils/story';

export interface TimelineEntry {
    key: string;
    region: StoryRegion;
    year: number | null;
    yearShort: string;
    year_label: string;
    emoji: string;
    title: string;
    desc: string;
    story?: StoryItem;
}

defineProps<{ item: TimelineEntry }>();
const emit = defineEmits<{ open: [id: number]; locate: [key: string] }>();
</script>

<style scoped>
.ti {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    border-radius: 12px;
    text-align: left;
    color: var(--sb-text);
}
.ti-event {
    padding: 6px 10px;
    background: var(--sb-fill-2);
    border: none;
    cursor: pointer;
}
.ti-event:hover {
    filter: brightness(0.97);
}
.pin {
    font-size: 12px;
    opacity: 0.5;
}
.ti-event:hover .pin {
    opacity: 1;
}
.acts {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ti-event.cn {
    background: #fff5f5;
}
.ti-event.world {
    background: #f1f8ff;
}
.e-emoji {
    font-size: 20px;
    flex: 0 0 28px;
    text-align: center;
}
.ti-story {
    border: 2px solid var(--sb-primary-border);
    background: var(--sb-surface);
    padding: 6px 10px 6px 6px;
    box-shadow: 0 2px 6px rgba(232, 89, 12, 0.08);
    transition: transform 0.15s;
}
.ti-story:hover {
    transform: translateY(-2px);
}
.cover {
    flex: 0 0 44px;
    height: 44px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 24px;
}
.body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
}
.body b {
    font-size: 14px;
}
.ti-event .body b {
    font-weight: 600;
}
.tag {
    font-size: 11px;
    color: var(--sb-text-3);
}
.ti-story .tag {
    color: var(--sb-primary-strong);
}
.desc {
    font-size: 12px;
    color: var(--sb-text-2);
    line-height: 1.5;
}
.state {
    flex: 0 0 auto;
    border: none;
    cursor: pointer;
    font-size: 12px;
    border-radius: 10px;
    padding: 2px 8px;
    white-space: nowrap;
}
.state.read {
    color: #2b8a3e;
    background: #ebfbee;
}
.state.go {
    color: #fff;
    background: var(--sb-primary);
}
.state.map {
    color: #5c3c00;
    background: #f6eedc;
}
@media (prefers-reduced-motion: reduce) {
    .ti-story {
        transition: none;
    }
}
</style>
