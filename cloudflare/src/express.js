// A very small Express look-alike: just what Sparks Rizz uses (Router, json, raw, route params, middleware chains).
const compile = path => {
  const keys = [];
  const src = path.replace(/\/+$/, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:([A-Za-z_]\w*)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp('^' + src + '/?$'), keys };
};

function Router() {
  const layers = [];
  function router(req, res, out) { run(layers, req, res, out); }
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
    router[m] = (path, ...fns) => { const c = compile(path); for (const fn of fns.flat()) layers.push({ method: m.toUpperCase(), ...c, fn }); return router; };
  }
  router.use = (a, ...fns) => {
    let prefix = '';
    if (typeof a === 'string') prefix = a.replace(/\/+$/, ''); else fns.unshift(a);
    for (const fn of fns.flat()) layers.push({ prefix, fn });
    return router;
  };
  return router;
}

function run(layers, req, res, out) {
  let i = 0;
  const next = async err => {
    if (err) return out(err);
    if (res.finished) return;
    const l = layers[i++];
    if (!l) return out();
    try {
      if (l.method) {
        if (req.method !== l.method && !(l.method === 'GET' && req.method === 'HEAD')) return next();
        const m = l.re.exec(req.path);
        if (!m) return next();
        req.params = {}; l.keys.forEach((k, n) => { req.params[k] = decodeURIComponent(m[n + 1]); });
        const r = l.fn(req, res, next); if (r && r.then) await r.catch(next);
      } else if (l.prefix) {
        if (!(req.path === l.prefix || req.path.startsWith(l.prefix + '/'))) return next();
        const saved = req.path; req.path = req.path.slice(l.prefix.length) || '/';
        const r = l.fn(req, res, e => { req.path = saved; next(e); }); if (r && r.then) await r.catch(next);
      } else {
        const r = l.fn(req, res, next); if (r && r.then) await r.catch(next);
      }
    } catch (e) { next(e); }
  };
  next();
}

class Res {
  constructor(done) { this.statusCode = 200; this.headers = new Headers(); this.finished = false; this._done = done; this.locals = {}; }
  status(c) { this.statusCode = c; return this; }
  setHeader(k, v) { if (/^set-cookie$/i.test(k)) this.headers.append(k, v); else this.headers.set(k, v); return this; }
  set(k, v) { return this.setHeader(k, v); }
  type(t) { this.headers.set('content-type', t === 'html' ? 'text/html; charset=utf-8' : t === 'json' ? 'application/json' : t); return this; }
  json(o) { if (!this.headers.has('content-type')) this.headers.set('content-type', 'application/json; charset=utf-8'); return this.end(JSON.stringify(o)); }
  send(b) { if (typeof b === 'object' && b !== null && !(b instanceof Uint8Array)) return this.json(b); return this.end(b); }
  end(b) {
    if (this.finished) return this;
    this.finished = true;
    const nullBody = this.statusCode === 204 || this.statusCode === 304;
    this._done(new Response(nullBody ? null : (b ?? null), { status: this.statusCode, headers: this.headers }));
    return this;
  }
}

function express() { return Router(); }
express.Router = Router;
express.json = ({ limit = 256 * 1024 } = {}) => (req, res, next) => {
  const raw = req.rawBody;
  if (!raw || !raw.byteLength || !/json/i.test(req.headers['content-type'] || '')) { req.body = req.body ?? {}; return next(); }
  if (raw.byteLength > limit) return next({ type: 'entity.too.large' });
  try { req.body = JSON.parse(new TextDecoder().decode(raw)); } catch { return next({ type: 'entity.parse.failed' }); }
  next();
};
express.raw = ({ limit = 1024 * 1024 } = {}) => (req, res, next) => {
  const raw = req.rawBody;
  if (!raw || !raw.byteLength) { req.body = {}; return next(); }
  if (raw.byteLength > limit) return next({ type: 'entity.too.large' });
  req.body = Buffer.from(raw); next();
};
express.Res = Res;
module.exports = express;
