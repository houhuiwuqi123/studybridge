<template>
    <div class="layer" role="dialog" aria-modal="true" :aria-label="`探索舱：${node.name}`" :style="{ '--c': course.color }">
        <div class="cabin">
            <!-- 头部：哪颗星 + 三步 -->
            <header class="cabin-head">
                <div class="who">
                    <small>{{ course.code }} · {{ node.en }}</small>
                    <b>{{ node.name }}</b>
                </div>
                <ol class="steps" aria-label="探索步骤">
                    <li v-for="(s, i) in STEPS" :key="s.key" :class="{ on: step === s.key, ok: stepOk(s.key) }">
                        <button type="button" :disabled="!canGo(s.key)" @click="go(s.key)">
                            <span class="n">{{ stepOk(s.key) ? '✓' : i + 1 }}</span>{{ s.label }}
                        </button>
                    </li>
                </ol>
                <button type="button" class="x" aria-label="关闭探索舱" @click="emit('close')">✕</button>
            </header>

            <!-- ================================================================ ① 学一学 -->
            <section v-if="step === 'learn'" class="learn">
                <div class="ltabs" role="tablist" aria-label="学一学">
                    <button v-for="t in LEARN_TABS" :key="t.key" type="button" role="tab" :aria-selected="sub === t.key" :class="{ on: sub === t.key, ok: subOk(t.key) }" :disabled="!subOpen(t.key)" @click="sub = t.key">
                        {{ t.icon }} {{ t.label }}
                    </button>
                    <button v-if="sub === 'lesson' && !popLesson" type="button" class="alt" @click="classic = !classic">{{ classic ? '🎙️ 听老师讲' : '📄 看图文版' }}</button>
                </div>

                <!-- 孩子端（web/）：讲知识只用立体书（翻页讲故事），课备好就自动翻开；讲完回来做小检查；中途合上书可以再翻开 -->
                <div v-if="sub === 'lesson' && popLesson" class="pop-wrap">
                    <div class="pop-card">
                        <div class="pop-book" aria-hidden="true">📖</div>
                        <div class="pop-text">
                            <b>翻开立体书，听学习助手讲「{{ node.name }}」</b>
                            <span>故事、翻盖里的小秘密、真实的航天任务、动手做……讲完回来做小检查。</span>
                        </div>
                        <n-button type="primary" size="large" :loading="!lesson && !popFailed" :disabled="!lesson" @click="openPop">{{ popFailed && !lesson ? '这节课还没准备好' : heard ? '再听一遍' : '翻开书 ▶' }}</n-button>
                    </div>
                </div>

                <!-- 听老师讲：白板课（按年级段备一次，反复用） -->
                <div v-else-if="sub === 'lesson' && !classic" class="talk-wrap">
                    <TalkPlayer
                        :source="talkSrc"
                        theme="dark"
                        :title="node.name"
                        subject="academy"
                        :can-edit="canEdit"
                        :has-pdf="false"
                        :homework="true"
                        end-label="📝 去做小检查"
                        end-say="这节课就讲到这里，去做个小检查吧！"
                        wait-tip="也可以先点上面的「看图文版」读一读，备好了回来就能上课。"
                        @talk="onTalk"
                        @finished="heard = true"
                        @homework="sub = 'check'"
                    />
                </div>

                <!-- 图文版：以前的微课卡片（没配大模型时也能学） -->
                <template v-else-if="sub === 'lesson'">
                <div v-if="!lesson" class="wait"><span class="spinner" aria-hidden="true" />正在准备这颗星的微课…</div>
                <template v-else>
                    <div class="pager" role="tablist" aria-label="微课">
                        <button v-for="(p, i) in PAGES" :key="p.key" type="button" role="tab" :aria-selected="page === i" :class="{ on: page === i, ok: i < page }" @click="page = i">
                            {{ p.icon }} {{ p.label }}
                        </button>
                    </div>
                    <article :key="page" class="lcard">
                        <template v-if="curPage === 'hook'">
                            <span class="lk">情境</span>
                            <p class="hook">{{ lesson.hook }}</p>
                        </template>

                        <!-- 真实任务：先猜，再揭晓 -->
                        <template v-else-if="curPage === 'mission' && lesson.mission">
                            <span class="lk">真实任务 · {{ lesson.mission.tag }}</span>
                            <h3 class="m-title">🚀 {{ lesson.mission.title }}</h3>
                            <p class="m-setup">{{ lesson.mission.setup }}</p>
                            <p class="qq">🤔 {{ lesson.mission.ask }}</p>
                            <div class="opts">
                                <button
                                    v-for="(o, i) in lesson.mission.options"
                                    :key="i"
                                    type="button"
                                    class="opt"
                                    :class="{ right: guess !== null && i === lesson.mission.answer, picked: guess === i && i !== lesson.mission.answer }"
                                    :disabled="guess !== null"
                                    @click="guess = i"
                                >
                                    <i>{{ 'ABC'[i] }}</i>{{ o }}
                                </button>
                            </div>
                            <div v-if="guess !== null" class="reveal">
                                <b>{{ guess === lesson.mission.answer ? '🎯 猜对了！真实情况是这样的：' : '💡 很多人也会这么猜。真实情况是：' }}</b>
                                <p>{{ lesson.mission.reveal }}</p>
                            </div>
                            <p v-else class="muted small">先猜一猜再看答案——猜错了也没关系，科学家也常常猜错。</p>
                        </template>

                        <template v-else-if="curPage === 'points'">
                            <span class="lk">核心</span>
                            <ul class="points">
                                <li v-for="(t, i) in lesson.points" :key="i"><i>{{ i + 1 }}</i>{{ t }}</li>
                            </ul>
                            <div v-if="lesson.words?.length" class="words">
                                <button v-for="w in lesson.words" :key="w.term" type="button" class="wcard" :class="{ flip: flipped.includes(w.term) }" :aria-pressed="flipped.includes(w.term)" @click="flip(w.term)">
                                    <span class="front"><b>{{ w.term }}</b><small>{{ w.en }}</small><em>点我翻面</em></span>
                                    <span class="back">{{ w.def }}</span>
                                </button>
                            </div>
                            <details v-if="lesson.deeper" class="deeper">
                                <summary>🔭 再深一点（想多知道一些的点开）</summary>
                                <p>{{ lesson.deeper }}</p>
                            </details>
                            <div v-if="lesson.role" class="role">
                                <span aria-hidden="true">👩‍🚀</span>
                                <p><b>真实工作里，谁在做这件事？</b>{{ lesson.role.name }}：{{ lesson.role.does }}</p>
                            </div>
                        </template>

                        <template v-else-if="curPage === 'try'">
                            <span class="lk">动手试试</span>
                            <p class="try">{{ lesson.tryit }}</p>
                            <label class="tried"><input v-model="tried" type="checkbox" /> 我试过了（可以先跳过，回头再做）</label>
                        </template>

                        <!-- 小检查：一题一题来，全部答对才算学完 -->
                    </article>
                    <div class="nav">
                        <n-button quaternary :disabled="page === 0" @click="page--">← 上一张</n-button>
                        <span class="muted">{{ page + 1 }} / {{ PAGES.length }}</span>
                        <n-button v-if="page < PAGES.length - 1" type="primary" :disabled="nextBlocked" @click="page++">下一张 →</n-button>
                        <n-button v-else type="primary" @click="(heard = true), (sub = 'check')">看完了，去小检查 →</n-button>
                    </div>
                </template>
                </template>

                <!-- 小检查：答错换一道同类的，全部答对才算学完 -->
                <article v-else-if="sub === 'check'" class="lcard">
                    <StarCheck v-if="checks.length" :key="checkRound" :checks="checks" :points="checkPoints" @done="onChecked" />
                    <div v-else class="wait"><span class="spinner" aria-hidden="true" />正在准备小检查…</div>
                </article>

                <!-- 想一想 + 课后动手做 -->
                <article v-else class="lcard">
                    <p v-if="checkedMastery !== null" class="why ok">{{ checkedMastery === 100 ? '🎉 小检查全部一次答对！' : `✓ 小检查完成，答错的题也弄懂了（一次答对 ${checkedMastery}%）` }}</p>
                    <span class="lk">想一想</span>
                    <p class="qq">{{ node.question }}</p>
                    <n-input v-model:value="thought" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" placeholder="没有标准答案，写下你的想法（可以不写）" maxlength="500" />
                    <TryitRecord v-if="tryitText && learned" :child-id="childId" :course="ck" :node="node.id" :text="tryitText" :saved="tryitSaved" @saved="emit('changed', $event)" />
                    <div v-else-if="tryitText" class="tryit">
                        <span class="lk">🛠️ 课后动手做</span>
                        <p>{{ tryitText }}</p>
                        <small class="muted">学完以后去做一做，做完回来记下结果（点亮页也能记）。</small>
                    </div>
                    <div class="nav">
                        <n-button quaternary @click="(checkRound++), (sub = 'check')">↺ 再做一次小检查</n-button>
                        <n-button type="primary" :loading="busy" @click="finishLearn">学完了，去闯一闯 →</n-button>
                    </div>
                </article>
            </section>

            <!-- ================================================================ ② 闯一闯 -->
            <section v-else-if="step === 'play'" class="play">
                <!-- 独自 / 组队 -->
                <div class="mode-bar">
                    <div class="seg" role="radiogroup" aria-label="挑战方式">
                        <button type="button" role="radio" :aria-checked="!teamMode" :class="{ on: !teamMode }" :disabled="!!active" @click="setTeam(false)">🧑‍🚀 独自挑战</button>
                        <button type="button" role="radio" :aria-checked="teamMode" :class="{ on: teamMode }" :disabled="!!active" @click="setTeam(true)">👥 组队挑战</button>
                    </div>
                    <div v-if="teamMode" class="team">
                        <template v-if="room">
                            <span class="code">队伍 <b>{{ room.code }}</b></span>
                            <span v-if="!online" class="offline" role="status">⚠️ 还没连上服务器，正在重试…（别人暂时看不到这支队伍）</span>
                            <span class="mate me">{{ me.avatar }} {{ me.name }}（我）</span>
                            <span v-for="p in peers" :key="p.id" class="mate" :title="p.doing">{{ p.avatar }} {{ p.name }}<i v-if="p.doing">{{ p.doing }}</i></span>
                            <span v-if="!peers.length" class="muted">{{ teamPublic ? '📣 已经公开到组队广场，小伙伴马上能看到；也可以直接把队伍号告诉他' : '把队伍号告诉伙伴，他点“组队挑战”输入队伍号就能进来' }}</span>
                        </template>
                        <template v-else>
                            <n-checkbox v-if="!watchOnly" v-model:checked="publicTeam" size="small" title="公开后，别的小伙伴会在组队广场看到这支队伍并收到提醒">公开到组队广场</n-checkbox>
                            <n-button size="small" type="primary" ghost @click="openTeam">开一支队伍</n-button>
                            <n-input v-model:value="joinCode" size="small" class="join" maxlength="4" placeholder="队伍号" @keydown.enter="joinTeam" />
                            <n-button size="small" ghost :disabled="joinCode.trim().length !== 4" @click="joinTeam">加入</n-button>
                        </template>
                    </div>
                </div>

                <div class="play-grid" :class="{ 'with-chat': !!room }">
                <div class="play-main">
                <!-- 抽卡 -->
                <template v-if="!active">
                    <p class="deck-tip">
                        {{ teamMode ? '组队时只抽能一起做的卡。谁抽到的，全队都会看到。' : '随机抽一张，也可以自己挑一张。完成任意一张，就能点亮这颗星。' }}
                    </p>
                    <div class="deck">
                        <button
                            v-for="c in deck"
                            :key="c.key"
                            type="button"
                            class="pcard"
                            :class="{ hot: rollingKey === c.key, picked: picked === c.key, dim: !!picked && picked !== c.key }"
                            :disabled="rolling || (teamMode && !room)"
                            @click="choose(c.key)"
                        >
                            <span class="pc-icon" aria-hidden="true">{{ c.icon }}</span>
                            <span class="pc-kind">{{ c.kind }}<b v-if="c.team"> · 👥 可组队</b></span>
                            <span class="pc-title">{{ titleOf(c) }}</span>
                            <small>{{ c.goal }}</small>
                        </button>
                    </div>
                    <div class="deck-actions">
                        <n-button v-if="!picked" type="primary" size="large" :disabled="rolling || (teamMode && !room)" @click="roll">🎲 随机抽一张</n-button>
                        <template v-else>
                            <n-button type="primary" size="large" @click="start">开始挑战：{{ titleOf(card!) }} →</n-button>
                            <n-button v-if="rerolls > 0" size="large" ghost :disabled="rolling" @click="roll">再抽一次（还剩 {{ rerolls }} 次）</n-button>
                        </template>
                    </div>
                </template>

                <!-- 正在挑战 -->
                <template v-else>
                    <div class="goal-bar">
                        <span>{{ active.icon }} <b>{{ titleOf(active) }}</b></span>
                        <small>完成条件：{{ active.goal }}</small>
                        <button type="button" class="ghost" @click="quit">换一张</button>
                    </div>

                    <div v-if="active.ch.type === 'game'" class="screen">
                        <TrainBot v-if="active.ch.game === 'trainbot'" :child-id="childId" @done="onGameDone" />
                        <RoverGame v-else-if="active.ch.game === 'rover-levels'" mode="levels" :start-level="active.ch.level" :child-id="childId" :me="me" @done="onGameDone" />
                        <RoverGame v-else mode="studio" :child-id="childId" :me="me" :room="room?.code" @done="onGameDone" />
                    </div>

                    <div v-else-if="active.ch.type === 'lab'" class="lab-go">
                        <p>这是一个完整的情境挑战，会在新窗口里一步步进行。达成目标就能点亮这颗星。</p>
                        <n-button type="primary" @click="labShow = true">进入挑战</n-button>
                    </div>

                    <div v-else class="scenario">
                        <div v-if="!scenario" class="wait"><span class="spinner" aria-hidden="true" />AI 正在为你生成情境…</div>
                        <template v-else>
                            <p class="scene-text">{{ scenario.scene }}</p>
                            <p class="task"><b>任务</b>{{ scenario.task }}</p>
                            <p class="task"><b>想一想</b>{{ scenario.question }}</p>

                            <!-- 单人：写自己的办法 → 导师肯定一处、追问一句 → 回应追问 → 点亮 -->
                            <MentorChat
                                v-if="active.ch.type === 'ai'"
                                :key="activeKey ?? ''"
                                :send="(b) => askMentor({ ...mentorBase(), ...b })"
                                :ethics="ethicsCourse"
                                :knowledge-label="`用上了「${node.name}」`"
                                finish-label="点亮这颗星 ✦"
                                :busy="busy"
                                @finish="complete"
                            />

                            <!-- 团队：认领角色 + 共享方案板 -->
                            <template v-else>
                                <div class="roles">
                                    <button v-for="r in scenario.roles" :key="r.key" type="button" class="role" :class="{ mine: myPlan.role === r.key, taken: !!takenBy(r.key) && myPlan.role !== r.key }" :disabled="!!takenBy(r.key) && myPlan.role !== r.key" @click="claim(r.key)">
                                        <span class="r-icon">{{ r.icon }}</span>
                                        <b>{{ r.name }}</b>
                                        <small>{{ r.job }}</small>
                                        <em v-if="myPlan.role === r.key">我</em>
                                        <em v-else-if="takenBy(r.key)">{{ takenBy(r.key)!.avatar }} {{ takenBy(r.key)!.name }}</em>
                                    </button>
                                </div>
                                <div class="board">
                                    <div v-for="(p, id) in others" :key="id" class="entry">
                                        <span class="who">{{ p.avatar }} {{ p.name }} · {{ roleName(p.role) || '还没选角色' }}</span>
                                        <p>{{ p.text || '正在想…' }}</p>
                                    </div>
                                    <div class="entry mine">
                                        <span class="who">{{ me.avatar }} 我 · {{ roleName(myPlan.role) || '先在上面认领一个角色' }}</span>
                                        <n-input v-model:value="myPlan.text" type="textarea" :disabled="!myPlan.role" :autosize="{ minRows: 2, maxRows: 6 }" placeholder="写下你这个角色负责的部分…" maxlength="500" @update:value="typed" />
                                    </div>
                                </div>
                                <n-button type="primary" block :disabled="!myPlan.role || myPlan.text.trim().length < 6" :loading="busy" @click="submitTeam">交出团队方案，一起点亮 ✦</n-button>
                            </template>
                        </template>
                    </div>
                </template>
                </div>

                <!-- 队伍聊天：自由聊天，联系方式 / 住址 / 脏话会自动打码，家长能看到 -->
                <aside v-if="room" class="chat" aria-label="队伍聊天">
                    <div class="chat-head">
                        <b>💬 队伍聊天</b>
                        <button type="button" class="ding" :aria-pressed="dingOn" :title="dingOn ? '收到消息会响一声，点一下关掉' : '提示音已关，点一下打开'" @click="toggleDing">
                            {{ dingOn ? '🔔 提示音' : '🔕 已静音' }}
                        </button>
                    </div>
                    <div ref="chatBox" class="chat-list" aria-live="polite">
                        <p v-if="!chats.length" class="muted">打个招呼吧！说说你想怎么做～</p>
                        <div v-for="(m, i) in chats" :key="i" class="msg" :class="{ mine: m.mine }">
                            <span class="m-who">{{ m.from.avatar }} {{ m.mine ? '我' : m.from.name }}</span>
                            <span class="m-text">{{ m.text }}</span>
                            <small v-if="m.flags.length" class="m-flag" :title="`已打码：${flagText(m.flags)}`">🛡️ 已打码</small>
                        </div>
                    </div>
                    <!-- 孩子端的体验账号：只能看，不能发言（请家长登录后再一起聊） -->
                    <p v-if="watchOnly" class="muted">体验账号只能看大家聊天；请爸爸妈妈登录后，就能一起说话啦。</p>
                    <div v-if="!watchOnly" class="quick">
                        <button v-for="q in QUICK" :key="q" type="button" @click="say(q)">{{ q }}</button>
                    </div>
                    <div v-if="!watchOnly" class="chat-input">
                        <n-input v-model:value="draft" size="small" maxlength="200" placeholder="说点什么…（回车发送）" @keydown.enter.prevent="say(draft)" />
                        <n-button size="small" type="primary" :disabled="!draft.trim()" @click="say(draft)">发送</n-button>
                    </div>
                    <small class="muted">请不要发电话、微信、家庭住址，系统会自动打码。</small>
                </aside>
                </div>
            </section>

            <!-- ================================================================ ③ 点亮 -->
            <section v-else class="done">
                <div class="burst" aria-hidden="true"><span>✦</span></div>
                <h2>「{{ node.name }}」已点亮</h2>
                <p v-if="clearedName" class="muted">完成的挑战：{{ clearedName }}</p>
                <p v-if="thoughtSaved" class="saved">你的想法：{{ thoughtSaved }}</p>
                <TryitRecord v-if="tryitText" class="done-tryit" :child-id="childId" :course="ck" :node="node.id" :text="tryitText" :saved="tryitSaved" @saved="emit('changed', $event)" />
                <div class="done-actions">
                    <n-button type="primary" size="large" @click="emit('close')">回到星图，看看哪颗星亮了 →</n-button>
                    <n-button size="large" ghost @click="go('play')">再闯一张</n-button>
                </div>
            </section>
        </div>

        <LabPlayer v-if="labCur" :show="labShow" :child-id="childId" :challenge="labCur" @close="labShow = false" @change="onLabChange" />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, inject, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
