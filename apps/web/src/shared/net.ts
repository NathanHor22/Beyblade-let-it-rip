import { SEATS, parsePad, type HostMsg, type PadMsg, type RoomMsg } from "@ripcore/game";

/** The room server. Local play uses the one started by `pnpm dev`. */
const ROOM_URL: string = import.meta.env.VITE_ROOM_URL ?? (import.meta.env.PROD ? "https://ripcore-room.nathanhor22.workers.dev" : `http://${location.hostname}:8787`);
const ICE = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] };

type Signal = { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit | null };

/** A socket that keeps coming back until told to stop. */
class Line {
  ws: WebSocket | null = null;
  private tries = 0;
  private timer = 0;
  private closed = false;

  constructor(private url: string, private onText: (s: string) => void, private onOpen: () => void, private onDrop: () => void) {
    this.connect();
    document.addEventListener("visibilitychange", this.wake);
    addEventListener("online", this.wake);
  }

  /** Phones cut sockets while asleep, so try again the moment the page is back. */
  private wake = () => {
    if (document.visibilityState === "visible" && !this.closed && this.ws?.readyState !== WebSocket.OPEN && this.ws?.readyState !== WebSocket.CONNECTING) {
      clearTimeout(this.timer);
      this.tries = 0;
      this.connect();
    }
  };

  private connect() {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.onOpen();
    };
    ws.onmessage = (e) => typeof e.data === "string" && this.onText(e.data);
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.onDrop();
      this.timer = window.setTimeout(() => this.connect(), Math.min(4000, 250 * 2 ** this.tries++));
    };
  }

  send(text: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(text);
  }

  stop() {
    this.closed = true;
    clearTimeout(this.timer);
    document.removeEventListener("visibilitychange", this.wake);
    removeEventListener("online", this.wake);
    this.ws?.close();
  }
}

export interface RoomKey {
  code: string;
  key: string;
}

/** Opens a room, or returns the one this tab already had before a refresh. */
export async function openRoom(): Promise<RoomKey> {
  const saved = sessionStorage.getItem("room");
  if (saved) return JSON.parse(saved);
  const res = await fetch(`${ROOM_URL}/rooms`, { method: "POST" });
  if (!res.ok) throw new Error(res.status === 429 ? "Too many rooms opened from here. Wait a minute." : "The room server did not answer.");
  const room = (await res.json()) as RoomKey;
  sessionStorage.setItem("room", JSON.stringify(room));
  return room;
}

export const forgetRoom = () => sessionStorage.removeItem("room");

const socketUrl = (code: string, id: string) => `${ROOM_URL.replace(/^http/, "ws")}/rooms/${code}?id=${encodeURIComponent(id)}`;

/** The big screen's end. */
export class HostLink {
  onPad: (seat: number, m: PadMsg) => void = () => {};
  onSeat: (seat: number, on: boolean) => void = () => {};
  onLine: (state: "open" | "lost" | "noroom") => void = () => {};
  /** Which seats are talking to us directly. */
  direct = new Set<number>();
  private line: Line;
  private peers = new Map<number, RTCPeerConnection>();

  constructor(room: RoomKey) {
    this.line = new Line(socketUrl(room.code, room.key), (t) => this.read(t), () => this.onLine("open"), () => this.onLine("lost"));
  }

  private read(text: string) {
    const seat = text.charCodeAt(0) - 48;
    if (seat >= 0 && seat < SEATS) {
      const m = parsePad(text.slice(1));
      if (m?.t === "sig") void this.signal(seat, m.d as Signal);
      else if (m) this.onPad(seat, m);
      return;
    }
    const m = JSON.parse(text) as RoomMsg;
    if (m.t === "pad") {
      if (!m.on) this.hangUp(m.seat);
      this.onSeat(m.seat, m.on);
    } else if (m.t === "noroom") {
      this.line.stop();
      this.onLine("noroom");
    }
  }

  send(to: number | "*", m: HostMsg) {
    this.line.send(to + JSON.stringify(m));
  }

