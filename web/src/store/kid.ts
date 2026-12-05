import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { getInfo, login as apiLogin } from '@/api/auth';
import { childOptions, growthBoard, type ChildOption } from '@/api/study';
import { bindDevice, unbindDevice } from '@/api/kid';
import { clearParentSession, getDeviceToken, removeToken, setParentSession, setToken } from '@/utils/token';

/**
 * 孩子端身份：这台设备记住一个孩子。
 *   没绑定：书屋照样能看、能装扮（存本机），课本这些要先请家长设置
 *   绑定：家长在“设置这台设备”登录一次、选孩子，设备拿到孩子账号的长期凭证（一年），以后打开直接进书屋
 */
export const useKidStore = defineStore('kid', () => {
  const token = ref(getDeviceToken());
  const child = ref<ChildOption | null>(null);
  const points = ref(0);
  const loaded = ref(false);

  const bound = computed(() => !!token.value && !!child.value);
  const childId = computed(() => child.value?.id ?? 0);

  /** 打开时读一次：有凭证就取孩子信息；凭证失效会被请求层清掉，回到没绑定的状态 */
  async function load() {
    if (loaded.value) return;
    loaded.value = true;
    if (!token.value) return;
    try {
      const [info, kids] = await Promise.all([getInfo(), childOptions()]);
      const id = info.member?.role === 'child' ? info.member.id : 0;
      child.value = kids.find((c) => c.id === id) ?? kids[0] ?? null;
      if (child.value) void refreshPoints();
    } catch {
      child.value = null;
    }
  }

  async function refreshPoints() {
    if (!child.value) return;
    try {
      points.value = (await growthBoard(child.value.id)).child.points || 0;
    } catch {
      /* 没有积分也能玩 */
    }
  }

  // ---------------------------------------------------------------- 家长设置这台设备
  /** 家长登录，返回能选的孩子（家长的凭证只用这一会儿，不留在设备上） */
  async function parentLogin(username: string, password: string) {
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

  async function bind(id: number, deviceName: string) {
    try {
      const res = await bindDevice(id, deviceName);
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
    token.value = '';
    child.value = null;
    points.value = 0;
  }

  return { token, child, childId, points, loaded, bound, load, refreshPoints, parentLogin, bind, cancelSetup, unbind };
});