// 探索舱第一次打开 ≤ 150 KB（架构师 ARCH 第 10 节，候选 7）：游戏、实验只在用到时才取；白板课孩子端永远走立体书、用不到
const TrainBot = defineAsyncComponent(() => import('./TrainBot.vue'));
const RoverGame = defineAsyncComponent(() => import('./RoverGame.vue'));
const LabPlayer = defineAsyncComponent(() => import('./LabPlayer.vue'));
import { aiScenario, labGameProgress, labHall, learnStar, lightStar, logRoom, starLesson, starTalk, starTalkSource, type AiScenario, type GameProgress, type LabChallengeItem } from '@/api/lab';
import type { Talk, TalkCheck } from '@/api/course';
const TalkPlayer = defineAsyncComponent(() => import('@/components/course/talk/TalkPlayer.vue'));
import StarCheck from './StarCheck.vue';
import MentorChat from './MentorChat.vue';
import TryitRecord from './TryitRecord.vue';
import { askMentor } from '@/api/lab';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { deckOf, TRAIN_PASS, type Card, type Course, type KNode } from '@/utils/academy';
import { lessonOf, type Lesson, type Quiz } from '@/utils/academyLessons';
import { joinRoom, newRoomCode, type ChatMsg, type Peer, type Room, type RoomMeta } from '@/utils/collab';
import { FLAG_TEXT, type ChatFlag } from '@/utils/chatSafe';
import { messageDing } from '@/utils/petSound';
import { celebrate } from '@/utils/celebrate';

