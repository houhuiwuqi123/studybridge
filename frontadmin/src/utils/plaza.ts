/**
 * 组队广场：正在找伙伴的公开队伍（星辰学院页面上的广场 + 全站的“xx 发起了组队”提醒共用）
 */
import { ref } from 'vue';
import { labPlaza, type PlazaRoom } from '@/api/lab';
import { COURSES, GRAPHS, type CourseKey } from './academy';

/** 队伍在哪颗星：课程图标 + 星名 */
export const roomWhere = (r: Pick<PlazaRoom, 'course' | 'node'>) => {
  const c = COURSES.find((x) => x.key === r.course);
  const n = GRAPHS[r.course as CourseKey]?.find((x) => x.id === r.node);
  return { icon: c?.icon ?? '✦', course: c?.name ?? '', star: n?.name ?? '一颗星', color: c?.color ?? '#38BDF8' };
};

/** 点“加入”：去星辰学院，打开那颗星的探索舱并进队 */
export const joinQuery = (r: Pick<PlazaRoom, 'course' | 'node' | 'code'>) => ({ path: '/lab/hall', query: { course: r.course, node: r.node, room: r.code } });

export const sinceText = (t: number) => {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60));
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : `${Math.floor(m / 60)} 小时前`;
};

/**
 * 定时看一下广场（页面在后台时不看）；every 秒一次
 *   onChange：每次拿到新列表都回调（第一次也回调，first=true）
 */
export function usePlaza(childId: () => number | null | undefined, every: number, onChange?: (rooms: PlazaRoom[], first: boolean) => void) {
  const rooms = ref<PlazaRoom[]>([]);
  const max = ref(4);
  let timer = 0;
  let first = true;
  let busy = false;
  const tick = async () => {
    const id = childId();
    if (!id || document.hidden || busy) return;
    busy = true;
    try {
      const r = await labPlaza(id);
      rooms.value = r.rooms;
      max.value = r.max;
      onChange?.(r.rooms, first);
      first = false;
    } catch {
      /* 接口没准备好：下次再看 */
    } finally {
      busy = false;
    }
  };
  const onVisible = () => !document.hidden && tick();
  const start = () => {
    stop();
    first = true;
    void tick();
    timer = window.setInterval(tick, every * 1000);
    document.addEventListener('visibilitychange', onVisible);
  };
  const stop = () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
  return { rooms, max, start, stop, refresh: tick };
}
