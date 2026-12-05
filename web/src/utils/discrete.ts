/**
 * 轻提示：替换 frontadmin 里的 Naive UI 提示框（共用代码里调用 message.xxx 时用这个）。
 * 样子是一张从顶上滑下来的小纸条，几秒后自己收起
 */
type Kind = 'success' | 'error' | 'warning' | 'info';

let box: HTMLDivElement | null = null;
function show(kind: Kind, text: string, ms = 2600) {
  if (!text) return;
  if (!box) {
    box = document.createElement('div');
    box.className = 'sb-toasts';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `sb-toast ${kind}`;
  el.textContent = text;
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => {
    el.classList.remove('in');
    setTimeout(() => el.remove(), 400);
  }, ms);
}

export const message = {
  success: (t: string) => show('success', t),
  error: (t: string) => show('error', t, 3600),
  warning: (t: string) => show('warning', t),
  info: (t: string) => show('info', t),
};

// 共用代码里如果用到 dialog / loadingBar，给个不报错的替身
export const dialog = {
  warning: (o: { title?: string; content?: string; onPositiveClick?: () => void }) => {
    if (window.confirm([o.title, o.content].filter(Boolean).join('\n'))) o.onPositiveClick?.();
  },
  info: (o: { title?: string; content?: string }) => window.alert([o.title, o.content].filter(Boolean).join('\n')),
};
export const loadingBar = { start() {}, finish() {}, error() {} };
