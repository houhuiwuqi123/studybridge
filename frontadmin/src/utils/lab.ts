import type { LabKind, MakeResult, SimDef, SimLog } from '@/api/lab';

export const LAB_KINDS: Record<LabKind, { label: string; emoji: string; color: string; bg: string; slogan: string }> = {
  sim: { label: '困境模拟', emoji: '🪐', color: '#7048e8', bg: 'linear-gradient(135deg, #e5dbff, #d0ebff)', slogan: '东西不够分，事情做不完。你来拿主意，看看会发生什么。' },
  make: { label: '造物挑战', emoji: '🛠️', color: '#e8590c', bg: 'linear-gradient(135deg, #ffe8cc, #fff3bf)', slogan: '不教方法，先动手。塌了、漏了、飞不远，都是线索。' },
  ask: { label: '大问题', emoji: '🤔', color: '#0c8599', bg: 'linear-gradient(135deg, #c5f6fa, #d3f9d8)', slogan: '连大人都吵不出结果的问题。我会故意和你唱反调。' },
};
export const LAB_KIND_LIST = Object.keys(LAB_KINDS) as LabKind[];
/** 工坊的三条约定 */
export const LAB_RULES = ['没有标准答案', '不打分', '失败了就再来'];

export const MAKE_RESULTS: Record<MakeResult, { label: string; emoji: string }> = {
  ok: { label: '做成了', emoji: '🎉' },
  half: { label: '成了一半', emoji: '🙂' },
  fail: { label: '没成', emoji: '💥' },
};

// ---------------------------------------------------------------- 困境模拟：规则
export const SIM_MAX = 10;
const clamp = (n: number) => Math.max(0, Math.min(SIM_MAX, n));
export const simStart = (def: SimDef) => Object.fromEntries(def.meters.map((m) => [m.key, m.init]));
/** 把几组影响加到当前数值上，返回新的数值 */
export const simApply = (meters: Record<string, number>, ...effects: (Record<string, number> | undefined)[]) => {
  const next = { ...meters };
  for (const e of effects) for (const [k, v] of Object.entries(e ?? {})) if (k in next) next[k] = clamp(next[k] + v);
  return next;
};
/** 哪一项先到 0（没有返回空） */
export const simBroke = (def: SimDef, meters: Record<string, number>) => def.meters.find((m) => meters[m.key] <= 0)?.key ?? '';
/** “水 +4 · 电 −1” */
export const effectText = (def: SimDef, effects: Record<string, number>) =>
  def.meters
    .filter((m) => effects[m.key])
    .map((m) => `${m.emoji}${m.label} ${effects[m.key] > 0 ? '+' : '−'}${Math.abs(effects[m.key])}`)
    .join(' · ');
/** 一局的一句话总结（作品集、开始前回顾用） */
export const simSummary = (def: SimDef, log: SimLog) => {
  const label = (k: string) => def.meters.find((m) => m.key === k)?.label ?? k;
  if (log.outcome === 'made') return `撑到了最后（${def.rounds.length} 个回合）`;
  if (log.outcome === 'collapsed') return `第 ${log.rounds.length} 回合「${label(log.broke)}」用光了`;
  return `做到第 ${log.rounds.length} 回合`;
};
