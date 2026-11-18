/**
 * 组队聊天的安全过滤（自由聊天，但保护孩子）：
 *   打码手机号 / 长串数字、微信 / QQ 号、住址，脏话换成 **；不拦截消息，只打码并标记，家长在学习足迹里能看到被标记的消息
 * 后端（backend/internal/service/room）用同样的规则再过滤一遍，以后端为准
 */
export type ChatFlag = 'contact' | 'address' | 'rude';
export const FLAG_TEXT: Record<ChatFlag, string> = { contact: '联系方式', address: '住址', rude: '不文明用语' };

const RUDE = ['傻逼', '傻b', 'sb', '笨蛋去死', '去死', '滚蛋', '他妈', '妈的', '贱人', '白痴', '废物', '脑残'];
const rudeRe = new RegExp(RUDE.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');

export function safeChat(input: string): { text: string; flags: ChatFlag[] } {
  const flags = new Set<ChatFlag>();
  let text = input.replace(/\s+/g, ' ').trim().slice(0, 200);
  // 微信 / QQ 号
  text = text.replace(/(微信|威信|vx|v信|wx|qq|扣扣)(\s*[号:：]?\s*)([A-Za-z0-9_-]{5,})/gi, (_m, k: string, sep: string) => {
    flags.add('contact');
    return `${k}${sep}***`;
  });
  // 手机号、7 位以上的数字串
  text = text.replace(/\d[\d\s-]{6,}\d/g, () => {
    flags.add('contact');
    return '***';
  });
  // 住址：住在 / 家在 / 地址 后面的内容
  text = text.replace(/(我住在|住在|我家在|家在|地址是?|家庭住址)([^，。！？,.!?\s]{2,})/g, (_m, k: string) => {
    flags.add('address');
    return `${k}***`;
  });
  text = text.replace(rudeRe, (m) => {
    flags.add('rude');
    return '*'.repeat(Math.min(4, m.length));
  });
  return { text, flags: [...flags] };
}
