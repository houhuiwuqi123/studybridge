import { provide, reactive, shallowRef, watch } from 'vue';
import { getTutorConfig } from '@/api/ai';
import { starLesson } from '@/book/academy';
import { useKidStore } from '@/store/kid';
import { courseOf, type CourseKey, type KNode } from '@/utils/academy';
import type { Lesson } from '@/utils/academyLessons';
import type { PopLesson } from '@/book/types';

/**
 * 立体书讲课的“宿主”：星辰学院“听老师讲”经 inject('sb-pop-lesson') 翻开立体书课（AdminShell 和孩子端新学院 AcademyPanels 共用）。
 * 用的页面自己放 <PopLessonPlayer v-if="pop" …> 并在讲完 / 合上时调 finish
 */
export function usePopHost() {
  const kid = useKidStore();
  const pop = shallowRef<{ lesson: PopLesson; emoji: string; sub: string; homework?: boolean; noHelper?: boolean; resolve: (done: boolean) => void } | null>(null);

  /** 立体书里讲课的是孩子自己的学习助手：名字、样子（自定义形象用图片）、声音 */
  const HELPER_EMOJI: Record<string, string> = { owl: '🦉', robot: '🤖', panda: '🐼', fox: '🦊', cat: '🐱', rabbit: '🐰', dino: '🦖' };
  const helper = reactive({ name: '学习助手', emoji: '🦉', image: '', voice: '', lecture: false });
  let helperFor = 0;
  async function loadHelper() {
      const id = kid.childId;
      if (!id || helperFor === id) return;
      helperFor = id;
      try {
          const cfg = await getTutorConfig(id);
          helper.name = cfg.name || '学习助手';
          helper.emoji = HELPER_EMOJI[cfg.avatar] ?? '🦉';
          helper.image = cfg.avatar === 'custom' ? cfg.avatar_url || '' : '';
          helper.voice = cfg.tts_voice || '';
          // 讲座模式家长在学习助手设置里开（2026-12-21 S7）
          helper.lecture = !!cfg.lecture_mode;
      } catch {
          helperFor = 0; // 下次再试，先用猫头鹰
      }
  }
  watch(() => kid.childId, () => void loadHelper(), { immediate: true });

  /** 翻开一颗星的立体书课；讲完返回 true，中途合上返回 false */
  function openPop(course: string, node: KNode, lesson: Lesson): Promise<boolean> {
      const c = courseOf(course);
      if (!c) return Promise.resolve(false);
      return new Promise((resolve) => {
          pop.value = {
              lesson: starLesson(course as CourseKey, node, lesson),
              // 星辰学院的书里不出现学习助手（字幕条上也不放它的头像）
              noHelper: true,
              emoji: c.icon,
              sub: `${c.name} · 一颗知识星`,
              resolve,
          };
      });
  }
  function finish(done: boolean) {
      const p = pop.value;
      pop.value = null;
      p?.resolve(done);
  }
  provide('sb-pop-lesson', openPop);
  return { pop, helper, finish };
}