/**
 * 探索舱：一颗知识星的三步
 *   ① 学一学：听老师讲（白板课，按年级段备课；没备好时可以看图文版）→ 小检查（答错换一道同类的，全部答对才算学完，记下一次答对的比例）→ 想一想 + 课后动手做
 *   ② 闯一闯：一副情境挑战卡，随机抽（可以再抽一次）或者自己挑；可以独自，也可以组队（队伍号；组队只抽能一起做的卡，抽卡、开始、方案全队同步）
 *   ③ 点亮：学完 + 完成一张卡，这颗星才亮，和它相连的星跟着亮起来
 */
/** join：从组队广场 / 提醒点进来时要加入的队伍号 */
/** team：孩子端第二版探索舱点“组队挑战”进来，学完了就直接进闯一闯的组队（后台不传，行为不变） */
const props = defineProps<{ course: Course; node: KNode; childId: number; me: { name: string; avatar: string }; games: GameProgress | null; labs: LabChallengeItem[]; join?: string; team?: boolean }>();
const emit = defineEmits<{ close: []; changed: [GameProgress]; lit: [KNode]; goto: [string, string] }>();
const message = useMessage();
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Step = 'learn' | 'play' | 'done';
const STEPS: { key: Step; label: string }[] = [
    { key: 'learn', label: '学一学' },
    { key: 'play', label: '闯一闯' },
    { key: 'done', label: '点亮' },
];
const ck = computed(() => props.course.key);
const learned = computed(() => !!props.games?.learned?.[ck.value]?.includes(props.node.id));
const lit = computed(() => !!props.games?.stars?.[ck.value]?.includes(props.node.id));
const stepOk = (s: Step) => (s === 'learn' ? learned.value : s === 'play' || s === 'done' ? lit.value : false);
const canGo = (s: Step) => s === 'learn' || (s === 'play' && learned.value) || (s === 'done' && lit.value);
const step = ref<Step>('learn');
const go = (s: Step) => {
    if (!canGo(s)) return;
    step.value = s;
    if (s === 'play') resetPlay();
};
const busy = ref(false);

