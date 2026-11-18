/**
 * 实时协同房间：几个孩子同时做同一个挑战 / 改同一张地图，能看到谁在房间里、谁刚做了什么，还能自由聊天
 *   演示模式（VITE_MOCK=true）：BroadcastChannel，同一台电脑上的几个标签页之间同步（开两个标签页就能试）
 *   接后端：WebSocket `/admin/lab/room/ws?code=&token=`（backend/internal/controller/lab.go），消息格式完全一样，服务端只转发给同房间的其他人，
 *          聊天由服务端再过滤一遍并存下来（家长在学习足迹里看）
 * 进房间的门槛是房间号（队伍号）：知道号码的孩子才能进来；开队时选了“公开到广场”，别的孩子能在组队广场看到并加入
 */
import { getToken } from './token';
import { safeChat, type ChatFlag } from './chatSafe';

export interface Peer {
  id: string;
  name: string;
  avatar: string;
  /** 最近一次心跳 */
  seen: number;
  /** 刚做了什么（显示成小气泡） */
  doing: string;
}
export interface ChatMsg {
  from: Peer;
  text: string;
  flags: ChatFlag[];
  at: number;
  mine?: boolean;
}
type Msg<S> =
  | { type: 'hello' | 'presence' | 'bye'; from: Peer }
  | { type: 'state'; from: Peer; state: S; what: string }
  | { type: 'chat'; from: Peer; text: string; flags: ChatFlag[]; at: number };

/** 开队时带上的信息：在哪颗星、要不要公开到组队广场（只有第一个进房间的人说了算） */
export interface RoomMeta {
  course: string;
  node: string;
  public: boolean;
}

// ---------------------------------------------------------------- 演示模式的组队广场：几个标签页共用 localStorage
const PLAZA_KEY = 'studybridges-plaza';
type MockPlaza = Record<string, { course: string; node: string; host: { name: string; avatar: string }; since: number; members: Record<string, { name: string; avatar: string; seen: number }> }>;
export const readMockPlaza = (): MockPlaza => {
  try {
    return JSON.parse(localStorage.getItem(PLAZA_KEY) || '{}') as MockPlaza;
  } catch {
    return {};
  }
};
const writeMockPlaza = (fn: (p: MockPlaza) => void) => {
  try {
    const p = readMockPlaza();
    fn(p);
    // 没人了的队伍去掉
    const now = Date.now();
    for (const [code, r] of Object.entries(p)) if (!Object.values(r.members).some((m) => now - m.seen < 10000)) delete p[code];
    localStorage.setItem(PLAZA_KEY, JSON.stringify(p));
  } catch {
    /* 存不了就算了 */
  }
};

export interface Room<S> {
  code: string;
  me: Peer;
  /** 广播自己改动后的整份状态（后到的覆盖先到的） */
  send: (state: S, what: string) => void;
  /** 发一条聊天（先在本地过滤打码），返回发出去的那条 */
  chat: (text: string) => ChatMsg | null;
  leave: () => void;
}

/** 4 位房间号（去掉容易看错的 0/O、1/I） */
export const newRoomCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

/** 消息通道：演示用 BroadcastChannel，接后端用 WebSocket（断线自动重连，没连上时先排队） */
interface Transport {
  post: (m: unknown) => void;
  close: () => void;
}
const MOCK = import.meta.env.VITE_MOCK === 'true';
function openTransport(code: string, onMessage: (m: any) => void, meta?: RoomMeta, onStatus?: (online: boolean) => void): Transport {
  if (MOCK) {
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(`studybridges-room-${code}`);
      channel.onmessage = (e) => onMessage(e.data);
    } catch {
      channel = null;
    }
    return { post: (m) => channel?.postMessage(m), close: () => channel?.close() };
  }
  const base = String(import.meta.env.VITE_API_BASE || location.origin)
    .replace(/\/$/, '')
    .replace(/^http/, 'ws');
  const q = new URLSearchParams({ code, token: getToken() || '' });
  if (meta) {
    q.set('course', meta.course);
    q.set('node', meta.node);
    if (meta.public) q.set('public', '1');
  }
  const url = `${base}/admin/lab/room/ws?${q}`;
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  const queue: string[] = [];
  const connect = () => {
    ws = new WebSocket(url);
    ws.onopen = () => {
      retry = 0;
      onStatus?.(true);
      while (queue.length) ws!.send(queue.shift()!);
    };
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(String(e.data)));
      } catch {
        /* 忽略坏消息 */
      }
    };
    ws.onclose = () => {
      if (closed) return;
      onStatus?.(false);
      // 断线：1s、2s、4s… 最多 15s 重连一次
      window.setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++));
    };
  };
  connect();
  return {
    post: (m) => {
      const s = JSON.stringify(m);
      if (ws?.readyState === WebSocket.OPEN) ws.send(s);
      else if (queue.length < 50) queue.push(s);
    },
    close: () => {
      closed = true;
      ws?.close();
    },
  };
}

