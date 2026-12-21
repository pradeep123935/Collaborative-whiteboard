// One request in flight per tab. Notifications only invalidate a revision.
export function liveTransport(room: string, wake: () => void, signal: AbortSignal) {
  let socket: WebSocket | undefined;
  let retryAt = 0;
  let pending: ((res: Response) => void) | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  function open() {
    if (socket || Date.now() < retryAt || signal.aborted) return;
    const url = new URL("/live/" + room, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = socket = new WebSocket(url);
    ws.onopen = wake;
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.changed) return wake();
      clearTimeout(timeout);
      const resolve = pending;
      pending = undefined;
      resolve?.(Response.json(msg.body, {status:msg.status}));
    };
    ws.onclose = event => {
      clearTimeout(timeout);
      socket = undefined;
      retryAt = Date.now() + 2500;
      const resolve = pending;
      pending = undefined;
      resolve?.(Response.json({message:"Offline · retrying"}, {status:event.code===4401 ? 401 : 503}));
      wake();
    };
    timeout = setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) ws.close();
    },5000);
  }
  signal.addEventListener("abort", () => { clearTimeout(timeout); socket?.close(); }, {once:true});
  function ready() { return socket?.readyState === WebSocket.OPEN; }
  async function send(body:string):Promise<Response> {
    if (!ready() || !socket || new Blob([body]).size > 12_000_000) {
      return fetch("/api/rooms/"+room,{method:"POST",headers:{"Content-Type":"application/json"},body,signal});
    }
    const ws = socket;
    clearTimeout(timeout);
    return new Promise(resolve => {
      pending = resolve;
      timeout = setTimeout(() => ws.close(),10000);
      ws.send(body);
    });
  }
  return { open, ready, send };
}