// ---------------------------------------------------------------- ① 学一学
type Sub = 'lesson' | 'check' | 'think';
const LEARN_TABS: { key: Sub; icon: string; label: string }[] = [
    { key: 'lesson', icon: '🎙️', label: '听老师讲' },
    { key: 'check', icon: '📝', label: '小检查' },
    { key: 'think', icon: '💭', label: '想一想' },
];
const sub = ref<Sub>('lesson');
/** 看图文版（老师还没备好课、没配大模型时） */
const classic = ref(false);
/** 讲一讲听完了（或图文版看完了） */
const heard = ref(false);
/** 这次做完小检查的掌握度（第一次就答对的比例），没做是 null */
const checkedMastery = ref<number | null>(null);
const checkRound = ref(0);
const talk = ref<Talk | null>(null);
const store = useUserStore();
const canEdit = computed(() => !store.isChild());
const talkSrc = computed(() => starTalkSource({ child_id: props.childId, course: ck.value, node: props.node.id }));
const onTalk = (t: Talk | null) => {
    if (t) talk.value = t;
};
const subOpen = (k: Sub) => k !== 'think' || checkedMastery.value !== null || learned.value;
const subOk = (k: Sub) => (k === 'lesson' ? heard.value || learned.value : k === 'check' ? checkedMastery.value !== null || learned.value : learned.value);
/** 小检查题库：老师备课时出的；没有就用图文版微课里的题 */
const checks = computed<TalkCheck[]>(() => {
    if ((talk.value?.checks?.length ?? 0) >= 3) return talk.value!.checks!;
    return quizList.value.map((q, i) => ({ type: 'choice', point: i, stem: q.q, options: q.options, answer: [q.options[q.answer]], explain: q.why }));
});
const checkPoints = computed(() => ((talk.value?.checks?.length ?? 0) >= 3 ? talk.value!.points.map((p) => p.title) : []));
const tryitText = computed(() => talk.value?.tryit || lesson.value?.tryit || '');
const tryitSaved = computed(() => props.games?.tryit?.[`${ck.value}:${props.node.id}`]);
const onChecked = (m: number) => {
    checkedMastery.value = m;
    sub.value = 'think';
};
const ALL_PAGES = [
    { key: 'hook', icon: '🌌', label: '情境' },
    { key: 'mission', icon: '🚀', label: '真实任务' },
    { key: 'points', icon: '💡', label: '核心' },
    { key: 'try', icon: '🛠️', label: '动手' },
] as const;
const lesson = ref<Lesson | null>(null);
/** 课取不到、也没有内置的：立体书按钮不再转圈 */
const popFailed = ref(false);
/** 孩子端提供：用立体书讲这颗星（讲完返回 true）；后台里没有，照旧用白板课 */
const popLesson = inject<((course: string, node: KNode, lesson: Lesson) => Promise<boolean>) | null>('sb-pop-lesson', null);
const popOpen = ref(false);
async function openPop() {
    if (!popLesson || !lesson.value || popOpen.value) return;
    popOpen.value = true;
    const id = props.node.id;
    try {
        if ((await popLesson(ck.value, props.node, lesson.value)) && props.node.id === id) {
            heard.value = true;
            sub.value = 'check';
        }
    } finally {
        popOpen.value = false;
    }
}
/** 孩子端：进到“听老师讲”、课也备好了，就直接翻开书（每颗星自动翻开一次；中途合上了就停在“翻开书”那里，不再自己弹出来） */
let autoOpened = '';
watch(
    () => [step.value, sub.value, lesson.value, props.node.id] as const,
    ([st, sb, l, id]) => {
        const key = `${ck.value}:${id}`;
        if (!popLesson || st !== 'learn' || sb !== 'lesson' || !l || heard.value || autoOpened === key) return;
        autoOpened = key;
        void openPop();
    },
    { immediate: true },
);
/** 没有真实任务的微课（比如大模型生成的）就跳过那一页 */
const PAGES = computed(() => ALL_PAGES.filter((p) => p.key !== 'mission' || !!lesson.value?.mission));
const page = ref(0);
const curPage = computed(() => PAGES.value[page.value]?.key ?? 'hook');
const tried = ref(false);
/** 想一想：写下的想法（可以不写） */
const thought = ref('');
// 真实任务：先猜再揭晓
const guess = ref<number | null>(null);
// 关键词卡：翻过来的
const flipped = ref<string[]>([]);
const flip = (t: string) => (flipped.value = flipped.value.includes(t) ? flipped.value.filter((x) => x !== t) : [...flipped.value, t]);
// 图文版微课里的题：老师没备好课时当小检查的题库
const quizList = computed<Quiz[]>(() => (lesson.value ? [lesson.value.quiz, ...(lesson.value.quizzes ?? [])] : []));
/** 真实任务要先猜一下才能往下翻 */
const nextBlocked = computed(() => curPage.value === 'mission' && guess.value === null);
const resetLearn = () => {
    page.value = 0;
    tried.value = false;
    guess.value = null;
    flipped.value = [];
    sub.value = 'lesson';
    classic.value = false;
    heard.value = false;
    checkedMastery.value = null;
    talk.value = null;
};
const finishLearn = async () => {
    busy.value = true;
    try {
        const g = await learnStar({ child_id: props.childId, course: ck.value, node: props.node.id, thought: thought.value.trim() || undefined, mastery: checkedMastery.value ?? undefined });
        emit('changed', g);
        step.value = 'play';
        resetPlay();
    } finally {
        busy.value = false;
    }
};

// ---------------------------------------------------------------- ② 闯一闯：卡组
const teamMode = ref(false);
const fullDeck = computed(() => deckOf(props.node));
const deck = computed(() => (teamMode.value ? fullDeck.value.filter((c) => c.team) : fullDeck.value));
const labOf = (c: Card) => (c.ch.type === 'lab' ? props.labs.find((l) => l.title.startsWith(c.ch.title)) : undefined);
const titleOf = (c: Card) => labOf(c)?.title ?? c.ch.title;
const picked = ref<string | null>(null);
const card = computed(() => fullDeck.value.find((c) => c.key === picked.value) ?? null);
const rolling = ref(false);
const rollingKey = ref<string | null>(null);
const rerolls = ref(1);
const activeKey = ref<string | null>(null);
const active = computed(() => fullDeck.value.find((c) => c.key === activeKey.value) ?? null);
const scenario = ref<AiScenario | null>(null);

// ---------------------------------------------------------------- 导师（components/lab/MentorChat.vue）：交了方案先肯定一处、追问一句，孩子回应了追问才点亮（伦理课是“辩友”）
const ethicsCourse = computed(() => ck.value === 'ethics');
const mentorBase = () => ({ child_id: props.childId, course: ck.value, node: props.node.id, scene: scenario.value?.scene ?? '', task: scenario.value?.task ?? '' });
let rollTimer = 0;

