"use strict";
// Change ce numéro à chaque nouvelle version pour que les appareils récupèrent la mise à jour.
const CACHE = "mon-appli-v5.7.2";
const V = "5.7.2";
const FILES = ["./", "index.html", "style.css?v=" + V, "app.js?v=" + V, "manifest.webmanifest",
               "logo-180.png", "logo-192.png", "logo-512.png"];

// À l'installation, on va chercher les fichiers sur le serveur, jamais dans un vieux cache.
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mon-appli-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Réseau d'abord en revérifiant toujours auprès du serveur (pour recevoir les mises à jour tout de suite),
// copie locale si hors ligne. Seuls les fichiers de l'appli elle-même sont concernés.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL("./", self.location).pathname)) return;
  e.respondWith(
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
  );
});
