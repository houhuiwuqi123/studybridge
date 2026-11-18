/**
 * 成就动效：在页面上方撒下星星 / 彩带，用 Web Animations API 实现，结束后自动移除
 * 系统开启“减少动态效果”时只显示一个居中的图标
 */
const STAR = ['⭐', '🌟', '✨'];
const CONFETTI = ['🎉', '🎊', '⭐', '🏅', '✨', '🌈'];

export function celebrate(type: 'star' | 'confetti' | 'badge' = 'star', icon?: string) {
  if (typeof document === 'undefined') return;
  // 通知学习助手：刚完成了任务 / 拿到奖励，切换到开心
  window.dispatchEvent(new CustomEvent('sb-celebrate', { detail: { type } }));
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3000;overflow:hidden';
  document.body.appendChild(layer);

  const remove = () => layer.remove();

  if (type === 'badge' || reduced) {
    const el = document.createElement('div');
    el.textContent = icon || (type === 'confetti' ? '🎉' : '⭐');
    el.style.cssText = 'position:absolute;left:50%;top:40%;font-size:96px;transform:translate(-50%,-50%)';
    layer.appendChild(el);
    el.animate(
      reduced
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
        : [
            { transform: 'translate(-50%,-50%) scale(0.2) rotate(-30deg)', opacity: 0 },
            { transform: 'translate(-50%,-50%) scale(1.25) rotate(8deg)', opacity: 1, offset: 0.35 },
            { transform: 'translate(-50%,-50%) scale(1) rotate(0)', opacity: 1, offset: 0.75 },
            { transform: 'translate(-50%,-80%) scale(0.9)', opacity: 0 },
          ],
      { duration: 1800, easing: 'cubic-bezier(.2,.8,.2,1)' },
    ).onfinish = () => {
      el.remove();
      if (reduced) remove();
    };
    // 减少动态效果时只显示图标；勋章继续撒彩带
    if (reduced) return;
  }

  const pool = type === 'star' ? STAR : CONFETTI;
  // 勋章图标动画比彩带短，由彩带全部落下后统一移除图层
  const count = type === 'star' ? 14 : 36;
  let left = count;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.textContent = pool[i % pool.length];
    const size = 18 + Math.random() * 22;
    const x = Math.random() * 100;
    el.style.cssText = `position:absolute;left:${x}vw;top:-40px;font-size:${size}px`;
    layer.appendChild(el);
    const drift = (Math.random() - 0.5) * 160;
    const anim = el.animate(
      [
        { transform: 'translate(0,0) rotate(0)', opacity: 1 },
        { transform: `translate(${drift}px, ${60 + Math.random() * 45}vh) rotate(${(Math.random() - 0.5) * 720}deg)`, opacity: 1, offset: 0.8 },
        { transform: `translate(${drift * 1.2}px, ${80 + Math.random() * 20}vh) rotate(${(Math.random() - 0.5) * 900}deg)`, opacity: 0 },
      ],
      { duration: 1600 + Math.random() * 1200, delay: Math.random() * 400, easing: 'cubic-bezier(.25,.6,.45,1)' },
    );
    anim.onfinish = () => {
      el.remove();
      if (--left === 0) remove();
    };
  }
}