/** 抽卡动画：高亮在卡之间跳，越跳越慢，停在抽中的那张 */
const roll = () => {
    const pool = deck.value.filter((c) => c.key !== picked.value);
    if (!pool.length || rolling.value) return;
    if (picked.value) rerolls.value--;
    const target = pool[Math.floor(Math.random() * pool.length)].key;
    if (reduced) return choose(target, '抽到了');
    rolling.value = true;
    picked.value = null;
    let delay = 60;
    let i = 0;
    const tick = () => {
        rollingKey.value = deck.value[i++ % deck.value.length].key;
        delay *= 1.17;
        if (delay < 380) rollTimer = window.setTimeout(tick, delay);
        else {
            rollingKey.value = null;
            rolling.value = false;
            choose(target, '抽到了');
        }
    };
    tick();
};
const choose = (key: string, how = '选了') => {
    picked.value = key;
    sync(`${how}「${titleOf(fullDeck.value.find((c) => c.key === key)!)}」`);
};
const start = async () => {
    if (!card.value) return;
    activeKey.value = card.value.key;
    sync(`开始挑战「${titleOf(card.value)}」`);
    await prepare();
};
/** 进入一张卡：AI 卡要先生成情境（组队时由开始的人生成，同步给全队） */
const prepare = async () => {
    const c = active.value;
    if (!c) return;
    if (c.ch.type === 'lab') {
        labShow.value = true;
        return;
    }
    if (c.ch.type !== 'ai' && c.ch.type !== 'ai-team') return;
    if (scenario.value) return;
    const key = c.key;
    try {
        const r = await aiScenario({ child_id: props.childId, course: ck.value, node: props.node.id, title: c.ch.title, team: c.ch.type === 'ai-team' });
        if (activeKey.value !== key) return;
        scenario.value = r;
        sync('生成了情境');
    } catch {
        activeKey.value = null;
    }
};
const quit = () => {
    activeKey.value = null;
    scenario.value = null;
    picked.value = null;
    sync('换了一张卡');
};
const resetPlay = () => {
    window.clearTimeout(rollTimer);
    rolling.value = false;
    rollingKey.value = null;
    picked.value = null;
    activeKey.value = null;
    scenario.value = null;
    rerolls.value = 1;
    myPlan.role = '';
    myPlan.text = '';
    plans.value = {};
};

// ---------------------------------------------------------------- 完成 → 点亮
const clearedName = computed(() => props.games?.cleared?.[`${ck.value}:${props.node.id}`] ?? '');
const thoughtSaved = computed(() => props.games?.thoughts?.[`${ck.value}:${props.node.id}`] ?? '');
const complete = async (text?: string) => {
    const c = active.value;
    if (!c || busy.value) return;
    busy.value = true;
    try {
        const g = await lightStar({ child_id: props.childId, course: ck.value, node: props.node.id, challenge: titleOf(c), thought: text?.trim() ? `【${titleOf(c)}】${text.trim()}` : undefined, team: room.value ? peers.value.map((p) => `${p.avatar} ${p.name}`) : undefined, room: room.value?.code });
        const was = lit.value;
        emit('changed', g);
        if (!was) emit('lit', props.node);
        celebrate();
        step.value = 'done';
        activeKey.value = null;
    } finally {
        busy.value = false;
    }
};
const onGameDone = async () => {
    const c = active.value;
    if (!c || c.ch.type !== 'game') return;
    const g = await labGameProgress(props.childId);
    emit('changed', g);
    const ch = c.ch;
    const passed = ch.game === 'trainbot' ? g.trainbot.best >= TRAIN_PASS : ch.game === 'rover-levels' ? g.rover.levels.includes(ch.level!) : g.rover.designs.some((d) => d.passed);
    if (passed) await complete();
};
const labShow = ref(false);
const labCur = computed(() => (active.value ? (labOf(active.value) ?? null) : null));
// 到了挑战那一步就先取这一张卡要用的那一块（实验 / 哪个游戏），孩子点进去时不再等一次往返（架构师 ARCH 10.5）；白板课不预取
watch(
    active,
    (c) => {
        if (!c) return;
        if (labOf(c)) void import('./LabPlayer.vue');
        else if (c.ch.type === 'game' && c.ch.game === 'trainbot') void import('./TrainBot.vue');
        else if (c.ch.type === 'game') void import('./RoverGame.vue');
    },
    { immediate: true },
);
const onLabChange = async () => {
    const r = await labHall(props.childId);
    if (r.list.find((x) => x.id === labCur.value?.id)?.completed) {
        labShow.value = false;
        await complete();
    }
};

// ---------------------------------------------------------------- 组队：队伍房间（演示 BroadcastChannel，接后端换 WebSocket）
interface Plan {
    name: string;
    avatar: string;
    role: string;
    text: string;
}
interface TeamState {
    course: string;
    node: string;
    picked: string | null;
    active: string | null;
    scenario: AiScenario | null;
    plans: Record<string, Plan>;
    done: boolean;
}
const room = ref<Room<TeamState> | null>(null);
const peers = ref<Peer[]>([]);
const joinCode = ref('');
const myPlan = reactive({ role: '', text: '' });
const plans = ref<Record<string, Plan>>({});
const others = computed(() => Object.fromEntries(Object.entries(plans.value).filter(([id]) => id !== room.value?.me.id && peers.value.some((p) => p.id === id))));
const takenBy = (role: string) => Object.values(others.value).find((p) => p.role === role);
const roleName = (key: string) => scenario.value?.roles?.find((r) => r.key === key)?.name ?? '';
let applying = false;
let pending: TeamState | null = null;

const snapshot = (): TeamState => ({
    course: ck.value,
    node: props.node.id,
    picked: picked.value,
    active: activeKey.value,
    scenario: scenario.value,
    plans: room.value ? { ...plans.value, [room.value.me.id]: { name: props.me.name, avatar: props.me.avatar, role: myPlan.role, text: myPlan.text } } : {},
    done: false,
});
function sync(what: string, done = false) {
    if (applying || !room.value) return;
    room.value.send({ ...snapshot(), done }, what);
}
const apply = async (s: TeamState, from: Peer, what: string) => {
    // 伙伴在另一颗星：跟过去
    if (s.course !== ck.value || s.node !== props.node.id) {
        pending = s;
        emit('goto', s.course, s.node);
        return;
    }
    applying = true;
    plans.value = { ...s.plans };
    if (s.scenario && !scenario.value) scenario.value = s.scenario;
    if (s.picked !== picked.value && !rolling.value) picked.value = s.picked;
    if (s.active !== activeKey.value) {
        activeKey.value = s.active;
        if (!s.active) scenario.value = null;
    }
    applying = false;
    if (what && !what.startsWith('写') && !what.startsWith('在')) message.info(`${from.avatar} ${from.name} ${what}`);
    if (s.done && !lit.value && step.value === 'play') {
        // 队友交出了团队方案：一起点亮
        await complete(myPlan.text || `和 ${from.name} 一起完成了团队任务`);
    } else if (s.active && step.value !== 'play' && learned.value) step.value = 'play';
};
/** 和服务器的连接：断了在队伍栏里提示（演示模式没有服务器，一直算连上） */
const online = ref(true);
const connect = (code: string, meta?: RoomMeta) => {
    online.value = import.meta.env.VITE_MOCK === 'true';
    room.value?.leave();
    chats.value = [];
    teamPublic.value = !!meta?.public;
    room.value = joinRoom<TeamState>(
        code,
        props.me,
        {
            peers: (list) => (peers.value = list),
            state: (s, from, what) => void apply(s, from, what),
            chat: (m) => {
                pushChat(m);
                if (dingOn.value) messageDing();
            },
            status: (ok) => (online.value = ok),
        },
        meta,
    );
    sync('进了队伍');
    if (MOCK) void logRoom({ child_id: props.childId, code, kind: 'join' }).catch(() => undefined);
};

