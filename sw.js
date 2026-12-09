/* 新宿·决战 —— Service Worker（★ v655 整包换版）
   缓存策略（与 v505 的差别只有一条：文档缓存整包作废，不再逐文件判断新旧）：
   ① 文档（导航 / / /index.html）：**网络优先**，成功即写入「本版本文档缓存」；
      断网才回落到缓存 ——— 因为文档缓存名带版本号，换版时整包删掉，
      不可能出现「旧 HTML + 新资源」的混用。
   ② /assets/*：文件名即内容 sha1 前 12 位 ⇒ 内容地址缓存（jjk-assets-hash），
      永不失效、跨版本复用（未改动的图/音不用重下），改动过的自然换名。
      带 Range 的请求直通、只缓存 200（206 分片写缓存会毁掉音视频）。
   ③ 其余同源资源：网络优先，缓存兜底。
   ④ activate 删掉除「本版本文档缓存」与「内容地址资源缓存」之外的所有缓存，
      并接受 HARD_RESET 消息全清。 */
const CACHE = 'jjk-shinjuku-v1000';          /* ★ 每次发版请 +1（换版即整包作废旧文档） */
const ACACHE = 'jjk-assets-hash';           /* 内容地址：跨版本复用，绝不能带版本号 */
const ASSETS = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-512-maskable.png'];

/* ★ v505：用已有 Request 作为 input 只覆盖 cache 字段，
   这样 req.mode==='navigate' 等导航专属属性不会丢（直接 new Request(url,{mode:'navigate'}) 会抛错）。 */
function netOnly(req) {
  try { return new Request(req, { cache: 'no-store' }); } catch (e) { return req; }
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== ACACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  if (e.data === 'HARD_RESET') {
    e.waitUntil(
      caches.keys()
        .then(ks => Promise.all(ks.map(k => caches.delete(k))))
        .then(() => self.skipWaiting())
        .catch(() => self.skipWaiting())
    );
  }
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/admin' || url.pathname.startsWith('/admin/')
      || url.pathname === '/download' || url.pathname === '/preview' || url.pathname === '/full') return;

  /* 内容地址资源：缓存优先 */
  if (url.pathname.indexOf('/assets/') === 0) {
    if (req.headers.get('range')) return;
    e.respondWith(
      caches.open(ACACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(resp => {
        if (resp && resp.status === 200) { const cp = resp.clone(); c.put(req, cp).catch(() => {}); }
        return resp;
      })))
    );
    return;
  }

  const isDoc = (req.mode === 'navigate') || url.pathname === '/' || url.pathname === '/index.html';
  if (isDoc) {
    e.respondWith(
      caches.open(CACHE).then(c => c.match('/')).then(hit =>
        fetch(netOnly(req)).then(resp => {
          if (resp && resp.ok) {
            const cp = resp.clone();
            caches.open(CACHE).then(c => c.put('/', cp)).catch(() => {});
            return resp;
          }
          /* ★ v663 短链/分享码被网关拦成 403/404 时，老访客优先吃已缓存的正片 */
          if (hit) return hit;
          return resp;
        }).catch(() => hit || fetch(req))
      ).catch(() => fetch(req))
    );
    return;
  }

  /* 其余同源资源：网络优先，缓存兜底 */
  e.respondWith(
    fetch(netOnly(req)).then(resp => {
      if (resp && resp.ok) {
        const cp = resp.clone();
        caches.open(CACHE).then(c => c.put(req, cp)).catch(() => {});
      }
      return resp;
    }).catch(() => caches.match(req))
  );
});
