import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getTutorConfig, type TutorConfig } from '@/api/ai';

/** 内置卡通形象（TutorAvatar 绘制），custom 为自定义图片 */
export const TUTOR_PRESETS = [
  { value: 'owl', label: '博士猫头鹰' },
  { value: 'robot', label: '机器人小 Bit' },
  { value: 'panda', label: '熊猫团团' },
  { value: 'fox', label: '狐狸聪聪' },
  { value: 'cat', label: '小猫喵喵' },
  { value: 'rabbit', label: '兔子跳跳' },
  { value: 'dino', label: '小恐龙阿龙' },
];
/** TutorAvatar 认识的形象 */
export const AVATAR_KINDS = [...TUTOR_PRESETS.map((p) => p.value), 'custom'];

export const DEFAULT_TUTOR: TutorConfig = {
  name: '小智',
  avatar: 'owl',
  avatar_url: '',
  greeting: '你好呀！我是你的学习伙伴，有什么想问的都可以告诉我哦～',
  provider_id: 0,
  system_prompt: '',
  max_chars: 150,
  tts_enabled: true,
  tts_voice: 'style:lively',
  tts_rate: 1.05,
  tts_pitch: 1.15,
  sfx_enabled: true,
  sfx_volume: 0.5,
  speak_bubbles: true,
  follow_up: true,
  blocked_topics: '',
  floating: true,
  antics: true,
  strictness: 1,
  lecture_mode: false,
};

/** 学习助手配置：常驻入口、学习空间与学习助手设置页共用；跟着顶栏选中的孩子切换 */
export const useTutorStore = defineStore('tutor', () => {
  const config = ref<TutorConfig>({ ...DEFAULT_TUTOR });
  const loaded = ref(false);
  /** 现在加载的是哪个孩子的助手 */
  const childId = ref(0);
  /** 本次会话内的静音开关（不影响配置） */
  const muted = ref(false);

  /** 加载某个孩子的助手（每个孩子可以不一样）；同一个孩子已经加载过就不再请求 */
  async function load(id = 0) {
    if (loaded.value && id === childId.value) return;
    try {
      const c = await getTutorConfig(id);
      childId.value = id;
      config.value = { ...DEFAULT_TUTOR, ...c };
    } finally {
      loaded.value = true;
    }
  }

  function apply(c: TutorConfig) {
    config.value = { ...c };
  }

  return { config, loaded, childId, muted, load, apply };
});