// ---------------------------------------------------------------- 队伍聊天
const flagText = (fs: string[]) => fs.map((f) => FLAG_TEXT[f as ChatFlag] ?? f).join('、');
const MOCK = import.meta.env.VITE_MOCK === 'true';
const QUICK = ['我来！', '好主意 👍', '等等我', '这样试试？', '我不太懂', '我们成功啦 🎉'];
const chats = ref<ChatMsg[]>([]);
const draft = ref('');
/** 收到队友消息响一声“叮咚”；开关记在这台设备上 */
const DING_KEY = 'studybridges-chat-ding';
const dingOn = ref(
    (() => {
        try {
            return localStorage.getItem(DING_KEY) !== '0';
        } catch {
            return true;
        }
    })(),
);
const toggleDing = () => {
    dingOn.value = !dingOn.value;
    try {
        localStorage.setItem(DING_KEY, dingOn.value ? '1' : '0');
    } catch {
        /* 存不了就只管这一次 */
    }
    // 打开时试听一下（也顺便让浏览器允许出声）
    if (dingOn.value) messageDing();
};
const chatBox = ref<HTMLElement | null>(null);
const pushChat = (m: ChatMsg) => {
    chats.value = [...chats.value, m].slice(-100);
    nextTick(() => chatBox.value?.scrollTo({ top: chatBox.value.scrollHeight }));
};
const family = useFamilyStore();
/** 孩子端的体验账号（没有家长）：组队只能看不能发言，也不能开公开队伍（服务端同样拦着） */
const watchOnly = computed(() => !!family.current?.guest);
const say = (text: string) => {
    if (!room.value || !text.trim() || watchOnly.value) return;
    const m = room.value.chat(text);
    draft.value = '';
    if (!m) return;
    pushChat(m);
    // 演示模式没有服务端：自己把发出的话记下来，家长端才看得到（接后端后由服务端记录）
    if (MOCK) void logRoom({ child_id: props.childId, code: room.value.code, kind: 'chat', text: m.text, flags: m.flags }).catch(() => undefined);
};
/** 开队时公开到组队广场（默认公开，方便别的小伙伴找到） */
const publicTeam = ref(true);
const teamPublic = ref(false);
const openTeam = () => connect(newRoomCode(), { course: ck.value, node: props.node.id, public: publicTeam.value && !watchOnly.value });
const joinTeam = () => {
    const c = joinCode.value.trim().toUpperCase();
    if (c.length === 4) connect(c);
};
const setTeam = (on: boolean) => {
    teamMode.value = on;
    picked.value = null;
    if (!on && room.value) {
        room.value.leave();
        room.value = null;
        peers.value = [];
    }
};
const claim = (role: string) => {
    myPlan.role = myPlan.role === role ? '' : role;
    sync(myPlan.role ? `认领了「${roleName(role)}」` : '放下了角色');
};
let typeTimer = 0;
const typed = () => {
    window.clearTimeout(typeTimer);
    typeTimer = window.setTimeout(() => sync('写了方案'), 400);
};
const submitTeam = async () => {
    sync('交出了团队方案', true);
    await complete(myPlan.text);
};

// ---------------------------------------------------------------- 打开 / 换星
const open = async () => {
    lesson.value = null;
    resetLearn();
    thought.value = '';
    resetPlay();
    step.value = lit.value ? 'done' : learned.value ? 'play' : 'learn';
    const node = props.node.id;
    popFailed.value = false;
    starLesson({ child_id: props.childId, course: ck.value, node })
        .then((l) => {
            if (props.node.id === node) lesson.value = l;
        })
        // 取不到（断网等）用内置的课，立体书课照样能讲
        .catch(() => {
            if (props.node.id !== node || lesson.value) return;
            lesson.value = lessonOf(ck.value, node) ?? null;
            popFailed.value = !lesson.value;
        });
    // 讲稿：备好了就拿到小检查题库；没配大模型、也没有备好的讲稿，直接看图文版
    starTalk({ child_id: props.childId, course: ck.value, node })
        .then((st) => {
            if (props.node.id !== node || !st) return;
            if (st.talk) talk.value = st.talk;
            // 孩子端用立体书课讲（不靠大模型），不用退到图文版
            else if (!st.model_ready && !popLesson) classic.value = true;
        })
        .catch(() => undefined);
    if (pending && pending.node === node) {
        const s = pending;
        pending = null;
        if (s.active || s.picked) step.value = 'play';
        await apply(s, { id: '', name: '队友', avatar: '👥', seen: 0, doing: '' }, '');
    }
};
watch(() => `${props.course.key}:${props.node.id}`, open, { immediate: true });
// 从组队广场 / 提醒点进来：直接进“闯一闯”并加入那支队伍
watch(
    () => props.join,
    (code) => {
        if (!code || room.value?.code === code) return;
        teamMode.value = true;
        picked.value = null;
        step.value = 'play';
        connect(code);
    },
    { immediate: true },
);
watch(
    () => [props.team, learned.value] as const,
    ([t, l]) => {
        if (!t || !l || teamMode.value) return;
        teamMode.value = true;
        step.value = 'play';
    },
    { immediate: true },
);
onBeforeUnmount(() => {
    window.clearTimeout(rollTimer);
    window.clearTimeout(typeTimer);
    room.value?.leave();
});
</script>

<style scoped>
.layer {
    position: fixed;
    inset: 0;
    z-index: 1500;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(3, 6, 20, 0.8);
    backdrop-filter: blur(6px);
}
.cabin {
    position: relative;
    width: min(1080px, 100%);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    padding: 18px 24px 26px;
    border-radius: 22px;
    background: radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--c) 16%, transparent), transparent 60%), linear-gradient(160deg, #0b1036, #070b24);
    border: 1px solid color-mix(in srgb, var(--c) 35%, rgba(248, 250, 252, 0.08));
    box-shadow: 0 0 80px color-mix(in srgb, var(--c) 18%, transparent);
    color: #f8fafc;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
}
.muted {
    color: #94a3b8;
    font-size: 12px;
}
.x {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 8px;
    background: rgba(248, 250, 252, 0.1);
    color: #e2e8f0;
    cursor: pointer;
}
.ghost {
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: transparent;
    color: #e2e8f0;
    border-radius: 8px;
    padding: 3px 10px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
}

/* 头部 */
.cabin-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px 24px;
    margin: 0 40px 18px 0;
}
.who {
    display: grid;
}
.who small {
    font: 600 10px ui-monospace, Consolas, monospace;
    letter-spacing: 0.18em;
    color: var(--c);
}
.who b {
    font-size: 22px;
}
.steps {
    display: flex;
    gap: 6px;
    list-style: none;
    margin: 0;
    padding: 0;
}
.steps button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px 6px 6px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.14);
    background: rgba(248, 250, 252, 0.04);
    color: #cbd5e1;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.steps button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
.steps .n {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgba(248, 250, 252, 0.12);
    font-size: 11px;
}
.steps li.ok .n {
    background: var(--c);
    color: #0b1036;
}
.steps li.on button {
    border-color: var(--c);
    color: #fff;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 22%, transparent);
}

.wait {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 40px 0;
    color: #c4b5fd;
}
.spinner {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid rgba(196, 181, 253, 0.3);
    border-top-color: #c4b5fd;
    animation: spin 0.9s linear infinite;
}

