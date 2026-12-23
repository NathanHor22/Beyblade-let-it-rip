import { DurableObject } from "cloudflare:workers";
import { CODE_CHARS, CODE_RE, SEATS } from "@ripcore/game";

/**
 * One Durable Object per room. It seats phones, passes messages between them and
 * the big screen, and never runs game logic. See packages/game/src/protocol.ts.
 */

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  CREATE_LIMIT: RateLimit;
  JOIN_LIMIT: RateLimit;
  /** Comma separated site origins. `*` inside one matches a single name part. */
  ORIGINS: string;
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

function allowed(request: Request, env: Env) {
  const origin = request.headers.get("Origin") ?? "";
  const here = new URL(request.url).hostname;
  if (LOCAL.test(origin) && LOCAL.test(`http://${here}`)) return origin;
  return env.ORIGINS.split(",").some((o) => {
    const rule = o.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace("*", "[a-z0-9-]+");
    return new RegExp(`^${rule}$`).test(origin);
  }) ? origin : null;
}

const randomCode = () => {
  const n = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(n, (v) => CODE_CHARS[v % CODE_CHARS.length]).join("");
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = allowed(request, env);
    if (!origin) return new Response("Not allowed from here", { status: 403 });
    const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    const { pathname, searchParams } = new URL(request.url);

    if (request.method === "POST" && pathname === "/rooms") {
      if (!(await env.CREATE_LIMIT.limit({ key: ip })).success) return new Response("Too many rooms, wait a minute", { status: 429, headers: cors });
      const key = crypto.randomUUID();
      for (let i = 0; i < 6; i++) {
        const code = randomCode();
        if (await env.ROOMS.get(env.ROOMS.idFromName(code)).open(key)) return Response.json({ code, key }, { headers: cors });
      }
      return new Response("Could not find a free room", { status: 503, headers: cors });
    }

    const match = pathname.match(/^\/rooms\/([A-Z]{4})$/);
    if (match && CODE_RE.test(match[1]) && request.headers.get("Upgrade") === "websocket") {
      if (!(await env.JOIN_LIMIT.limit({ key: ip })).success) return new Response("Too many tries, wait a minute", { status: 429 });
      const id = searchParams.get("id") ?? "";
      if (!/^[\w-]{8,64}$/.test(id)) return new Response("Bad id", { status: 400 });
      return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
    }
    return new Response("Not found", { status: 404, headers: cors });
  },
} satisfies ExportedHandler<Env>;

interface Tag {
  /** -1 is the big screen. */
  seat: number;
  id: string;
}

interface Chair {
  id: string;
  /** When the phone dropped, or 0 while connected. */
  left: number;
}

const HOLD = 10_000;
const IDLE = 3 * 3600_000;
const MAX_MESSAGE = 16_384;

export class Room extends DurableObject<Env> {
  private chairs: (Chair | null)[] = Array(SEATS).fill(null);
  private key = "";
  private budget = new Map<WebSocket, { tokens: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.key = (await ctx.storage.get<string>("key")) ?? "";
      this.chairs = (await ctx.storage.get<(Chair | null)[]>("chairs")) ?? this.chairs;
    });
  }

  /** Claims this code for a new big screen. False when somebody is already using it. */
  async open(key: string): Promise<boolean> {
    if (this.key) return false;
    this.key = key;
    await this.ctx.storage.put("key", key);
    await this.ctx.storage.setAlarm(Date.now() + IDLE);
    return true;
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + IDLE);
    this.key = "";
    this.chairs = Array(SEATS).fill(null);
    await this.ctx.storage.deleteAll();
  }

  async fetch(request: Request): Promise<Response> {
    const id = new URL(request.url).searchParams.get("id")!;
    const { 0: client, 1: server } = new WebSocketPair();
    const refuse = (t: string) => {
      server.accept();
      server.send(JSON.stringify({ t }));
      server.close(4000, t);
      return new Response(null, { status: 101, webSocket: client });
    };
    if (!this.key) return refuse("noroom");

    if (id === this.key) {
      for (const ws of this.sockets(-1)) ws.close(4001, "replaced");
      this.accept(server, { seat: -1, id });
      this.toPads('{"t":"host","on":true}');
      this.chairs.forEach((c, seat) => c && !c.left && server.send(JSON.stringify({ t: "pad", seat, on: true })));
      return new Response(null, { status: 101, webSocket: client });
    }

    const now = Date.now();
    let seat = this.chairs.findIndex((c) => c?.id === id);
    if (seat < 0) seat = this.chairs.findIndex((c) => !c || (c.left && now - c.left > HOLD));
    if (seat < 0) return refuse("full");
    for (const ws of this.sockets(seat)) ws.close(4001, "replaced");
    this.chairs[seat] = { id, left: 0 };
    await this.ctx.storage.put("chairs", this.chairs);
    this.accept(server, { seat, id });
    server.send(JSON.stringify({ t: "joined", seat }));
    server.send(JSON.stringify({ t: "host", on: this.sockets(-1).length > 0 }));
    this.toHost(JSON.stringify({ t: "pad", seat, on: true }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string" || data.length > MAX_MESSAGE) return ws.close(4002, "bad message");
    if (!this.spend(ws)) return;
    const { seat } = ws.deserializeAttachment() as Tag;
    if (seat >= 0) return this.toHost(seat + data);
    const to = data[0];
    const body = data.slice(1);
    if (to === "*") this.toPads(body);
    else if (to >= "0" && to < String(SEATS)) for (const s of this.sockets(Number(to))) s.send(body);
  }

  async webSocketClose(ws: WebSocket) {
    this.budget.delete(ws);
    const { seat, id } = ws.deserializeAttachment() as Tag;
    if (seat < 0) {
      if (!this.sockets(-1).some((s) => s !== ws)) this.toPads('{"t":"host","on":false}');
      return;
    }
    const chair = this.chairs[seat];
    if (!chair || chair.id !== id || this.sockets(seat).some((s) => s !== ws)) return;
    chair.left = Date.now();
    await this.ctx.storage.put("chairs", this.chairs);
    this.toHost(JSON.stringify({ t: "pad", seat, on: false }));
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  /** Phones send at most about 40 messages a second. Allow bursts, drop floods. */
  private spend(ws: WebSocket) {
    const now = Date.now();
    const b = this.budget.get(ws) ?? { tokens: 160, at: now };
    b.tokens = Math.min(160, b.tokens + ((now - b.at) / 1000) * 80);
    b.at = now;
    this.budget.set(ws, b);
    if (b.tokens < 1) return false;
    b.tokens--;
    return true;
  }

  private accept(ws: WebSocket, tag: Tag) {
    this.ctx.acceptWebSocket(ws, [`s${tag.seat}`]);
    ws.serializeAttachment(tag);
  }

  private sockets(seat: number) {
    return this.ctx.getWebSockets(`s${seat}`).filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private toHost(text: string) {
    for (const ws of this.sockets(-1)) ws.send(text);
  }

  private toPads(text: string) {
    for (let s = 0; s < SEATS; s++) for (const ws of this.sockets(s)) ws.send(text);
  }
}