export function joinRoom<S>(
  code: string,
  me: Omit<Peer, 'seen' | 'doing' | 'id'>,
  handlers: { peers: (list: Peer[]) => void; state: (state: S, from: Peer, what: string) => void; chat?: (m: ChatMsg) => void; status?: (online: boolean) => void },
  meta?: RoomMeta,
): Room<S> {
  const self: Peer = { ...me, id: Math.random().toString(36).slice(2, 10), seen: Date.now(), doing: '' };
  const peers = new Map<string, Peer>();
  const emit = () => handlers.peers([...peers.values()]);
  const transport = openTransport(code, (m: Msg<S>) => {
    if (!m?.from || m.from.id === self.id) return;
    if (m.type === 'bye') peers.delete(m.from.id);
    else {
      const doing = m.type === 'state' ? m.what : m.type === 'chat' ? '说了话' : (peers.get(m.from.id)?.doing ?? '');
      const p = { ...m.from, seen: Date.now(), doing };
      const isNew = !peers.has(m.from.id);
      peers.set(m.from.id, p);
      // 新来的人：回一声，让他知道我在
      if (m.type === 'hello' && isNew) post({ type: 'presence', from: self });
      if (m.type === 'state') handlers.state(m.state, p, m.what);
      if (m.type === 'chat') {
        // 收到的也再过滤一遍：对方的客户端可能是旧版或被改过
        const safe = safeChat(String(m.text ?? ''));
        if (safe.text) handlers.chat?.({ from: p, text: safe.text, flags: [...new Set([...(m.flags ?? []), ...safe.flags])], at: m.at });
      }
    }
    emit();
  }, meta, handlers.status);
  const post = (m: Msg<S>) => transport.post(m);
  post({ type: 'hello', from: self });
  // 演示模式的组队广场：开队的人公开了，就把自己记进去；每次心跳刷新
  const plazaTouch = (where?: { course?: string; node?: string }) => {
    if (!MOCK) return;
    writeMockPlaza((p) => {
      if (!p[code]) {
        if (!meta?.public) return;
        p[code] = { course: meta.course, node: meta.node, host: { name: me.name, avatar: me.avatar }, since: Math.floor(Date.now() / 1000), members: {} };
      }
      if (where?.course && where.node) Object.assign(p[code], { course: where.course, node: where.node });
      p[code].members[self.id] = { name: me.name, avatar: me.avatar, seen: Date.now() };
    });
  };
  plazaTouch();
  // 心跳：3 秒一次；8 秒没消息就当他走了
  const timer = window.setInterval(() => {
    post({ type: 'presence', from: self });
    plazaTouch();
    const now = Date.now();
    let changed = false;
    for (const [id, p] of peers)
      if (now - p.seen > 8000) {
        peers.delete(id);
        changed = true;
      }
    if (changed) emit();
  }, 3000);
  const leave = () => {
    window.clearInterval(timer);
    post({ type: 'bye', from: self });
    transport.close();
    if (MOCK) writeMockPlaza((p) => void delete p[code]?.members[self.id]);
    window.removeEventListener('beforeunload', leave);
  };
  window.addEventListener('beforeunload', leave);
  return {
    code,
    me: self,
    // 页面里的状态是响应式代理，不能直接放进消息：先转成普通数据
    send: (state, what) => {
      post({ type: 'state', from: self, state: JSON.parse(JSON.stringify(state)) as S, what });
      plazaTouch(state as { course?: string; node?: string });
    },
    chat: (raw) => {
      const { text, flags } = safeChat(raw);
      if (!text) return null;
      const at = Math.floor(Date.now() / 1000);
      post({ type: 'chat', from: self, text, flags, at });
      return { from: self, text, flags, at, mine: true };
    },
    leave,
  };
}
