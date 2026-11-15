import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getTutorConfig, type TutorConfig } from '@/api/ai';

/** 内置卡通形象（TutorAvatar 绘制），custom 为自定义图片 */
export const TUTOR_PRESETS = [
  { value: 'owl', label: '博士猫头鹰' },
  { value: 'robot', label: '机器人小 Bit' },
  { value: 'panda', label: '熊猫团团' },
  { value: 'fox', label: '狐狸聪聪' },
];

export const DEFAULT_TUTOR: TutorConfig = {
  name: '小智',
  avatar: 'owl',
  avatar_url: '',
  greeting: '你好呀！我是你的学习伙伴，有什么想问的都可以告诉我哦～',
  provider_id: 0,
  system_prompt: '',
  max_chars: 150,
  tts_enabled: true,
  tts_voice: '',
  tts_rate: 1,
  tts_pitch: 1.1,
  follow_up: true,
  blocked_topics: '',
  floating: true,
};

/** AI 导师配置：常驻入口、学习空间与导师设置页共用 */
export const useTutorStore = defineStore('tutor', () => {
  const config = ref<TutorConfig>({ ...DEFAULT_TUTOR });
  const loaded = ref(false);
  /** 本次会话内的静音开关（不影响配置） */
  const muted = ref(false);

  async function load() {
    if (loaded.value) return;
    try {
      config.value = { ...DEFAULT_TUTOR, ...(await getTutorConfig()) };
    } finally {
      loaded.value = true;
    }
  }

  function apply(c: TutorConfig) {
    config.value = { ...c };
  }

  return { config, loaded, muted, load, apply };
});