/* ① 学一学 */
/* 学一学的三步：听老师讲 / 小检查 / 想一想 */
.ltabs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 14px;
}
.ltabs button {
    padding: 7px 16px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.14);
    background: transparent;
    color: #94a3b8;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
}
.ltabs button.ok {
    color: #e2e8f0;
}
.ltabs button.on {
    background: color-mix(in srgb, var(--c) 24%, transparent);
    border-color: var(--c);
    color: #fff;
}
.ltabs button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}
.ltabs .alt {
    margin-left: auto;
    font-size: 13px;
    border-style: dashed;
}
/* 白板在深色的探索舱里：高度按窗口算，底部的播放按钮在一屏里 */
.pop-card {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 22px 24px;
    border-radius: 16px;
    background: linear-gradient(135deg, rgba(56, 189, 248, 0.16), rgba(167, 139, 250, 0.16));
    box-shadow: inset 0 0 0 1px rgba(248, 250, 252, 0.18);
}
.pop-book {
    font-size: 54px;
}
.pop-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.pop-text b {
    font-size: 19px;
}
.pop-text span {
    font-size: 14px;
    opacity: 0.8;
    line-height: 1.6;
}
.talk-wrap > :deep(.talk) {
    height: min(calc(100vh - 200px), 680px);
    min-height: 420px;
}
.tryit {
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
    display: grid;
    gap: 6px;
}
.tryit p {
    margin: 0;
    line-height: 1.7;
    color: #e2e8f0;
}
.done-tryit {
    width: min(560px, 100%);
    text-align: left;
}
.pager {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 14px;
}
.pager button {
    padding: 5px 12px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.12);
    background: transparent;
    color: #94a3b8;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.pager button.ok {
    color: #e2e8f0;
}
.pager button.on {
    background: color-mix(in srgb, var(--c) 22%, transparent);
    border-color: var(--c);
    color: #fff;
}
.pager button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}
.lcard {
    min-height: 240px;
    padding: 24px 26px;
    border-radius: 18px;
    background: rgba(248, 250, 252, 0.05);
    border: 1px solid rgba(248, 250, 252, 0.08);
    display: grid;
    align-content: start;
    gap: 14px;
    /* 换页时（key 变了）重新挂载，播一次滑入；不用 out-in 过渡，快速连点也不会卡住 */
    animation: cardIn 0.25s ease-out;
}
.lk {
    justify-self: start;
    font: 600 11px ui-monospace, Consolas, monospace;
    letter-spacing: 0.2em;
    color: var(--c);
}
.hook {
    margin: 0;
    font-size: 21px;
    line-height: 1.8;
    font-weight: 500;
}
.points {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 12px;
}
.points li {
    display: flex;
    gap: 12px;
    font-size: 16px;
    line-height: 1.8;
    color: #e2e8f0;
}
.points i {
    flex: none;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    margin-top: 2px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--c) 25%, transparent);
    color: #fff;
    font-style: normal;
    font-size: 13px;
}
.try {
    margin: 0;
    font-size: 17px;
    line-height: 1.85;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
}
.tried {
    font-size: 13px;
    color: #cbd5e1;
    display: flex;
    align-items: center;
    gap: 6px;
}
.qq {
    margin: 0;
    font-size: 19px;
    line-height: 1.7;
    font-weight: 600;
}
.opts {
    display: grid;
    gap: 8px;
}
.opt {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(248, 250, 252, 0.14);
    background: rgba(248, 250, 252, 0.03);
    color: #f8fafc;
    font: inherit;
    font-size: 15px;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.2s;
}
.opt:hover:not(:disabled) {
    border-color: var(--c);
}
.opt i {
    font-style: normal;
    font: 600 12px ui-monospace, Consolas, monospace;
    color: #94a3b8;
}
.opt.right {
    border-color: #34d399;
    background: rgba(52, 211, 153, 0.14);
}
.opt.wrong {
    border-color: rgba(248, 113, 113, 0.6);
    opacity: 0.6;
    animation: shake 0.35s;
}
.why {
    margin: 0;
    font-size: 14px;
    color: #fcd34d;
}
.why.ok {
    color: #6ee7b7;
}
.nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 14px;
}
.m-title {
    margin: 0;
    font-size: 20px;
    color: #fff;
}
.m-setup {
    margin: 0;
    font-size: 16px;
    line-height: 1.85;
    color: #cbd5e1;
}
.opt.picked {
    border-color: rgba(252, 211, 77, 0.6);
    background: rgba(252, 211, 77, 0.08);
}
.reveal {
    padding: 14px 16px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--c) 12%, transparent);
    border-left: 3px solid var(--c);
    animation: cardIn 0.3s ease-out;
}
.reveal b {
    color: #fff;
}
.reveal p {
    margin: 6px 0 0;
    font-size: 15px;
    line-height: 1.85;
    color: #e2e8f0;
}
.small {
    font-size: 13px;
}
.words {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 10px;
}
.wcard {
    position: relative;
    min-height: 92px;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    cursor: pointer;
    perspective: 600px;
}
.wcard .front,
.wcard .back {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: center;
    gap: 2px;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--c) 40%, transparent);
    backface-visibility: hidden;
    transition: transform 0.45s;
    text-align: left;
}
.wcard .front {
    background: rgba(248, 250, 252, 0.05);
}
.wcard .front b {
    font-size: 17px;
    color: #fff;
}
.wcard .front small {
    font: 11px ui-monospace, Consolas, monospace;
    letter-spacing: 0.08em;
    color: var(--c);
}
.wcard .front em {
    font-style: normal;
    font-size: 11px;
    color: #64748b;
}
.wcard .back {
    transform: rotateY(180deg);
    background: color-mix(in srgb, var(--c) 16%, #0b1028);
    font-size: 14px;
    line-height: 1.6;
    color: #e2e8f0;
}
.wcard.flip .front {
    transform: rotateY(180deg);
}
.wcard.flip .back {
    transform: rotateY(360deg);
}
.wcard:focus-visible {
    outline: 2px solid var(--c);
    outline-offset: 2px;
    border-radius: 12px;
}
.deeper {
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(248, 250, 252, 0.04);
}
.deeper summary {
    cursor: pointer;
    font-size: 14px;
    color: #cbd5e1;
}
.deeper p {
    margin: 8px 0 2px;
    font-size: 15px;
    line-height: 1.8;
    color: #e2e8f0;
}
.role {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px dashed rgba(248, 250, 252, 0.16);
}
.role span {
    font-size: 22px;
}
.role p {
    margin: 0;
    font-size: 14px;
    line-height: 1.7;
    color: #cbd5e1;
}
.role b {
    display: block;
    color: #fff;
}
.next-q {
    justify-self: start;
}
@media (prefers-reduced-motion: reduce) {
    .wcard .front,
    .wcard .back {
        transition: none;
    }
}

/* ② 闯一闯 */
.mode-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px 16px;
    margin-bottom: 12px;
}
.seg {
    display: inline-flex;
    padding: 3px;
    border-radius: 12px;
    background: rgba(248, 250, 252, 0.07);
}
.seg button {
    padding: 6px 14px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: #cbd5e1;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.seg button.on {
    background: var(--c);
    color: #0b1036;
    font-weight: 600;
}
.team {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}
.team .offline {
    font-size: 12px;
    color: #fcd34d;
}
.team .join {
    width: 90px;
}
.code {
    font-size: 13px;
}
.code b {
    font: 700 16px ui-monospace, Consolas, monospace;
    letter-spacing: 0.15em;
    color: var(--c);
}
.mate {
    position: relative;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(248, 250, 252, 0.1);
    font-size: 12px;
}
.mate.me {
    background: color-mix(in srgb, var(--c) 25%, transparent);
}
.mate i {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 4px);
    transform: translateX(-50%);
    white-space: nowrap;
    font-style: normal;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 8px;
    background: #fbbf24;
    color: #0b1036;
}
.deck-tip {
    margin: 0 0 12px;
    font-size: 13px;
    color: #cbd5e1;
}
.deck {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 12px;
}
.pcard {
    position: relative;
    display: grid;
    align-content: start;
    gap: 6px;
    min-height: 150px;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid rgba(248, 250, 252, 0.12);
    background: linear-gradient(160deg, rgba(248, 250, 252, 0.07), rgba(248, 250, 252, 0.02));
    color: #f8fafc;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
        transform 0.2s,
        border-color 0.2s,
        opacity 0.3s,
        box-shadow 0.2s;
}
.pcard:hover:not(:disabled) {
    transform: translateY(-3px);
    border-color: var(--c);
}
.pcard:disabled {
    cursor: default;
}
.pcard.hot {
    border-color: #fbbf24;
    box-shadow: 0 0 24px rgba(251, 191, 36, 0.45);
    transform: translateY(-4px) scale(1.02);
}
.pcard.picked {
    border-color: var(--c);
    box-shadow: 0 0 0 2px var(--c), 0 0 36px color-mix(in srgb, var(--c) 50%, transparent);
    transform: translateY(-6px) scale(1.04);
    animation: flip 0.5s ease-out;
}
.pcard.dim {
    opacity: 0.4;
}
.pc-icon {
    font-size: 28px;
}
.pc-kind {
    font-size: 11px;
    color: var(--c);
    letter-spacing: 0.04em;
}
.pc-kind b {
    color: #fcd34d;
    font-weight: 500;
}
.pc-title {
    font-size: 15px;
    font-weight: 600;
    line-height: 1.5;
}
.pcard small {
    font-size: 12px;
    color: #94a3b8;
}
.deck-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
    margin-top: 18px;
}
.goal-bar {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 14px;
    padding: 10px 14px;
    margin-bottom: 14px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--c) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--c) 35%, transparent);
}
.goal-bar small {
    color: #cbd5e1;
}
.goal-bar .ghost {
    margin-left: auto;
}
.screen {
    padding: 4px 0;
}
.lab-go {
    display: grid;
    gap: 12px;
    justify-items: start;
    padding: 20px 0;
    color: #cbd5e1;
}
.scenario {
    display: grid;
    gap: 12px;
}

