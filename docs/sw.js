const VERSION = "1.1"; // 配布ページを直したら版数を上げる。
const scope = self.registration.scope;
const prefix = `photo-resize:${scope}:`;
const cacheName = prefix + VERSION + ":2"; // v1.1 のまま差し替えたアイコンを再取得する。
const index = new URL("index.html", scope).href;
const assets = ["index.html", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "favicon.ico"]
  .map((file) => new URL(file, scope).href);
const indexPaths = [new URL(scope).pathname, new URL(index).pathname];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map((url) => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const navigation = request.mode === "navigate" && indexPaths.includes(url.pathname);
  if (!navigation && !assets.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(navigation ? index : request)) || fetch(request);
  })());
});
