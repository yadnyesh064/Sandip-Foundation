// Cloudflare entry. Static files come from the assets binding; everything dynamic goes to one Durable Object
// that owns the SQLite database (so all queries stay synchronous, like the Node version).
import { DurableObject } from 'cloudflare:workers';

export default {
  async fetch(request, env) {
    return env.APP.get(env.APP.idFromName('main')).fetch(request);
  },
};

export class App extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      for (const [k, v] of Object.entries(env)) if (typeof v === 'string') process.env[k] = v;
      globalThis.__ctx = ctx;
      globalThis.__sql = ctx.storage.sql;
      this.mod = await import('./app.js');
      this.mod.init(ctx);
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/api/stream' && request.headers.get('Upgrade') === 'websocket') {
      const s = this.mod.C.userFromRequest({ headers: { cookie: request.headers.get('cookie') || '' } });
      if (!s) return new Response('Please log in.', { status: 401 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], ['u' + s.user.id]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return this.mod.handle(request);
  }

  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code); } catch {} }
  webSocketError(ws) { try { ws.close(1011); } catch {} }
}
