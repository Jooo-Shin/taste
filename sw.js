const SHELL = "taste-shell-v5";
const IMAGES = "taste-images-v1";
const MAX_IMAGES = 300;
const home = new URL("./", self.registration.scope);
const index = new URL("index.html", home).href;
const shellFiles = ["index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"]
  .map(file => new URL(file, home).href);
const packedPath = new URL("__packed_image__", home);
let cacheWork = Promise.resolve();

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(shellFiles)));
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

function updateImages(operation) {
  const result = cacheWork.then(async () => operation(await caches.open(IMAGES)));
  cacheWork = result.catch(() => {});
  return result;
}

async function remember(cache, request, response) {
  await cache.delete(request);
  await cache.put(request, response);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) {
    await cache.delete(key);
  }
}

async function getImage(event) {
  const request = event.request;
  const cached = await caches.match(request, { cacheName: IMAGES }).catch(() => undefined);
  if (cached) {
    await updateImages(cache => remember(cache, request, cached.clone())).catch(() => {});
    return cached;
  }
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") {
    await updateImages(cache => remember(cache, request, response.clone())).catch(() => {});
  }
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.mode === "navigate" && [home.pathname, new URL(index).pathname].includes(new URL(request.url).pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(index, { cacheName: SHELL })));
  } else if (shellFiles.includes(request.url)) {
    event.respondWith(caches.match(request, { cacheName: SHELL }).then(cached => cached || fetch(request)));
  } else if (request.destination === "image") {
    event.respondWith(getImage(event));
  }
});

self.addEventListener("message", event => {
  const { type, url, src } = event.data ?? {};
  if (typeof url !== "string") return;
  if (type === "pack-image" && url.startsWith(packedPath.href + "?") &&
      /^data:image\/(jpeg|png|webp|gif|avif);base64,/.test(src)) {
    event.waitUntil(updateImages(cache => remember(cache, url, new Response(src))).catch(() => {}));
  } else if (type === "bad-image" && /^https?:\/\//.test(url)) {
    event.waitUntil(updateImages(cache => cache.delete(url)).catch(() => {}));
  }
});
