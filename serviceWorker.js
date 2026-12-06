// Name the versioned cache and list the files needed to load the page offline.
const cacheName = "community-resource-finder-shell-v1";
const appFiles = ["./", "./index.html", "./style.css", "./app.js"];

// Match requests for those same files relative to the worker's scope.
const appPaths = new Set(["", "index.html", "style.css", "app.js"]);

// During installation, wait until the page files have been downloaded and cached.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.addAll(appFiles))
  );
});

// During activation, remove older versions of this app's cache.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames
          .filter(
            (oldCacheName) =>
              oldCacheName.startsWith("community-resource-finder-shell-") &&
              oldCacheName !== cacheName
          )
          .map((cacheName) => caches.delete(cacheName))
      )
    // After cleanup, take control of eligible pages that are already open.
    ).then(() => self.clients.claim())
  );
});

// Intercept requests for the app's page files so they can load offline.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const scopePath = new URL(self.registration.scope).pathname;
  const requestUrl = new URL(request.url);
  const relativePath = requestUrl.pathname.slice(scopePath.length);

  // Handle only GET requests for listed files within this app's origin and scope.
  // Resource data requests, such as resource.json, are handled by app.js.
  if (
    request.method !== "GET" ||
    requestUrl.origin !== self.location.origin ||
    !requestUrl.pathname.startsWith(scopePath) ||
    !appPaths.has(relativePath)
  ) {
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);

    // Try the network first so the browser can get the latest page files.
    try {
      const response = await fetch(request);
      if (response.ok) {
        // Save a copy of the successful response for future offline use.
        event.waitUntil(cache.put(request, response.clone()));
      }
      return response;
    } catch (error) {
      // If the network request fails, look for a cached copy of that file.
      const cachedResponse = await cache.match(request);
      if (cachedResponse) {
        return cachedResponse;
      }

      // For a page load, try the cached index.html as a fallback.
      if (request.mode === "navigate") {
        const indexUrl = new URL("./index.html", self.registration.scope);
        const cachedIndex = await cache.match(indexUrl);
        if (cachedIndex) {
          return cachedIndex;
        }
      }

      // Pass the original error back if there is no cached file to serve.
      throw error;
    }
  })());
});