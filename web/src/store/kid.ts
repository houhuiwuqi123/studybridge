import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { getInfo, login as apiLogin } from '@/api/auth';
import { childOptions, growthBoard, type ChildOption } from '@/api/study';
import { bindDevice, guestDevice, guestGrade, unbindDevice } from '@/api/kid';
import { clearParentSession, getDeviceToken, removeToken, setParentSession, setToken } from '@/utils/token';

/**
 * 孩子端身份：这台设备记住一个孩子。
 *   没登录：自动领一个体验账号（服务器上的“体验孩子”），所有功能都能用，记录存服务器
 *   登录：家长在右上角“登录”一次、选孩子，设备拿到孩子账号的长期凭证（一年），以后打开直接进书屋；
 *         可以把体验期间的记录并到这个孩子名下
 */
const CACHE = 'STUDYBRIDGES_KID_CHILD';
type Cached = { child: ChildOption; points: number };
const readCache = (): Cached | null => {
  try {
    return JSON.parse(localStorage.getItem(CACHE) || 'null');
  } catch {
    return null;
  }
};
const writeCache = (c: Cached | null) => {
  try {
    if (c) localStorage.setItem(CACHE, JSON.stringify(c));
    else localStorage.removeItem(CACHE);
  } catch {
    /* 隐私模式下忽略 */
  }
};

// 家长绑定时没把体验记录并过去：体验账号的凭证留在这里，解除绑定后回到原来那个体验账号
const GUEST_KEY = 'STUDYBRIDGES_KID_GUEST_TOKEN';
const savedGuest = () => {
  try {
    return localStorage.getItem(GUEST_KEY) || '';
  } catch {
    return '';
  }
};
const saveGuest = (t: string) => {
  try {
    if (t) localStorage.setItem(GUEST_KEY, t);
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    /* 隐私模式下忽略 */
  }
};

export const useKidStore = defineStore('kid', () => {
  const token = ref(getDeviceToken());
  // 有凭证就先用本机存着的孩子信息，打开马上能显示；load() 再从服务器取最新的
  const cached = token.value ? readCache() : null;
  const child = ref<ChildOption | null>(cached?.child ?? null);
  const points = ref(cached?.points ?? 0);
  const loaded = ref(false);
  /** 正在向服务器确认登录的孩子（本机没有缓存时，页面先等一下，别闪“要先登录”） */
  const pending = ref(false);

  const bound = computed(() => !!token.value && !!child.value);
  /** 现在用的是体验账号（家长还没登录设置这台设备） */
  const guest = computed(() => !!child.value?.guest);
  const childId = computed(() => child.value?.id ?? 0);

  /** 打开时读一次：有凭证就取孩子信息；凭证失效会被请求层清掉，回到没绑定的状态 */
  // 正在取的那一次：同时有几处调用 load()（路由、页面）都等同一个结果
  let inflight: Promise<void> = Promise.resolve();
  function load() {
    if (loaded.value) return inflight;
    loaded.value = true;
    if (token.value) return (inflight = fetchChild());
    const old = savedGuest();
    return (inflight = old ? restoreGuest(old) : startGuest());
  }
  /** 回到原来的体验账号；它已经没了（半年没用被清理）就新领一个 */
  async function restoreGuest(old: string) {
    saveGuest('');
    setToken(old);
    token.value = old;
    pending.value = true;
    try {
      await getInfo();
    } catch {
      removeToken();
      token.value = '';
      return startGuest();
    }
    await fetchChild();
  }
  /** 没有凭证：领一个体验账号再取孩子信息（领不到，比如今天建太多了，就照旧当没登录） */
  async function startGuest() {
    pending.value = true;
    try {
      const res = await guestDevice();
      setToken(res.token);
      token.value = res.token;
    } catch {
      pending.value = false;
      return;
    }
    await fetchChild();
  }
  /** 体验账号选年级 */
  async function setGuestGrade(grade: number) {
    await guestGrade(grade);
    if (child.value) {
      child.value = { ...child.value, grade };
      writeCache({ child: child.value, points: points.value });
    }
  }
  async function fetchChild() {
    pending.value = true;
    try {
      const [info, kids] = await Promise.all([getInfo(), childOptions()]);
      const id = info.member?.role === 'child' ? info.member.id : 0;
      child.value = kids.find((c) => c.id === id) ?? kids[0] ?? null;
      writeCache(child.value ? { child: child.value, points: points.value } : null);
      if (child.value) void refreshPoints();
    } catch {
      // 凭证失效（请求层已经把它删了）才当成没登录；断网等就继续用本机存着的
      if (!getDeviceToken()) {
        token.value = '';
        child.value = null;
        writeCache(null);
      }
    } finally {
      pending.value = false;
    }
  }

  async function refreshPoints() {
    if (!child.value) return;
    try {
      points.value = (await growthBoard(child.value.id)).child.points || 0;
      writeCache({ child: child.value, points: points.value });
    } catch {
      /* 没有积分也能玩 */
    }
  }

  // ---------------------------------------------------------------- 家长设置这台设备
  /** 家长登录，返回能选的孩子（家长的凭证只用这一会儿，不留在设备上） */
  async function parentLogin(username: string, password: string) {
    // 先等这台设备的身份确认完（比如刚解除、正在领体验账号），别让家长凭证插进来取错孩子
    await inflight;
    const res = await apiLogin(username, password);
    // 只放内存：家长中途离开页面，凭证就没了
    setParentSession(res.token);
    try {
      return await childOptions();
    } catch (e) {
      clearParentSession();
      throw e;
    }
  }

  /** mergeGuest：把这台设备上体验账号的记录并到这个孩子名下 */
  async function bind(id: number, deviceName: string, mergeGuest = false) {
    try {
      const wasGuest = guest.value ? getDeviceToken() : '';
      const res = await bindDevice(id, deviceName, wasGuest, !!wasGuest && mergeGuest);
      // 没并过去：记住体验账号，解除绑定后回到它；并过去了它就没了
      if (wasGuest) saveGuest(mergeGuest ? '' : wasGuest);
      clearParentSession();
      setToken(res.token);
      token.value = res.token;
      loaded.value = false;
      await load();
    } catch (e) {
      // 家长凭证先留着：还在“选孩子”这一步，换一个孩子可以直接再试；离开设置页时 Setup.vue 会清掉
      throw e;
    }
  }

  /** 放弃设置（家长凭证丢掉） */
  function cancelSetup() {
    // 设备凭证一直没动过，丢掉内存里的家长凭证就行
    clearParentSession();
  }

  async function unbind() {
    try {
      await unbindDevice();
    } catch {
      /* 后端失败也在本机解除 */
    }
    removeToken();
    writeCache(null);
    token.value = '';
    child.value = null;
    points.value = 0;
    // 解除以后这台设备回到体验账号（绑定时没并过去的就回到原来那个）
    loaded.value = false;
    void load();
  }

  return { token, child, childId, points, loaded, pending, bound, guest, setGuestGrade, load, refreshPoints, parentLogin, bind, cancelSetup, unbind };
});