.scene-text {
    margin: 0;
    font-size: 16px;
    line-height: 1.9;
}
.task {
    margin: 0;
    display: grid;
    gap: 2px;
    font-size: 14px;
    line-height: 1.7;
    color: #cbd5e1;
}
.task b {
    font-size: 12px;
    color: #c4b5fd;
}
.roles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 10px;
}
.role {
    position: relative;
    display: grid;
    gap: 2px;
    padding: 12px;
    border-radius: 14px;
    border: 1px solid rgba(248, 250, 252, 0.14);
    background: rgba(248, 250, 252, 0.04);
    color: #f8fafc;
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.role.mine {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 18%, transparent);
}
.role.taken {
    opacity: 0.55;
    cursor: not-allowed;
}
.r-icon {
    font-size: 22px;
}
.role small {
    font-size: 12px;
    color: #94a3b8;
}
.role em {
    position: absolute;
    top: 10px;
    right: 10px;
    font-style: normal;
    font-size: 11px;
    padding: 1px 8px;
    border-radius: 999px;
    background: rgba(248, 250, 252, 0.15);
}
.board {
    display: grid;
    gap: 10px;
}
.entry {
    padding: 10px 12px;
    border-radius: 12px;
    background: rgba(248, 250, 252, 0.05);
    display: grid;
    gap: 6px;
}
.entry .who {
    font-size: 12px;
    color: #94a3b8;
}
.entry p {
    margin: 0;
    font-size: 14px;
    line-height: 1.7;
}
.entry.mine {
    border: 1px solid color-mix(in srgb, var(--c) 30%, transparent);
}

/* 组队：左边挑战，右边聊天 */
.play-grid.with-chat {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 16px;
    align-items: start;
}
.chat {
    position: sticky;
    top: 0;
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 16px;
    background: rgba(248, 250, 252, 0.05);
    border: 1px solid rgba(248, 250, 252, 0.1);
}
.chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 13px;
}
.ding {
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.15);
    background: transparent;
    color: #cbd5e1;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
}
.ding:hover {
    border-color: var(--c);
}
.ding[aria-pressed='false'] {
    color: #64748b;
}
.chat-list {
    height: 260px;
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 8px;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
}
.msg {
    display: grid;
    gap: 2px;
    justify-items: start;
}
.msg.mine {
    justify-items: end;
}
.m-who {
    font-size: 11px;
    color: #94a3b8;
}
.m-text {
    max-width: 92%;
    padding: 6px 10px;
    border-radius: 12px 12px 12px 4px;
    background: rgba(248, 250, 252, 0.1);
    font-size: 13px;
    line-height: 1.5;
    word-break: break-word;
}
.msg.mine .m-text {
    border-radius: 12px 12px 4px 12px;
    background: color-mix(in srgb, var(--c) 35%, transparent);
}
.m-flag {
    font-size: 10px;
    color: #fcd34d;
}
.quick {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}
.quick button {
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.15);
    background: transparent;
    color: #cbd5e1;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
}
.quick button:hover {
    border-color: var(--c);
}
.chat-input {
    display: flex;
    gap: 6px;
}
@media (max-width: 860px) {
    .play-grid.with-chat {
        grid-template-columns: 1fr;
    }
    .chat {
        position: static;
    }
}

/* ③ 点亮 */
.done {
    display: grid;
    justify-items: center;
    gap: 12px;
    padding: 30px 0 10px;
    text-align: center;
}
.burst {
    position: relative;
    width: 120px;
    height: 120px;
    display: grid;
    place-items: center;
}
.burst::before,
.burst::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 2px solid var(--c);
    animation: ring 2s ease-out infinite;
}
.burst::after {
    animation-delay: 1s;
}
.burst span {
    font-size: 64px;
    color: #fff;
    text-shadow: 0 0 30px var(--c), 0 0 60px var(--c);
    animation: pop 0.8s cubic-bezier(0.2, 1.6, 0.4, 1);
}
.done h2 {
    margin: 0;
    font-size: 26px;
}
.saved {
    max-width: 560px;
    margin: 0;
    font-size: 14px;
    color: #a7f3d0;
    line-height: 1.7;
}
.done-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
    margin-top: 8px;
}

.cabin :deep(.n-input) {
    --n-color: rgba(248, 250, 252, 0.06) !important;
    --n-color-focus: rgba(248, 250, 252, 0.1) !important;
    --n-color-disabled: rgba(248, 250, 252, 0.03) !important;
    --n-text-color: #f8fafc !important;
    --n-border: 1px solid rgba(248, 250, 252, 0.15) !important;
    --n-placeholder-color: #64748b !important;
}

@keyframes cardIn {
    from {
        opacity: 0;
        transform: translateX(24px);
    }
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
@keyframes shake {
    25% {
        transform: translateX(-5px);
    }
    75% {
        transform: translateX(5px);
    }
}
@keyframes flip {
    0% {
        transform: rotateY(90deg);
    }
    100% {
        transform: translateY(-6px) scale(1.04);
    }
}
@keyframes ring {
    0% {
        transform: scale(0.5);
        opacity: 1;
    }
    100% {
        transform: scale(1.6);
        opacity: 0;
    }
}
@keyframes pop {
    0% {
        transform: scale(0);
    }
    100% {
        transform: scale(1);
    }
}
@media (prefers-reduced-motion: reduce) {
    .burst::before,
    .burst::after,
    .burst span,
    .pcard.picked,
    .lcard,
    .opt.wrong {
        animation: none;
    }
}
</style>
