const CACHE = "qb-shell-v3";
const SHELL = [
  "./",
  "./index.html",
  "./share.html",
  "./scan.html",
  "./style.css",
  "./app.js",
  "./protocol.js",
  "./sender.js",
  "./receiver.js",
  "./vendor/jsQR.js",
  "./vendor/qrcode.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

const DB_NAME = "qb-share-store";
const STORE = "files";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function storeSharedFile(file) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(file, "shared");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Handle Web Share Target POST (Android "Share to" -> QR Beam)
  if (event.request.method === "POST" && url.pathname.endsWith("/share.html")) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const file = formData.get("file");
          if (file) await storeSharedFile(file);
        } catch (e) {
          // fall through to redirect regardless
        }
        return Response.redirect("./share.html?shared=1", 303);
      })()
    );
    return;
  }

  // Cache-first for shell assets, network fallback for everything else
  if (event.request.method === "GET") {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).catch(() => cached))
    );
  }
});