  private async signal(seat: number, d: Signal) {
    try {
      if (d?.sdp?.type === "offer") {
        this.hangUp(seat);
        const pc = new RTCPeerConnection(ICE);
        this.peers.set(seat, pc);
        pc.onicecandidate = (e) => this.send(seat, { t: "sig", d: { ice: e.candidate?.toJSON() ?? null } });
        pc.ondatachannel = ({ channel }) => {
          channel.onopen = () => this.direct.add(seat);
          channel.onclose = () => this.direct.delete(seat);
          channel.onmessage = (e) => {
            const m = typeof e.data === "string" ? parsePad(e.data) : null;
            if (m && m.t !== "sig" && this.peers.get(seat) === pc) this.onPad(seat, m);
          };
        };
        await pc.setRemoteDescription(d.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        this.send(seat, { t: "sig", d: { sdp: pc.localDescription!.toJSON() } });
      } else if (d?.ice) await this.peers.get(seat)?.addIceCandidate(d.ice);
    } catch {
      // The relay still carries everything, so a failed direct link costs only a little delay.
      this.hangUp(seat);
    }
  }

  private hangUp(seat: number) {
    this.peers.get(seat)?.close();
    this.peers.delete(seat);
    this.direct.delete(seat);
  }

  stop() {
    this.line.stop();
    for (const s of [...this.peers.keys()]) this.hangUp(s);
  }
}

export type PadState = "connecting" | "open" | "lost" | "full" | "noroom";

/** A stable id per phone, so a refresh or a dropped signal gets the same seat back. */
function phoneId() {
  let id = localStorage.getItem("phone");
  if (!id) {
    // randomUUID needs a secure page, which a plain local address is not.
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("phone", id);
  }
  // Extra tabs count as extra phones while testing.
  return id + (new URLSearchParams(location.search).get("as") ?? "");
}

/** The phone's end. */
export class PadLink {
  onState: (s: PadState) => void = () => {};
  onSeat: (seat: number) => void = () => {};
  onHost: (on: boolean) => void = () => {};
  onMsg: (m: HostMsg) => void = () => {};
  private line: Line;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;

  constructor(code: string) {
    this.line = new Line(socketUrl(code, phoneId()), (t) => this.read(t), () => {}, () => this.onState("lost"));
  }

  get isDirect() {
    return this.dc?.readyState === "open";
  }

  private read(text: string) {
    const m = JSON.parse(text) as RoomMsg | HostMsg;
    if (m.t === "joined") {
      this.onSeat(m.seat);
      this.onState("open");
    } else if (m.t === "full" || m.t === "noroom") {
      this.line.stop();
      this.onState(m.t);
    } else if (m.t === "host") {
      this.onHost(m.on);
      if (m.on) void this.dial();
      else this.hangUp();
    } else if (m.t === "sig") void this.signal(m.d as Signal);
    else if (m.t !== "pad") this.onMsg(m);
  }

  send(m: PadMsg) {
    this.line.send(JSON.stringify(m));
  }

  /** Steering goes the quick way when there is one. Losing a packet is fine: another follows at once. */
  steer(m: PadMsg) {
    if (this.isDirect) this.dc!.send(JSON.stringify(m));
    else this.send(m);
  }

  private async dial() {
    this.hangUp();
    if (typeof RTCPeerConnection === "undefined") return;
    try {
      const pc = new RTCPeerConnection(ICE);
      this.pc = pc;
      this.dc = pc.createDataChannel("steer", { ordered: false, maxRetransmits: 0 });
      pc.onicecandidate = (e) => this.send({ t: "sig", d: { ice: e.candidate?.toJSON() ?? null } });
      pc.onconnectionstatechange = () => pc.connectionState === "failed" && this.hangUp();
      await pc.setLocalDescription(await pc.createOffer());
      this.send({ t: "sig", d: { sdp: pc.localDescription!.toJSON() } });
    } catch {
      this.hangUp();
    }
  }

  private async signal(d: Signal) {
    try {
      if (d?.sdp?.type === "answer") await this.pc?.setRemoteDescription(d.sdp);
      else if (d?.ice) await this.pc?.addIceCandidate(d.ice);
    } catch {
      this.hangUp();
    }
  }

  private hangUp() {
    this.pc?.close();
    this.pc = this.dc = null;
  }

  stop() {
    this.hangUp();
    this.line.stop();
  }
}
