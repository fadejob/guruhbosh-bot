/** Smallest possible Supabase Realtime listener: one channel, broadcasts only, reconnects by itself. */
import type { LiveConfig } from "@/modules/arcade/live";

export type { LiveConfig };

export function listen<T>(cfg: LiveConfig, channel: string, onView: (v: T) => void, onState: (live: boolean) => void): () => void {
  return connect(cfg, channel, (event, payload) => event === "view" && onView(payload as T), onState).close;
}

/** Both ways on one channel: what the other phones send arrives in `onEvent`, `send` reaches them (never this phone itself). */
export function connect(cfg: LiveConfig, channel: string, onEvent: (event: string, payload: unknown) => void, onState: (live: boolean) => void): { send: (event: string, payload: object) => void; close: () => void } {
  const topic = `realtime:${channel}`;
  let ws: WebSocket | null = null;
  let beat = 0;
  let retry = 0;
  let fails = 0;
  let ref = 0;
  let closed = false;
  let joined = false;

  const open = () => {
    if (closed) return;
    const s = new WebSocket(`${cfg.url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.key)}&vsn=1.0.0`);
    ws = s;
    let answered = true;
    const send = (t: string, event: string, payload: object) => s.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref), join_ref: "1" }));
    s.onopen = () => {
      send(topic, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [], private: false } });
      beat = window.setInterval(() => {
        if (!answered) return s.close(); // the line is dead although nobody said so
        answered = false;
        send("phoenix", "heartbeat", {});
      }, 20_000);
    };
    s.onmessage = (e) => {
      let m: { topic?: string; event?: string; payload?: { status?: string; event?: string; payload?: unknown } };
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.topic === "phoenix") answered = true;
      if (m.topic !== topic) return;
      if (m.event === "broadcast" && m.payload?.event && m.payload.payload) onEvent(m.payload.event, m.payload.payload);
      else if (m.event === "phx_reply" && m.payload?.status === "ok") {
        fails = 0;
        joined = true;
        onState(true);
      } else if (m.event === "phx_error" || m.event === "phx_close" || m.payload?.status === "error") s.close();
    };
    s.onclose = () => {
      joined = false;
      clearInterval(beat);
      onState(false);
      if (!closed && ws === s) retry = window.setTimeout(open, Math.min(30_000, 1000 * 2 ** fails++));
    };
  };
  open();
  return {
    send(event, payload) {
      if (joined && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic, event: "broadcast", payload: { type: "broadcast", event, payload }, ref: String(++ref), join_ref: "1" }));
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(beat);
      ws?.close();
    },
  };
}
