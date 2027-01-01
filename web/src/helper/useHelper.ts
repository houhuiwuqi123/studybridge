import { prof } from '@/utils/frameProf';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useTutorStore } from '@/store/tutor';
import { useKidStore } from '@/store/kid';
import { todayTasks } from '@/api/study';
import { petSound, warmPetSound, type PetSound } from '@/utils/petSound';
import { canSpeak, speak, stopSpeak } from '@/utils/speech';
import { helperClip } from './helperVoice';
import { DRAG_LINES, FEED_LINES, FULL_LINES, HUNGRY_LINES, LAND_LINES, MOODS, NO_SNACK_LINES, PAT_LINES, PLAY_LINES, SLEEP_PLAY_LINES, TIRED_LINES, lineOf, moodOf, nextGap, pickAction, type Action } from '@/utils/assistant';
import { FOODS, OUTFITS, TOYS, feedPet, flushPets, gamePet, levelOf, loadPet, patPet, petTitle, playPet, rewardPet, savePet, syncPet, tickPet, unlockedAt, wearPet, type OutfitItem, type OutfitSlot } from '@/utils/pet';
import { CATCH_LINES, DIZZY_LINES, FACTS, FLING_LINES, FOLLOW_END_LINES, FOLLOW_LINES, LOCKED_LINES, OUTFIT_LINES, OUTFIT_OFF_LINES, POKE_BELLY_LINES, POKE_FOOT_LINES, POKE_HEAD_LINES, POKE_MUCH_LINES, RIDDLE_RIGHT_LINES, RIDDLE_WRONG_LINES, RPS, RPS_DRAW_LINES, RPS_LOSE_LINES, RPS_WIN_LINES, makeRiddle, rpsResult, type RpsKey } from '@/utils/petFun';
import type { RoomScene, PetEvent } from '@/room/RoomScene';
import type { KnockLine, Rect as KnockRect } from '@/room/knock';
import type { BallLine, BallOpts } from '@/room/ball';
import type { NapLine } from '@/room/nap';
import type { LieLine } from '@/room/lie';
import { playOn } from '@/room/trial';
import { bumpThink, markSaid, readAcad, readDesk, readLit, saidAt, thinkLog } from './thoughts';
import { TIPS } from './tips';
import { markRecallSaid, recalls } from '@/book/progress';

/**
 * 学习助手的“大脑”：从 frontadmin/src/components/tutor/TutorWidget.vue 搬来（心情、养成、互动、小游戏、自己做动作和说话），
 * 区别只在“身体”：frontadmin 里它在网页上到处走、能甩出去；孩子端它住在院子里（RoomScene 的 PetActor），只在院子和自己的小屋里活动。
 *   点一下 → 互动菜单；双击 → 戳一戳；按住 → 拎起来放到院子别处；来回摸 → 摸摸头
 *   犯困（晚上）时自己回小屋睡觉，点小屋叫它出来
 */
/** 今天点亮了、还没在书屋说过的那颗星（说过就记上，不再说） */
function litToday(): string | null {
  try {
    const d = new Date();
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const v = JSON.parse(localStorage.getItem('sb.litToday') || '{}') as { d?: string; names?: string[]; told?: boolean };
    if (v.d !== day || v.told || !v.names?.length) return null;
    localStorage.setItem('sb.litToday', JSON.stringify({ ...v, told: true }));
    return v.names[v.names.length - 1];
  } catch {
    return null;
  }
}

export function useHelper(getScene: () => RoomScene | null) {
  const tutor = useTutorStore();
  const kid = useKidStore();
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const rand = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
  const actor = () => getScene()?.pet ?? null;

  // ---------------------------------------------------------------- 声音
  // 书屋立好后空闲时先建好音频（第一次出声不再卡一下：架构师 / 项目经理 12-29）
  warmPetSound();
  const sfx = (name: PetSound) => {
    if (tutor.muted || !tutor.config.sfx_enabled) return;
    // 测试看的（开发服务器 prof.on）：每次出声多久（测试员帧耗时第 3 轮：每页第一次出声 11～155 ms）
    const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
    petSound(name, tutor.config.sfx_volume, tutor.config.avatar);
    if (m0) prof.lap('sfx', m0);
  };
  const voice = (text: string) => {
    const c = tutor.config;
    if (tutor.muted || !canSpeak || !c.tts_enabled || !c.speak_bubbles) return;
    const plain = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}～~]/gu, '').trim();
    if (!plain) return;
    // 孩子还没点过屏幕：iPad 不让出声（欢迎语就是这样），记下来，第一次点的时候气泡还是这句就补读
    if (!gestured) waiting = text;
    // 只放提前合成好的声音（每个形象自己的声音）；没有的句子不出声
    speak(plain, { preset: (t) => helperClip(c.avatar, t) });
  };
  let gestured = false;
  let waiting = '';
  const GESTURES = ['touchend', 'click', 'keydown'] as const;
  const onGesture = () => {
    gestured = true;
    GESTURES.forEach((e) => document.removeEventListener(e, onGesture, true));
    const t = waiting;
    waiting = '';
    if (t && bubble.value === t) voice(t);
  };
  GESTURES.forEach((e) => document.addEventListener(e, onGesture, true));
  const toggleMute = () => {
    tutor.muted = !tutor.muted;
    if (tutor.muted) stopSpeak();
    else petSound('pop', tutor.config.sfx_volume, tutor.config.avatar);
  };

  // ---------------------------------------------------------------- 心情
  const progress = reactive({ done: 0, total: 0 });
  const now = ref(new Date());
  let lastActive = Date.now();
  let celebratedAt = 0;
  const markActive = () => (lastActive = Date.now());
  const loadProgress = async () => {
    if (!kid.bound) return;
    try {
      const r = await todayTasks(kid.childId);
      const all = [...r.main, ...r.side];
      progress.total = all.length;
      progress.done = all.filter((t) => t.status === 2).length;
      rewardNewTasks(progress.done);
    } catch {
      /* 没有任务也没关系 */
    }
  };
  /**
   * 完成任务奖励零食：只由孩子端发（frontadmin 做完任务只庆祝，不发零食）。
   * 每次拿到今天的任务时，和养成数据里记下的“今天已奖励过的完成数”（pet.tasks）比，多完成几个就奖励几个；
   * 这个记录跟着养成数据同步到服务器，几台设备不会重复发。第一次（没有记录）只记下不奖励
   */
  const rewardNewTasks = (done: number) => {
    const today = ymd(new Date());
    const last = pet.tasks;
    if (last && last.day === today && last.done >= done) return;
    const n = !last ? 0 : last.day === today ? done - last.done : done;
    pet.tasks = { day: today, done };
    if (n <= 0) return void savePet(petId(), pet);
    celebratedAt = Date.now();
    now.value = new Date();
    gain(() => {
      for (let i = 0; i < Math.min(n, 5); i++) rewardPet(pet);
    });
    sfx('win');
    react({ key: 'jump', prop: '🎉' }, `你又完成了 ${n} 个任务，真棒！奖励我 ${Math.min(n, 5)} 个零食～`, 4000);
  };
  const mood = computed(() =>
    moodOf({
      done: progress.done,
      total: progress.total,
      hour: now.value.getHours() + now.value.getMinutes() / 60,
      idleSec: (now.value.getTime() - lastActive) / 1000,
      sinceCelebrate: celebratedAt ? (now.value.getTime() - celebratedAt) / 1000 : Infinity,
      strictness: tutor.config.strictness ?? 1,
      canScold: kid.bound,
    }),
  );
  const mode = computed(() => MOODS[mood.value].mode);
  const held = ref(false);
  const petted = ref(false);
  const exprTemp = ref<'' | 'laugh' | 'love' | 'dizzy'>('');
  let exprTimer = 0;
  const showExpr = (e: 'laugh' | 'love' | 'dizzy', ms = 1800) => {
    exprTemp.value = e;
    window.clearTimeout(exprTimer);
    exprTimer = window.setTimeout(() => (exprTemp.value = ''), ms);
  };
  const expr = computed(() => (held.value ? '' : exprTemp.value || (petted.value ? 'love' : '')));
  const action = ref<Action | null>(null);
  const face = computed(() => (held.value ? 'worried' : petted.value || action.value?.key === 'eat' ? 'happy' : mood.value));
  // 把表情、动作交给身体
  watch([face, expr, petted, action], () => actor()?.setPose({ mood: face.value, expr: expr.value, petted: petted.value, action: action.value?.key ?? '' }), { immediate: true });

  // ---------------------------------------------------------------- 养成：饱食 / 心情 / 成长（每个孩子一份，没绑定的设备存本机）
  const petId = () => kid.childId || 0;
  const pet = reactive(loadPet(petId()));
  const lv = computed(() => levelOf(pet.exp));
  const syncNow = async () => {
    const id = petId();
    const next = await syncPet(id);
    if (next && id === petId()) Object.assign(pet, next);
  };
  watch(
    () => JSON.stringify(pet.outfit),
    () => actor()?.setOutfit(pet.outfit),
    { immediate: true },
  );
  let levelTimer = 0;
  const gain = (change: () => void) => {
    const before = lv.value.level;
    change();
    savePet(petId(), pet);
    if (lv.value.level > before) {
      const level = lv.value.level;
      const items = unlockedAt(level).map((o) => o.emoji).join('');
      window.clearTimeout(levelTimer);
      const levelUp = () => {
        // 正在说“还是我”：等它说完（产品 12-22：助手自己发起的话往后排）
        if (artSaying()) return void (levelTimer = window.setTimeout(levelUp, 1000));
        react({ key: 'jump', prop: '🎉' }, `我升到 Lv.${level} 啦，现在是「${petTitle(level)}」！${items ? `解锁了新装扮 ${items}` : ''}`, 5000);
      };
      levelTimer = window.setTimeout(levelUp, 1900);
    }
  };

  // ---------------------------------------------------------------- 菜单、聊天
  const menu = ref(false);
  const chat = ref(false);
  const view = ref<'main' | 'wardrobe' | 'rps' | 'riddle'>('main');
  const openMenu = () => {
    stopFollow();
    menu.value = true;
    sfx('pop');
    view.value = 'main';
    dropSay();
    Object.assign(pet, tickPet(pet));
  };
  const openChat = () => {
    menu.value = false;
    chat.value = true;
    dropSay();
  };

  const pat = () => {
    if (held.value || chat.value) return;
    petted.value = true;
    window.clearTimeout(pettedTimer);
    pettedTimer = window.setTimeout(() => (petted.value = false), 1600);
    hearts.value++;
    if (Date.now() - lastPat > 10000) {
      lastPat = Date.now();
      sfx('purr');
      gain(() => patPet(pet));
      say(rand(PAT_LINES), 2500);
    }
  };
  let pettedTimer = 0;
  let lastPat = 0;
  /** 冒爱心的次数（界面用它播一次爱心动画） */
  const hearts = ref(0);

  const feed = () => {
    if (pet.snacks <= 0) {
      sfx('no');
      return say(rand(NO_SNACK_LINES), 4000);
    }
    if (pet.satiety >= 95) return say(rand(FULL_LINES), 3000);
    sfx('munch');
    gain(() => feedPet(pet));
    react({ key: 'eat', prop: rand(FOODS) }, rand(FEED_LINES));
  };
  let lastPlay = 0;
  const play = () => {
    if (mood.value === 'sleepy') return say(rand(SLEEP_PLAY_LINES), 3000);
    if (Date.now() - lastPlay < 20000) return say(rand(TIRED_LINES), 2500);
    lastPlay = Date.now();
    sfx('boing');
    gain(() => playPet(pet));
    react({ key: 'play', prop: rand(TOYS) }, rand(PLAY_LINES));
  };
  /** 跟我走：跟着手指在院子里走一会儿（出不了院子） */
  let followTimer = 0;
  const follow = () => {
    if (mood.value === 'sleepy') return say(rand(SLEEP_PLAY_LINES), 3000);
    menu.value = false;
    // 跟进屋里了：屋里是学习的地方，跟着走要到院子里
    if (actor()?.roomBound) return say('屋里是学习的地方，我们到院子里再一起走吧！', 3000);
    actor()?.follow(20000);
    say(rand(FOLLOW_LINES), 2500);
    window.clearTimeout(followTimer);
    // 自然走完 20 秒才说“不跟了”；中途被打开菜单、拎起来打断的不说
    followTimer = window.setTimeout(() => say(rand(FOLLOW_END_LINES), 2500), 20000);
  };
  const stopFollow = () => {
    window.clearTimeout(followTimer);
    actor()?.stopFollow();
  };
  /** 进出房子时跟不跟着（默认跟着；存在这台设备上） */
  const FOLLOW_HOME_KEY = 'sb-pet-follow-home';
  const followHome = ref(readFollowHome());
  function readFollowHome() {
    try {
      return localStorage.getItem(FOLLOW_HOME_KEY) !== '0';
    } catch {
      return true;
    }
  }
  const toggleFollowHome = () => {
    followHome.value = !followHome.value;
    try {
      localStorage.setItem(FOLLOW_HOME_KEY, followHome.value ? '1' : '0');
    } catch {
      /* 隐私模式下忽略 */
    }
    getScene()?.setPetFollow(followHome.value);
    say(followHome.value ? '好呀，你进屋我就跟着进屋陪你学习！' : '好的，你进屋学习的时候，我在院子里等你。', 3000);
  };

  // ---------------------------------------------------------------- 装扮
  const outfitsOf = (slot: OutfitSlot) => OUTFITS.filter((o) => o.slot === slot);
  const wear = (o: OutfitItem) => {
    if (o.level > lv.value.level) return say(rand(LOCKED_LINES).replace('{n}', String(o.level)), 3500);
    const on = pet.outfit[o.slot] !== o.key;
    sfx('pop');
    gain(() => wearPet(pet, o));
    react({ key: on ? 'spin' : 'wiggle' }, rand(on ? OUTFIT_LINES : OUTFIT_OFF_LINES), 2200);
  };

  // ---------------------------------------------------------------- 小游戏
  const rps = reactive({ me: '', pet: '', text: '', win: 0, lose: 0 });
  const throwRps = (key: RpsKey) => {
    const mine = RPS.find((r) => r.key === key)!;
    const its = rand(RPS);
    rps.me = mine.emoji;
    rps.pet = its.emoji;
    const r = rpsResult(key, its.key);
    if (r === 1) {
      rps.win++;
      sfx('win');
      rps.text = '你赢了！';
      showExpr('laugh');
      react({ key: 'wave', prop: '👏' }, rand(RPS_WIN_LINES));
    } else if (r === -1) {
      rps.lose++;
      sfx('giggle');
      rps.text = `${tutor.config.name}赢了！`;
      react({ key: 'jump', prop: '🎉' }, rand(RPS_LOSE_LINES));
    } else {
      rps.text = '平手！';
      react({ key: 'wiggle' }, rand(RPS_DRAW_LINES));
    }
    gain(() => gamePet(pet));
  };
  const riddle = reactive({ q: '', a: '', hint: '', options: [] as string[], wrong: [] as string[], done: false });
  const nextRiddle = () => Object.assign(riddle, makeRiddle(riddle.q), { wrong: [], done: false });
  const openRiddle = () => {
    if (!riddle.q || riddle.done) nextRiddle();
    view.value = 'riddle';
  };
  const guess = (o: string) => {
    if (o === riddle.a) {
      riddle.done = true;
      sfx('win');
      showExpr('love', 2200);
      react({ key: 'jump', prop: '🎉' }, rand(RIDDLE_RIGHT_LINES));
      gain(() => gamePet(pet));
    } else {
      riddle.wrong.push(o);
      sfx('no');
      react({ key: 'wiggle' }, rand(RIDDLE_WRONG_LINES));
    }
  };
  const tell = () => {
    menu.value = false;
    // 插画助手讲小知识站着讲（A），不用 F（产品 12-22：F 只给亲密时刻）；3D 照旧
    react({ key: actor()?.artOn ? 'idea' : 'heart', prop: '💡' }, `你知道吗？${rand(FACTS)}`, 12000);
  };

  // ---------------------------------------------------------------- 动作与气泡
  const bubble = ref('');
  /** 正在做的小动作带的小道具（🎾、🍎……） */
  const prop = ref('');
  // 插画助手吃东西时把零食抱在怀里
  watch(prop, (v) => actor()?.setProp(v));
  // 说话时告诉身体（插画困了也不坐着闭眼说；困话除外）
  watch(bubble, (v) => actor()?.setTalking(!!v && !bubbleSleepy));
  let bubbleTimer = 0;
  let actTimer = 0;
  let loopTimer = 0;
  /** 冒一个气泡，并读出来（家长关了“读出气泡”就只显示） */
  /** 这句是困了说的（“好困呀……”）：插画助手坐着说，不站起来（产品 12-22：不然坐下打哈欠 → 站起来说好困 → 又坐下） */
  let bubbleSleepy = false;
  // “想学哪一个？”的状态放在 say 前面（say 里要看；放后面会在声明前被读到）
  const ASK_Q = '想学哪一个？';
  /** 正在问：两个选项（气泡里出两张卡 + “等会儿”）；null = 没在问 */
  const ask = ref<AskOpt[] | null>(null);
  let askTimer = 0;
  let sayId = 0;
  /** 收掉气泡，连还在等转正脸的那句也不出了 */
  function dropSay() {
    sayId++;
    dropAsk();
    bubble.value = '';
    actor()?.setTalking(false);
  }
  /** spoken：读出来的和气泡上的不一样时给（“想学哪一个？”气泡上只写问句，读的时候连两个去处一起读） */
  /** onShow：气泡真出来那一刻（等转正脸时被别的话顶掉就不调）：问过 / 讲过的记账放这里（测试员 c7b） */
  const say = (text: string, ms = 5000, sleepy = false, spoken?: string, onShow?: () => void) => {
    const id = ++sayId;
    const show = () => {
      if (id !== sayId) return;
      if (ask.value && text !== ASK_Q) dropAsk();
      bubbleSleepy = sleepy;
      bubble.value = text;
      onShow?.();
      window.clearTimeout(bubbleTimer);
      bubbleTimer = window.setTimeout(() => (bubble.value = ''), ms);
      voice(spoken ?? text);
    };
    // 试玩（新走法身子会整个转过去）：背对着就先转回正脸再出气泡、出声（设计总监 STYLE 15.7，12-31），最多等 1.8 s（走着背对时先停下迈步转过来）
    const a = actor();
    if (!playOn() || !a || a.faceShown) return show();
    a.setTalking(true);
    const t0 = performance.now();
    const wait = () => {
      if (id !== sayId) return;
      const b = actor();
      if (!b || b.faceShown || performance.now() - t0 > 1800) show();
      else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  };
  const doAction = (a: Action) => {
    if (reduced) return;
    action.value = a;
    prop.value = a.prop ?? '';
    window.clearTimeout(actTimer);
    // 试玩：小跳只跳 2 下（每下 0.5 s），第 2 下落地回弹完（约 1.0 s）再收；转圈 0.55 s + 落地到回平常 0.75 s
    // （测试员小动作补测：1.8 s 连跳 3.5 下、半空收掉；设计总监小动作第 1 轮：转完张着手站 1.1 s）
    const ms = playOn() && a.key === 'jump' ? 1100 : playOn() && a.key === 'spin' ? 1300 : 1800;
    actTimer = window.setTimeout(() => {
      action.value = null;
      prop.value = '';
    }, ms);
  };
  const react = (a: Action, text: string, ms = 2800) => {
    actor()?.inside && actor()?.comeOut();
    doAction(a);
    say(text, ms);
  };
  let count = 0;
  /** 自己做一个动作；每两个动作说一句话（督促时每次都说） */
  const act = (force = false) => {
    const a = actor();
    if (chat.value || menu.value || held.value || a?.following || a?.inside || document.visibilityState !== 'visible') return;
    // 敲屏幕演着的时候不插小动作、不插话（测试员读代码：一段 8 s 约 20～35% 会撞上）
    if (artSaying() || getScene()?.knocking || getScene()?.balling || getScene()?.napping || getScene()?.lying) return;
    // 走着不做、停步 1 s 内也不做（测试员屋里 G：全速走着转了一圈；设计总监：停步后 1 s 内不做小动作）
    if (!force && playOn() && a && (a.busy || a.stillFor < 1)) return;
    if (!tutor.config.antics && !force) return;
    // 刚说过“球卡住啦”：10 s 内不插闲聊（设计总监 465e57f：那句只露 1 帧就被“点我一下，我们聊聊天吧～”盖掉）
    if (!force && Date.now() < quietUntil) return;
    doAction(pickAction(mood.value));
    count++;
    if (force || mode.value === 'strict' || count % 2 === 0) {
      if (!force && mode.value === 'playful' && pet.satiety < 30 && Math.random() < 0.6) return say(rand(HUNGRY_LINES));
      const name = kid.child?.nickname || kid.child?.name || '小朋友';
      const v = { name, left: progress.total - progress.done, done: progress.done };
      let line = lineOf(mood.value, v);
      // 试玩开关开着：闲聊里不说“今天想先学哪一个？”，和带卡片的问句重了、点了却没得选（产品 c7b 定 a；家长端、开关关照旧）
      for (let i = 0; i < 6 && playOn() && line === '今天想先学哪一个？'; i++) line = lineOf(mood.value, v);
      say(line, 5000, mood.value === 'sleepy');
    }
  };
  /** 一会儿做个动作、一会儿在院子里走走；犯困了回小屋睡，醒了出来 */
  const loop = () => {
    window.clearTimeout(loopTimer);
    loopTimer = window.setTimeout(() => {
      now.value = new Date();
      trackRoom();
      // 躺着：别的都停，只有躺平时可能讲一条小知识
      if (getScene()?.lying) {
        if (getScene()?.lyingFlat) startTip();
        return loop();
      }
      const a = actor();
      if (a && !menu.value && !chat.value && !held.value && !a.following && !getScene()?.knocking && !getScene()?.balling && !getScene()?.napping) {
        if (mood.value === 'sleepy') {
          // 屋里犯困：回不了小屋，就打哈欠、说犯困的话（不乱跑）；试玩开关后 40% 的轮次躺下（产品 A）
          if (a.inRoom) {
            if (!maybeLie(true)) act();
          }
          else if (!a.inside && !a.busy) a.goHome(() => a.setSleeping(true));
        } else if (a.inside) a.comeOut();
        else if (knock()) {
          /* 敲屏幕（试玩开关后面） */
        } else if (a.inRoom) {
          // 小念头（试玩开关后面）：轮到屋里时先看能不能问“想学哪一个？”
          if (!startThought() && !maybeLie()) roomPlay();
        }
        else if (tutor.config.antics && !reduced && mode.value === 'playful' && Math.random() < 0.45 && !a.busy) a.wander();
        else act();
      }
      loop();
    }, nextGap(tutor.config.strictness ?? 1, mode.value));
  };
  /**
   * 在屋里：走走、在地毯上玩一会儿；孩子很久没理它（无聊了）就去碰碰家具捣个蛋。
   * 督促模式（严格）不乱跑，只做动作说话；关了“小动作”或系统要求减少动画也不跑
   */
  const ROOM_PLAY_LINES = ['我在地毯上转个圈～', '看我跳得高不高！', '这里软软的，好舒服～', '嘿哈！我在练功夫！'];
  const MISCHIEF_LINES = ['嘿嘿，我把{x}碰了一下～', '{x}，看招！', '咦？{x}怎么晃起来了，不是我干的哦～', '偷偷戳一下{x}……嘘！', '我来帮{x}挠挠痒！'];
  const roomPlay = () => {
    const a = actor();
    const sc = getScene();
    if (artSaying()) return;
    // 问着、讲小知识（或别的话还开着）时不走开、不插话（测试员 c7b 读代码：roomPlay 只看 artSaying，问句约 30% 会被它顶掉）
    if (bubble.value || Date.now() < quietUntil) return;
    if (!a || !sc || a.busy || !tutor.config.antics || reduced || mode.value !== 'playful') return act();
    const idle = (Date.now() - lastActive) / 1000;
    // 试玩开关打开：轮到“屋里玩”时约 1/4 自己玩皮球
    if (playOn() && Math.random() < 0.25 && playBall()) return;
    const r = Math.random();
    // 越无聊越想捣蛋：半分钟没人理就有机会，两分钟以上一半的时候都在捣蛋
    // 试玩开关打开时，捣蛋和敲屏幕之间也隔 ≥ 3 分钟（产品第一节“节奏”）
    const naughty = idle > 30 && r < Math.min(0.5, 0.15 + idle / 300) && (!playOn() || (Date.now() - lastBig >= 180000 && Date.now() - lieEndAt >= 20000));
    if (naughty) {
      const ok = sc.petRoam('mischief', (slot) => {
        if (!slot) return;
        sfx('boing');
        doAction({ key: 'wiggle', prop: '😜' });
        say(rand(MISCHIEF_LINES).replace('{x}', slot.name), 3200);
      });
      if (ok) return void (lastBig = Date.now());
    }
    if (r < 0.75) {
      const play = r < 0.45;
      const ok = sc.petRoam(play ? 'play' : 'walk', () => {
        if (!play) return;
        const go = () => {
          doAction({ key: Math.random() < 0.5 ? 'spin' : 'jump', prop: '✨' });
          if (Math.random() < 0.5) say(rand(ROOM_PLAY_LINES), 2600);
        };
        // 试玩：走到地方先站稳 1 s 再转圈 / 小跳（和 act() 一样；测试员小动作补测：一到地方就转）
        if (!playOn()) return go();
        window.setTimeout(() => {
          const a = actor();
          if (a && !a.busy && a.stillFor >= 0.9 && !sc.balling && !sc.napping) go();
        }, 1000);
      });
      if (ok) return;
    }
    act();
  };
  watch(mood, (m, old) => old && m !== old && act(m === 'worried' || m === 'proud'));

  // ---------------------------------------------------------------- 敲屏幕碎玻璃（第 2 块 ①，试玩开关后面；产品 helper-play-1226 第一、四节）
  /** 这次进书屋的时间（头 30 秒不出） */
  const enteredAt = Date.now();
  /** 上一次“大动作”（敲屏幕、捣蛋）：之间隔 ≥ 3 分钟 */
  let lastBig = 0;
  /** 上一次躺完起来的时间：起来后 20 s 内不开始大动作（产品 A） */
  let lieEndAt = 0;
  const KNOCK_KEY = 'sb-knock';
  /** kind：上一次演的是哪招（v2 两招轮流，不连着两次同一招） */
  type KnockLog = { day: string; n: number; last: number; met: boolean; visits: number; kind?: 'crack' | 'fog' };
  const knockLog = (): KnockLog => {
    const empty = { day: '', n: 0, last: 0, met: false, visits: 0 };
    try {
      return { ...empty, ...(JSON.parse(localStorage.getItem(KNOCK_KEY) || '{}') as Partial<KnockLog>) };
    } catch {
      return empty;
    }
  };
  /** 本地日期 YYYY-MM-DD（和 toLocaleDateString('sv') 一样，不走 Intl：测试员 3bf64cc 敲屏幕开始那一下 qSave 2.8～3.2 ms） */
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const saveKnock = (k: KnockLog) => {
    try {
      localStorage.setItem(KNOCK_KEY, JSON.stringify(k));
    } catch {
      /* 存不了就算了 */
    }
  };
  // 第一次进书屋那一趟不出（先让孩子熟悉）：记进了几趟
  saveKnock({ ...knockLog(), visits: knockLog().visits + 1 });
  /** Room.vue 告诉这边：书屋里开着东西（卡片、任务条、款式选择、装扮锁打开） */
  let uiBusy = () => false;
  const setUiBusy = (f: () => boolean) => (uiBusy = f);
  /** Room.vue 量的 hud 字和按钮、名字牌（裂纹不盖它们） */
  let knockAvoid = (): KnockRect[] => [];
  const setKnockAvoid = (f: () => KnockRect[]) => (knockAvoid = f);
  /** 测试用（开发服务器上 __helper.knockTest）：把 60 秒没点、30 秒刚进来、3 / 10 分钟间隔、一天 2 次缩短 */
  const knockTest = { idle: 60, enter: 30, big: 180, gap: 600, day: 2 };
  // 地址带 ?antic=knock（可加 &v=fog|crack 指定哪招）：门槛缩短（产品 knock-v2-scope 测试钩子）
  try {
    if (/[?&]antic=knock(?![a-z])/.test(location.search + location.hash)) Object.assign(knockTest, { idle: 2, enter: 3, big: 0, gap: 5, day: 99 });
  } catch {
    /* 不管 */
  }
  /** 门槛：第一个不满足的原因，'' = 可以演（测试员按产品第一节的单子逐条验） */
  /** 三样互动共用的门槛（产品第一节）：第一个不满足的原因 */
  const gagCommon = () => {
    const a = actor();
    const sc = getScene();
    if (!a || !sc) return 'no-pet';
    if (!playOn()) return 'play-off';
    if (!tutor.config.antics) return 'antics-off';
    if (document.visibilityState !== 'visible') return 'hidden';
    // 竖着拿、盖着“把平板横过来吧”（App.vue 同一条媒体查询）：不演（测试员敲屏幕第 2 轮：盖着还在演、“叮”照响）
    if (matchMedia('(orientation: portrait) and (pointer: coarse)').matches) return 'portrait';
    if (menu.value || chat.value || uiBusy()) return 'ui';
    if (held.value || a.flying || a.following || a.inside || a.busy || sc.knocking || sc.balling || sc.napping || sc.lying) return 'pet-busy';
    if (bubble.value || artSaying()) return 'talking';
    if (Date.now() - lieEndAt < 20000) return 'just-up';
    if (mood.value === 'sleepy') return 'sleepy';
    if (mode.value !== 'playful') return 'not-playful';
    // 放最后：问话、小知识、躺一躺把 reduced 当可以，前面那些（菜单、气泡、忙着）照样要查（测试员 c7a 读代码）
    if (reduced) return 'reduced';
    return '';
  };
  const knockWhy = (force = false) => {
    const common = gagCommon();
    if (common) return common;
    if (force) return '';
    const now = Date.now();
    const k = knockLog();
    const T = knockTest;
    if (k.visits <= 1) return 'first-visit';
    if (now - enteredAt < T.enter * 1000) return 'just-entered';
    if (now - lastActive < T.idle * 1000) return 'touched';
    if (now - lastBig < T.big * 1000) return 'big-gap';
    if (k.day === ymd(new Date()) && k.n >= T.day) return 'day-max';
    if (now - k.last < T.gap * 1000) return 'gap';
    return '';
  };
  const KNOCK_LINES: Record<KnockLine, string> = {
    oops: '哎呀！',
    fixed: '别怕，我修好啦！',
    gentle: '真的 iPad 可要轻轻点哦。',
    thanks: '谢谢你帮我修好！',
    found: '被你发现啦～',
    hah: '哈——',
    wiped: '嘿嘿，被你擦掉啦！',
    here: '你在呀！',
  };
  /**
   * 敲屏幕 v2（哈气画画 + 修好 / 擦掉后接“想学哪一个？”）的总开关：候选 8 关着，只出裂纹、和 6db9a64 一样；
   * 候选 9 测完再打开（项目经理 01-02：没过关卡的功能进主线要放在默认关的开关后面）。
   * 测试：地址带 ?antic=knock&v=fog 仍能指定出雾；带 knockv2=1 按打开了测（轮流、修好 / 擦掉后接问），孩子碰不到
   */
  const KNOCK_V2 = ((): boolean => {
    try {
      return /[?&]knockv2=1(?![0-9])/.test(location.search + location.hash);
    } catch {
      return false;
    }
  })();
  /**
   * 敲屏幕 v2 这次演哪招（产品 knock-v2-scope）：第一次见（还没见过裂纹）先出裂纹，好把“真的 iPad 要轻轻点”说到；
   * 之后两招轮流，不连着两次同一招。测试：地址带 ?antic=knock&v=fog|crack 指定
   */
  const knockKind = (): 'crack' | 'fog' => {
    try {
      const m = /[?&]v=(fog|crack)\b/.exec(location.search + location.hash);
      if (m && /[?&]antic=knock\b/.test(location.search + location.hash)) return m[1] as 'crack' | 'fog';
    } catch {
      /* 不管 */
    }
    if (!KNOCK_V2) return 'crack';
    // 只在屋里出雾（项目经理 01-02）：院子里直接裂纹，不取 knockFog
    if (!actor()?.inRoom) return 'crack';
    const k = knockLog();
    if (!k.met) return 'crack';
    return k.kind === 'fog' ? 'crack' : 'fog';
  };
  /**
   * 孩子帮着修好 / 擦掉以后接“想学哪一个？”（产品 knock-v2-scope：被叫回来的孩子马上有事做）：
   * 和演完的邀请共用这一趟的名额（visitAsked），一天问几次、被拒几次照旧；不再要求“25 s 没点”——孩子刚被叫回来。
   * 星星淡完、转回正脸以后（knock 的 done 已经等过），再让“谢谢 / 擦掉啦”那句露 1.5 s
   */
  const askAfterKnock = (tries = 0) => {
    // 等着问的这段不插闲聊、不自己去玩（测试员 c9b：2.24 s 冒出“要不要比赛背单词？”把问抢了）
    quietUntil = Math.max(quietUntil, Date.now() + (tries ? 1000 : 1500) + 600);
    window.setTimeout(() => {
      if (!playOn() || visitAsked) return;
      // 第一次修好说的“真的 iPad 可要轻轻点哦”不能被盖掉：等它说完再问（最多再等 3 s）
      if (bubble.value === KNOCK_LINES.gentle) return tries < 3 ? askAfterKnock(tries + 1) : undefined;
      const k = thinkLog();
      if (k.ask >= askTest.dayAsk || k.refuse >= askTest.dayRefuse) return;
      // “谢谢 / 擦掉啦 / 被你发现啦”那句还挂着会挡住问（talking；测试员 c9a 读代码）：是这几句就先收掉
      const lines = [KNOCK_LINES.thanks, KNOCK_LINES.wiped, KNOCK_LINES.found, KNOCK_LINES.fixed];
      if (lines.includes(bubble.value)) bubble.value = '';
      startAsk(true);
    }, tries ? 1000 : 1500);
  };
  /** 试着敲一次屏幕：门槛不过、找不到站的地方就不演（force：测试用，只看助手和界面忙不忙） */
  const knock = (force = false) => {
    // 测试看的（开发服务器 prof.on）：敲屏幕开始那一下哪步贵（测试员帧耗时第 5 轮）
    const PD = import.meta.env.DEV && prof.on;
    let m0 = PD ? performance.now() : 0;
    const why = knockWhy(force);
    if (PD) m0 = prof.lap('qWhy', m0);
    if (why) return false;
    const sc = getScene();
    if (!sc) return false;
    const avoid = knockAvoid();
    if (PD) m0 = prof.lap('qAvoid', m0);
    const ok = sc.knock(avoid, {
      say: (l) => {
        // “哈——”只出气泡不出声（产品 knock-v2-scope）
        if (l === 'hah') return say(KNOCK_LINES[l], 1200, false, '');
        say(KNOCK_LINES[l], l === 'gentle' ? 3200 : 2200);
        // “哎呀！”：汗滴（STYLE 15.6）
        if (l === 'oops') getScene()?.fxSweat();
      },
      sfx: (n) => sfx(n),
      first: !knockLog().met,
      kind: playOn() ? knockKind() : 'crack',
      done: (how, kind) => {
        const k = knockLog();
        if (kind === 'crack' && (how === 'self' || how === 'crack' || how === 'pet')) k.met = true;
        if (how !== 'lost' && how !== 'other') k.kind = kind;
        saveKnock(k);
        if (playOn() && (KNOCK_V2 || kind === 'fog') && (how === 'crack' || how === 'pet' || how === 'wiped')) askAfterKnock();
      },
    });
    if (PD) m0 = prof.lap('qScene', m0);
    if (!ok) return false;
    lastBig = Date.now();
    const k = knockLog();
    const today = ymd(new Date());
    if (k.day !== today) Object.assign(k, { day: today, n: 0 });
    k.n++;
    k.last = Date.now();
    // 存档挪到下一轮事件里，不占开演那一帧
    window.setTimeout(() => saveKnock(k), 0);
    if (PD) prof.lap('qSave', m0);
    return true;
  };
  // 菜单、聊天打开：正在演的敲屏幕、玩皮球收掉
  watch([menu, chat], ([m, c]) => {
    if (!m && !c) return;
    getScene()?.stopKnock();
    getScene()?.stopBall();
  });

  // ---------------------------------------------------------------- 睡懒觉（第 2 块 ③，试玩开关后面；产品第二节）
  const NAP_KEY = 'sb-nap';
  type NapLog = { day: string; open: string };
  const napLog = (): NapLog => {
    const empty = { day: '', open: '' };
    try {
      return { ...empty, ...(JSON.parse(localStorage.getItem(NAP_KEY) || '{}') as Partial<NapLog>) };
    } catch {
      return empty;
    }
  };
  const dayOf = (d: Date) => ymd(d);
  /** 测试用（__helper.napTest）：抽中的比例 */
  const napTestCfg = { chance: 1 / 3 };
  /**
   * 能不能睡（第一个不满足的原因）：当天第一次打开书屋、6:30～17:00、约 1/3 的日子、不连着两天、在院子里；
   * 减少动态也睡（只留静态睡姿和 Zzz）。force 只看助手在不在、开关、在不在院子
   */
  const napWhy = (force = false) => {
    const a = actor();
    const sc = getScene();
    if (!a || !sc) return 'no-pet';
    if (!playOn()) return 'play-off';
    if (!tutor.config.antics) return 'antics-off';
    if (a.inRoom || held.value || a.flying || a.following) return 'not-yard';
    if (sc.napping) return 'napping';
    if (force) return '';
    const now = new Date();
    const k = napLog();
    if (k.open === dayOf(now)) return 'not-first';
    const m = now.getHours() * 60 + now.getMinutes();
    if (m < 6 * 60 + 30 || m >= 17 * 60) return 'time';
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    if (k.day === dayOf(y)) return 'yesterday';
    return '';
  };
  const NAP_LINES: Record<NapLine, () => string> = {
    more: () => '唔……再睡一会儿……',
    wake: () => (new Date().getHours() < 12 ? rand(['啊！我睡过头啦～早上好！', '哈——欠，谢谢你叫醒我！']) : '嘿嘿，午觉睡得好香！'),
    self: () => '咦，你来啦？我刚醒～',
    enter: () => '等等我！我也要进去！',
  };
  /** 打开书屋时调一次（Room.vue，欢迎语之前）：抽中就在院子里睡着，欢迎语换成“呼……噜……” */
  const napOnOpen = (force = false) => {
    const why = napWhy(force);
    const k = napLog();
    const today = dayOf(new Date());
    // 当天第一次打开：记下来（抽没抽中都算打开过）
    const first = k.open !== today;
    if (why === '' || why === 'time' || why === 'yesterday') k.open = today;
    const go = !why && (force || (first && Math.random() < napTestCfg.chance));
    if (go) {
      const ok = getScene()!.startNap({
        reduced,
        say: (l) => {
          if (l === 'more') {
            // 顶掉“呼……噜……”，1.5 s 后收起
            say(NAP_LINES.more(), 1500);
            return;
          }
          if (l === 'enter') return say(NAP_LINES.enter(), 2400);
          // 起床那句配招手（助手招手的动作在 nap.ts 里）
          say(NAP_LINES[l](), 3000);
        },
        // 不管怎么结束（叫醒、拎起来、出门收掉），还挂着的“呼……噜……”都收掉（测试员读代码：stop 收掉时会一直挂着）
        done: () => {
          if (bubble.value === '呼……噜……') bubble.value = '';
        },
      });
      if (ok) {
        k.day = today;
        lastBig = Date.now();
        // “呼……噜……”只出气泡、不读（睡着这段一直挂着）
        bubbleSleepy = true;
        bubble.value = '呼……噜……';
        window.clearTimeout(bubbleTimer);
        bubbleTimer = window.setTimeout(() => getScene()?.napping && bubble.value === '呼……噜……' && (bubble.value = ''), 65000);
      }
    }
    try {
      localStorage.setItem(NAP_KEY, JSON.stringify(k));
    } catch {
      /* 存不了就算了 */
    }
    return go;
  };

  // ---------------------------------------------------------------- 自己玩皮球（第 2 块 ②，试玩开关后面；产品第三节）
  const BALL_KEY = 'sb-ball';
  type BallLog = { day: string; n: number; last: number };
  const ballLog = (): BallLog => {
    const empty = { day: '', n: 0, last: 0 };
    try {
      return { ...empty, ...(JSON.parse(localStorage.getItem(BALL_KEY) || '{}') as Partial<BallLog>) };
    } catch {
      return empty;
    }
  };
  /** 这一次在屋里玩了几次（出屋再进来重新数） */
  let ballInRoom = 0;
  let wasInRoom = false;
  /** 测试用（__helper.ballTest）：20 秒没点、30 秒刚进来、3 分钟间隔、一次在屋里 2 次、一天 4 次 */
  const ballTest = { idle: 20, enter: 30, gap: 180, room: 2, day: 4 };
  const ballWhy = (force = false) => {
    const a = actor();
    const sc = getScene();
    if (a && a.inRoom !== wasInRoom) {
      wasInRoom = a.inRoom;
      ballInRoom = 0;
    }
    const common = gagCommon();
    if (common) return common;
    if (!a!.inRoom) return 'not-room';
    if (!sc!.hasBall) return 'no-ball';
    if (!force) {
      const now = Date.now();
      const k = ballLog();
      const T = ballTest;
      if (now - enteredAt < T.enter * 1000) return 'just-entered';
      if (now - lastActive < T.idle * 1000) return 'touched';
      if (now - lastBig < T.gap * 1000) return 'big-gap';
      if (ballInRoom >= T.room) return 'room-max';
      if (k.day === ymd(new Date()) && k.n >= T.day) return 'day-max';
      if (now - k.last < T.gap * 1000) return 'gap';
    }
    // 球在助手够不着的地方（PROJECT 第 26 节；测试员方案 C 第 7 轮：点“玩球”没反应、也不说为什么）
    const reach = sc!.ballReachable();
    if (reach === 'stuck') return 'unreachable';
    if (reach === 'far') return 'far';
    return '';
  };
  const BALL_LINES: Record<BallLine, string> = {
    tired: '踢累啦，歇一歇～',
    pass: '传给我！',
    pass3: '我们传了 3 次啦！',
    pass5: '5 次！你踢得真准！',
    stuck: '球卡住啦，再踢一下～',
    back: '接到啦，还给你～',
    mine: '我来～',
    ouch: '哎呀，踢到我啦～',
  };
  /** 试着自己玩一次皮球 */
  let stuckSaid = 0;
  /** 到这之前闲着不插话（说完“球卡住啦”10 s） */
  let quietUntil = 0;
  const sayStuck = () => {
    say(BALL_LINES.stuck, 2600);
    quietUntil = Date.now() + 10000;
    getScene()?.hintBall();
  };
  const playBall = (force = false) => {
    const why = ballWhy(force);
    if (why) {
      // 孩子点的（菜单 / 开发地址）够不着：说一句，20 s 内不重复（开发地址每 0.5 s 重试）
      if (why === 'unreachable' && force && Date.now() - stuckSaid > 20000) {
        stuckSaid = Date.now();
        sayStuck();
      }
      return false;
    }
    return getScene()!.playBall(ballOpts());
  };
  const ballOpts = (): BallOpts => ({
    say: (l) => (l === 'stuck' ? sayStuck() : say(BALL_LINES[l], 2400)),
    sfx: (n) => sfx(n),
    done: () => undefined,
    // 从“发现”那一下起才扣次数、算间隔（离球远先溜达过去，途中被打断不算）
    began: () => countBall(),
  });
  /**
   * 孩子把球正冲着没在玩球的助手点（产品 12-29 定 A）：闲着就接住踢回、顺势开始传球（不看间隔、次数门槛：孩子邀它就陪）；
   * 在演别的不能打断：睡懒觉的当被点了一下（照睡懒觉的反应），别的缩一下说“哎呀，踢到我啦～”，不开始传球
   */
  const ballAtPet = (busy: boolean): BallOpts | null => {
    markActive();
    if (!busy) return ballOpts();
    const sc = getScene();
    if (sc?.napping) {
      sc.napTap();
      return null;
    }
    sfx('squeak');
    // 敲屏幕正冒着“哎呀！”：只出声，不再叠一句（设计总监 12-29）
    if (bubble.value !== KNOCK_LINES.oops) say(BALL_LINES.ouch, 1800);
    return null;
  };
  const countBall = () => {
    lastBig = Date.now();
    ballInRoom++;
    const k = ballLog();
    const today = ymd(new Date());
    if (k.day !== today) Object.assign(k, { day: today, n: 0 });
    k.n++;
    k.last = Date.now();
    try {
      localStorage.setItem(BALL_KEY, JSON.stringify(k));
    } catch {
      /* 存不了就算了 */
    }
    return true;
  };

  // ---------------------------------------------------------------- 第一次以插画出现（试用开关后面，产品决定 4 条件 3）
  /** 说过“还是我”的形象：本机记一份，养成数据（跟着同步到服务器）也记一份，哪边有就不再说 */
  const ART_MET_KEY = 'sb-helper-art-met';
  let artTimer = 0;
  /** “还是我”说到什么时候：这 4 秒里助手自己发起的话往后排，孩子点出来的照常 */
  let artUntil = 0;
  function artSaying() {
    return Date.now() < artUntil;
  }
  const metArt = (kind: string) => {
    let local: string[] = [];
    try {
      local = JSON.parse(localStorage.getItem(ART_MET_KEY) || '[]') as string[];
    } catch {
      /* 读不了就当没说过 */
    }
    if (local.includes(kind) || pet.met?.includes(kind)) return;
    /*
     * 等孩子能好好听的时候再说（产品 12-22）：助手看得见（不在小屋里）的时间满 6 秒，而且
     * 没被拎着 / 没在飞、不在小屋里、菜单和聊天关着、没有别的气泡、页面在前台，连着 2 次（隔 1 秒）都这样才说。
     * 这次一直等不到就不说、不记，下次进来从头等。说出口时才记下（测试 12-22：先记再等，中途关页面就永远听不到）
     */
    window.clearInterval(artTimer);
    let seen = 0;
    let ready = 0;
    artTimer = window.setInterval(() => {
      const a = actor();
      if (!a) return;
      if (!a.inside) seen++;
      const ok = seen >= 6 && !held.value && !a.flying && !a.inside && !menu.value && !chat.value && !bubble.value && document.visibilityState === 'visible';
      ready = ok ? ready + 1 : 0;
      if (ready < 2) return;
      window.clearInterval(artTimer);
      try {
        localStorage.setItem(ART_MET_KEY, JSON.stringify([...local, kind]));
      } catch {
        /* 存不了也照说 */
      }
      pet.met = [...(pet.met ?? []), kind];
      savePet(petId(), pet);
      artUntil = Date.now() + 4000;
      react({ key: 'wave' }, '看，我变成画里的样子啦！还是我哦～', 4000);
    }, 1000);
  };

  // ---------------------------------------------------------------- 身体那边来的事件
  let pokes: number[] = [];
  const onPet = (e: PetEvent) => {
    if (e.type === 'art') return metArt(e.kind);
    markActive();
    const a = actor();
    // 敲屏幕演着的时候点助手：算帮着修（被你发现啦～），不开菜单
    if ((e.type === 'tap' || e.type === 'poke') && getScene()?.knockTouchPet()) return;
    // 躺一躺：点、戳、摸一下就起来，说“嗯？你叫我呀～”，起好了弹菜单；拎起来马上收掉，下面照常说被拎的话（产品 A）
    // 已经站起来（转身 / 伸懒腰）再点：马上收掉，按平常的点走（产品 c7j：“你叫我呀”只在身子还贴着地时说）
    if (getScene()?.lieStanding) getScene()?.lieStop('tap');
    if (getScene()?.lying) {
      if (e.type === 'grab') getScene()?.lieStop('held');
      else if (e.type === 'tap' || e.type === 'poke' || e.type === 'pat') {
        menu.value = false;
        if (getScene()?.lieTap()) {
          say('嗯？你叫我呀～', 2500);
          window.setTimeout(() => !menu.value && !chat.value && openMenu(), 950);
        }
        return;
      }
    }
    // 睡懒觉：点、戳（双击）、摸都算一下，不弹菜单、不算转晕；拎起来直接醒，下面照常说被拎的话
    if (getScene()?.napping) {
      if (e.type === 'grab') getScene()?.napHeld();
      else if (e.type === 'tap' || e.type === 'poke' || e.type === 'pat') {
        menu.value = false;
        getScene()?.napTap();
        return;
      }
    }
    if (e.type === 'grab') {
      held.value = true;
      menu.value = false;
      window.clearTimeout(followTimer);
      // 飞在空中被接住
      if (e.caught) return say(rand(CATCH_LINES), 1500);
      sfx('squeak');
      return say(rand(DRAG_LINES), 2000);
    }
    if (e.type === 'drop') {
      held.value = false;
      if (e.fling) {
        sfx('whee');
        return say(rand(FLING_LINES), 1200);
      }
      sfx('boing');
      showExpr('laugh', 1200);
      return say(rand(LAND_LINES), 1500);
    }
    if (e.type === 'land') {
      // 甩出去落地：撞过篱笆就转晕
      if (e.bounces) {
        sfx('dizzy');
        showExpr('dizzy', 3200);
        doAction({ key: 'spin', prop: '💫' });
        return say(rand(DIZZY_LINES), 3200);
      }
      sfx('boing');
      return say(rand(LAND_LINES), 1500);
    }
    if (e.type === 'pat') return pat();
    if (a?.inside) {
      // 点小屋：叫醒它
      a.setSleeping(false);
      a.comeOut(() => react({ key: 'wave', prop: '👋' }, mood.value === 'sleepy' ? '呼……被你叫醒啦，早点睡哦～' : '我来啦！'));
      return;
    }
    if (e.type === 'tap') return menu.value ? (menu.value = false) : openMenu();
    if (e.type !== 'poke') return;
    // 戳一戳：头、肚子、脚反应不一样；戳太多会转晕
    menu.value = false;
    const t = Date.now();
    pokes = [...pokes.filter((x) => t - x < 8000), t];
    if (pokes.length >= 4) {
      pokes = [];
      sfx('dizzy');
      showExpr('dizzy', 2600);
      return react({ key: 'spin', prop: '💫' }, rand(POKE_MUCH_LINES));
    }
    sfx(e.part === 'foot' ? 'boing' : 'giggle');
    if (e.part === 'head') {
      showExpr('laugh');
      react({ key: 'wiggle' }, rand(POKE_HEAD_LINES));
    } else if (e.part === 'belly') {
      showExpr('laugh', 2200);
      react({ key: 'wiggle' }, rand(POKE_BELLY_LINES));
    } else react({ key: 'jump' }, rand(POKE_FOOT_LINES));
  };

  /** 庆祝一下（sb-celebrate 事件）；零食只按完成的任务发，所以这里重新拿一次今天的任务，多完成了才奖励 */
  const celebrate = () => {
    celebratedAt = Date.now();
    now.value = new Date();
    sfx('win');
    loadProgress().then(() => act(true));
  };

  let clockTimer = 0;
  let progressTimer = 0;
  const ACTIVE = ['pointerdown', 'keydown', 'wheel'] as const;
  let startTimer = 0;
  const onPageHide = () => flushPets();
  // 断网时玩的记录先存本机，联网后再同步
  const onOnline = () => void syncNow();
  onMounted(() => {
    ACTIVE.forEach((e) => window.addEventListener(e, markActive, { passive: true }));
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    window.addEventListener('sb-celebrate', celebrate);
    void syncNow().then(loadProgress);
    // 今天在星辰学院点亮过新星（学院记在 sb.litToday）：回书屋先说一句、望远镜闪一下，只一次（产品 helper-play-1226 第六节 C，试玩开关后面）
    const lit = playOn() ? litToday() : null;
    if (lit) {
      window.setTimeout(() => {
        say(`你今天点亮了「${lit}」星！`, 3600);
        getScene()?.fxGlintTelescope();
      }, 1200);
    }
    startTimer = window.setTimeout(() => act(), lit ? 6000 : 2500);
    loop();
    clockTimer = window.setInterval(() => {
      now.value = new Date();
      Object.assign(pet, tickPet(pet));
    }, 20000);
    progressTimer = window.setInterval(loadProgress, 90000);
  });
  watch(
    () => kid.childId,
    () => {
      Object.assign(pet, loadPet(petId()));
      void syncNow().then(loadProgress);
    },
  );
  onBeforeUnmount(() => {
    GESTURES.forEach((e) => document.removeEventListener(e, onGesture, true));
    flushPets();
    ACTIVE.forEach((e) => window.removeEventListener(e, markActive));
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('sb-celebrate', celebrate);
    [bubbleTimer, actTimer, loopTimer, pettedTimer, exprTimer, followTimer, levelTimer, startTimer].forEach((t) => window.clearTimeout(t));
    window.clearInterval(artTimer);
    stopSpeak();
    window.clearInterval(clockTimer);
    window.clearInterval(progressTimer);
  });

  /** 身体刚放进院子 / 换了形象：把现在的表情和装扮同步过去 */
  const attach = () => {
    const a = actor();
    if (!a) return;
    a.setOutfit(pet.outfit);
    a.setProp(prop.value);
    // 新的身体也要知道正在说话（候选复测：夜里说“还是我”说到一半坐回去闭眼）
    a.setTalking(!!bubble.value && !bubbleSleepy);
    a.setPose({ mood: face.value, expr: expr.value, petted: petted.value, action: action.value?.key ?? '' });
  };


  // ---------------------------------------------------------------- 屋里躺一躺（产品 helper-talk-1231 A，设计 STYLE 15.7；试玩开关后面）
  /** 测试用（__helper.lieCfg，或地址带 ?antic=lie）：没点几秒、进屋几秒、两次间隔、大动作后几秒 */
  const lieCfg = { idle: 20, enter: 30, gap: 240, big: 50 };
  try {
    if (/[?&]antic=lie\b/.test(location.search + location.hash)) Object.assign(lieCfg, { idle: 2, enter: 3, gap: 5, big: 0 });
  } catch {
    /* 不管 */
  }
  let visitLies = 0;
  let lastLie = 0;
  const LIE_LINES: Record<LieLine, () => string> = {
    // “晒晒太阳”只在白天、躺在地毯上时说（测试员 c7e：地毯外也说）
    // 白天躺在地毯上就说地毯那句（候选 8：地毯上躺得下的地方本来就少，再一半一半更难听到）
    down: () => (getScene()?.petOnRug() && new Date().getHours() >= 7 && new Date().getHours() < 18 ? '地毯上晒晒太阳～' : '躺一会儿，看看天花板～'),
    sleepy: () => '好困……躺一下下……',
    up: () => '好啦，休息够啦！',
  };
  /** 能不能躺：第一个不满足的原因 */
  const lieWhy = (sleepy = false, force = false) => {
    const c = gagCommon();
    // 静态姿势不算动效：减少动态也躺；犯困那条另走
    if (c && c !== 'reduced' && !(sleepy && c === 'sleepy')) return c;
    const a = actor()!;
    if (!a.inRoom) return 'not-room';
    if (a.busy || a.stillFor < 1) return 'moving';
    if (mood.value === 'worried') return 'worried';
    if (force) return '';
    const T = lieCfg;
    const now = Date.now();
    if (now - lastActive < T.idle * 1000) return 'touched';
    if (!roomSince || now - roomSince < T.enter * 1000) return 'just-in';
    if (now - lastBig < T.big * 1000) return 'big';
    if (visitLies >= 2) return 'visit-cap';
    if (now - lastLie < T.gap * 1000) return 'gap';
    return '';
  };
  /** 抽中就走到地毯上（没地毯找块空地），站稳了躺下 */
  const maybeLie = (sleepy = false, force = false) => {
    if (!playOn() || lieWhy(sleepy, force)) return false;
    if (!force && Math.random() >= (sleepy ? 0.4 : 0.15)) return false;
    const lie = (n = 0) => {
      const a = actor();
      const sc = getScene();
      if (!a || !sc || !a.inRoom) return;
      if (a.busy || a.stillFor < 0.6) {
        if (n < 20) window.setTimeout(() => lie(n + 1), 150);
        return;
      }
      const ok = sc.startLie({
        reduced,
        sleepy,
        say: (l) => say(LIE_LINES[l](), 3000),
        done: () => (lieEndAt = Date.now()),
      });
      if (ok) {
        visitLies++;
        lastLie = Date.now();
      }
    };
    return !!getScene()?.petRoam('lie', () => lie());
  };

  // ---------------------------------------------------------------- 小念头：问“想学哪一个？”（产品 helper-talk-1231 B，设计 STYLE 15.7；试玩开关后面）
  /** 一个去处：书桌的课 / 星辰学院的星；name 印在选项卡上，go 是点了去哪 */
  type AskOpt = { kind: 'desk' | 'star'; name: string; go: { path: string; query?: Record<string, string> } };
  /** 测试用（__helper.askTest，或地址带 ?antic=ask）：没点屏幕几秒、进屋几秒、两个小念头间隔、大动作后几秒、等几秒没人点就收、一天问几次、被拒几次就不问 */
  const askTest = { idle: 25, enter: 45, gap: 180, big: 40, wait: 12, dayAsk: 3, dayRefuse: 2, dayTip: 4 };
  try {
    if (/[?&]antic=(ask|tip)\b/.test(location.search + location.hash)) Object.assign(askTest, { idle: 2, enter: 3, gap: 5, big: 0, wait: 12 });
  } catch {
    /* 不管 */
  }
  /** 这一趟进屋：什么时候进来的、出了几个小念头、问过没有 */
  let roomSince = 0;
  let visitThinks = 0;
  let visitAsked = false;
  let lastThink = 0;
  /**
   * 离开屋子从什么时候起：出去了、过 2 s 再看一次还在外面，才算这一趟结束（测试员 c9c：走到门口那一下 inRoom 闪一下 false 把“这一趟问过”清掉，同一趟问了两次）。
   * trackRoom 跟着助手定时轮走（22～40 s 一轮），所以实际是连着两轮都看到在外面：出去 ≥ 一轮才算新的一趟，进进出出不重新问（测试员 c9e 读代码）
   */
  let outSince = 0;
  function trackRoom() {
    const a = actor();
    if (!a?.inRoom) {
      if (!outSince) outSince = Date.now();
      if (Date.now() - outSince >= 2000) roomSince = 0;
      return;
    }
    outSince = 0;
    if (roomSince) return;
    roomSince = Date.now();
    visitThinks = 0;
    visitAsked = false;
    visitLies = 0;
  }
  /** 能给的去处（最多两个）：书桌停在哪一课、学院推荐哪颗星；没去过就给“去看看” */
  const askOpts = (): AskOpt[] => {
    const d = readDesk();
    const st = readAcad();
    return [
      d?.lesson ? { kind: 'desk', name: d.lesson, go: { path: '/course/book', query: { book: String(d.book) } } } : { kind: 'desk', name: '翻翻课本', go: { path: '/course/book' } },
      st ? { kind: 'star', name: `点亮「${st.name}」`, go: { path: '/lab/hall', query: { course: st.course, node: st.node } } } : { kind: 'star', name: '星辰学院', go: { path: '/lab/hall' } },
    ];
  };
  /** 读出来的那句：“想学哪一个？「认识钟表」，还是去点亮「训练」？” */
  const askSpoken = (o: AskOpt[]) => {
    const d = readDesk();
    const st = readAcad();
    const desk = d?.lesson ? `「${d.lesson}」` : '去翻翻课本';
    const star = st ? `去点亮「${st.name}」` : '去星辰学院看看';
    return o.length > 1 ? `${ASK_Q}${desk}，还是${star}？` : `${ASK_Q}${o[0].kind === 'desk' ? desk : star}？`;
  };
  /** 能不能出一个小念头（问 / 讲小知识）：第一个不满足的原因，'' = 可以（测试员按产品 B 节逐条验） */
  const thinkWhy = (kind: 'ask' | 'tip', force = false) => {
    const c = gagCommon();
    // 躺平着只讲小知识（产品 A / B）
    const flat = kind === 'tip' && !!getScene()?.lyingFlat;
    // 问话不是动效：减少动态也问
    if (c && c !== 'reduced' && !(flat && c === 'pet-busy')) return c;
    const a = actor()!;
    if (!a.inRoom) return 'not-room';
    if (!flat && (a.busy || a.stillFor < 1)) return 'moving';
    if (force) return '';
    const T = askTest;
    const now = Date.now();
    if (now - lastActive < T.idle * 1000) return 'touched';
    if (!roomSince || now - roomSince < T.enter * 1000) return 'just-in';
    const d = new Date();
    const m = d.getHours() * 60 + d.getMinutes();
    if (m >= 21 * 60 + 30 || m < 6 * 60 + 30) return 'night';
    // 大动作（捣蛋、敲屏幕）开始的时间 + 演的时间：开始后 T.big 秒内不问
    if (now - lastBig < T.big * 1000) return 'big';
    if (visitThinks >= 2) return 'visit-cap';
    if (now - lastThink < T.gap * 1000) return 'gap';
    const k = thinkLog();
    if (kind === 'tip') return k.tip >= T.dayTip ? 'day-cap' : '';
    if (visitAsked) return 'asked-visit';
    if (k.ask >= T.dayAsk) return 'day-cap';
    if (k.refuse >= T.dayRefuse) return 'refused';
    return '';
  };
  const askWhy = (force = false) => thinkWhy('ask', force);
  const tipWhy = (force = false) => thinkWhy('tip', force);
  /**
   * 挑一条小知识（产品 B 节“从哪儿来”）：① 讲完 ≥ 1 天的课里一句“今天我学会了”（隔得最久没提的先）
   * ② 点亮过的星 ③ 好奇小知识（按年级，不知道年级只用低年级）；同一条 7 天内不重复
   */
  const pickTip = (): { text: string; mark: () => void } | null => {
    const now = Date.now();
    const week = 7 * 864e5;
    const rs = Object.entries(recalls())
      .filter(([, r]) => now - r.doneAt >= 864e5 && now - r.saidAt >= week && r.learned.length)
      .sort((a, b) => a[1].saidAt - b[1].saidAt || a[1].doneAt - b[1].doneAt);
    if (rs.length) {
      const [key, r] = rs[0];
      return { text: `还记得《${r.title}》吗？${r.learned[Math.floor(Math.random() * r.learned.length)]}`, mark: () => markRecallSaid(key) };
    }
    const stars = readLit().filter((s) => now - saidAt(`star:${s.course}:${s.id}`) >= week);
    if (stars.length) {
      const s = stars[Math.floor(Math.random() * stars.length)];
      return { text: `还记得「${s.name}」吗？${s.desc}`, mark: () => markSaid(`star:${s.course}:${s.id}`) };
    }
    const g = kid.child?.grade ?? 0;
    const pool = TIPS.filter((t) => (g >= 3 ? true : t.grade === 'low') && now - saidAt(t.id) >= week);
    if (!pool.length) return null;
    const t = pool[Math.floor(Math.random() * pool.length)];
    return { text: t.text, mark: () => markSaid(t.id) };
  };
  /** 讲一条小知识：读出来，不放按钮，9 s 收 */
  const startTip = (force = false) => {
    if (tipWhy(force)) return false;
    const t = pickTip();
    if (!t) return false;
    visitThinks++;
    lastThink = Date.now();
    // 讲着的时候小动作、闲聊不插（测试员 c7b：课的回忆 2 s 就被闲聊盖掉，还记了 7 天不重复）；等转正脸最多 1.8 s 也算上
    quietUntil = Date.now() + 9000 + 1800;
    say(getScene()?.lyingFlat ? `我躺着想到……${t.text}` : t.text, 9000, false, undefined, () => {
      bumpThink('tip');
      t.mark();
    });
    return true;
  };
  /** 轮到屋里时：能问又能讲就对半抽，只能讲就讲 */
  const startThought = () => {
    const canAsk = !askWhy();
    const canTip = !tipWhy();
    if (canAsk && (!canTip || Math.random() < 0.5)) return startAsk();
    return canTip ? startTip() : false;
  };
  function dropAsk() {
    window.clearTimeout(askTimer);
    ask.value = null;
  }
  /** 问一次：气泡写“想学哪一个？”，下面两张选项卡；12 s 没人点悄悄收掉，算没人理一次 */
  const startAsk = (force = false) => {
    if (askWhy(force)) return false;
    const opts = askOpts();
    if (!opts.length) return false;
    ask.value = opts;
    visitAsked = true;
    visitThinks++;
    lastThink = Date.now();
    const ms = askTest.wait * 1000;
    // 问着的时候小动作、闲聊不插（测试员 c7b：问句 2 s 就被“要不要比赛背单词？”换掉）；问句真出来才算今天问过一次
    quietUntil = Date.now() + ms + 1800;
    say(ASK_Q, ms, false, askSpoken(opts), () => bumpThink('ask'));
    window.clearTimeout(askTimer);
    askTimer = window.setTimeout(() => {
      if (!ask.value) return;
      dropAsk();
      bumpThink('refuse');
      if (bubble.value === ASK_Q) bubble.value = '';
    }, ms);
    return true;
  };
  /** 点了一个去处：说“好，走！”，交回给 Room.vue 去闪那件家具、跳过去 */
  const askPick = (i: number) => {
    const o = ask.value?.[i];
    if (!o) return null;
    dropAsk();
    quietUntil = 0;
    say('好，走！', 1500);
    return o;
  };
  /** 点“等会儿”：这一趟不再问，算拒绝一次 */
  const askLater = () => {
    if (!ask.value) return;
    dropAsk();
    bumpThink('refuse');
    visitAsked = true;
    quietUntil = Date.now() + 3000;
    say('好～想学了就点我！', 3000);
  };
  return {
    reduced,
    tutor,
    pet,
    lv,
    mood,
    mode,
    menu,
    chat,
    view,
    bubble,
    prop,
    hearts,
    rps,
    riddle,
    MOODS,
    RPS,
    petTitle,
    outfitsOf,
    toggleMute,
    openMenu,
    openChat,
    feed,
    play,
    pat,
    follow,
    followHome,
    toggleFollowHome,
    wear,
    throwRps,
    openRiddle,
    nextRiddle,
    guess,
    tell,
    say,
    react,
    knock,
    knockWhy,
    knockTest,
    ask,
    startAsk,
    askWhy,
    startTip,
    tipWhy,
    /** 测试用：屋里躺一躺（force 不看门槛和抽签） */
    maybeLie,
    lieWhy,
    lieCfg,
    askTest,
    askPick,
    askLater,
    playBall,
    ballAtPet,
    ballWhy,
    ballTest,
    napOnOpen,
    /** 测试用：屋里“走去玩 / 溜达”一次（plan-antic room-play 量到地方先站稳 1 s） */
    roomPlay,
    napWhy,
    napTest: napTestCfg,
    setUiBusy,
    setKnockAvoid,
    onPet,
    attach,
    celebrate,
  };
}

export type Helper = ReturnType<typeof useHelper>;
