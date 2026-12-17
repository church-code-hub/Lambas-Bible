const CACHE_NAME = "lambas-test-mode-shell-v37";
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/styles.css?v=106",
  "./css/01-foundation.css",
  "./css/02-app-chrome.css",
  "./css/03-feedback.css",
  "./css/04-people-attendance.css",
  "./css/05-dialogs-reports.css",
  "./css/06-app-layout.css",
  "./css/07-dashboard.css",
  "./css/08-scanner-controls.css",
  "./css/09-sync-progress.css",
  "./css/10-whatsapp.css?v=4",
  "./css/11-reports.css",
  "./css/12-visual-assets.css",
  "./css/13-dashboard-overview.css",
  "./css/14-whatsapp-workspace.css?v=4",
  "./js/app-state.js?v=83",
  "./js/storage-namespace.js",
  "./js/app-i18n-ar.js?v=7",
  "./js/app-i18n-en.js?v=7",
  "./js/app-i18n.js?v=99",
  "./js/app-core.js?v=84",
  "./js/app-offline.js?v=80",
  "./js/app-views.js?v=101",
  "./js/app-whatsapp-inbox-view.js?v=1",
  "./js/app-notifications.js?v=1",
  "./js/app-dashboard.js?v=3",
  "./js/app-dashboard-overview.js?v=1",
  "./js/app-roster.js?v=1",
  "./js/app-current-attendance.js?v=1",
  "./js/app-attendance-reports-ui.js?v=1",
  "./js/app-view-settings.js?v=1",
  "./js/app-reports.js?v=1",
  "./js/app-individual.js?v=2",
  "./js/app-auth.js?v=86",
  "./js/app-scanner-search.js?v=80",
  "./js/app-cards-admin.js?v=79",
  "./js/app-whatsapp.js?v=9",
  "./vendor/html5-qrcode.min.js",
  "./manifest.json",
  "./Assets/icons/icon-192.png",
  "./Assets/icons/icon-512.png",
  "./Assets/icons/icon-maskable-512.png",
  "./Assets/images/dashboard-welcome-strip.webp",
  "./Assets/images/login-background-desktop.webp",
  "./Assets/images/login-background-mobile.webp"
];

try {
  importScripts("./js/config.js");
  if (self.LAMBAS_CONFIG?.firebaseConfig) {
    importScripts(
      "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
      "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js",
    );
    firebase.initializeApp(self.LAMBAS_CONFIG.firebaseConfig);
    firebase.messaging().onBackgroundMessage((payload) => {
      const title = payload.data?.title || "Lambas Bible";
      const body = payload.data?.body || "";
      return self.registration.showNotification(title, {
        body,
        icon: "./Assets/icons/icon-192.png",
        tag: payload.data?.notificationId || "global-notification",
        data: { viewId: payload.data?.viewId || "notificationsView" },
      });
    });
  }
} catch (error) {
  console.error("Firebase push notifications are unavailable in this deployment.", error);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL);
        try {
          await cache.add("./js/config.js");
        } catch {
          // Local development may not have a generated config.js.
        }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) =>
            (cacheName.startsWith("lambas-test-mode-") ||
              cacheName.startsWith("lambas-bible-test-")) &&
            cacheName !== CACHE_NAME
          )
          .map((cacheName) => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const allowedViews = new Set([
    "birthdaysView",
    "currentAttendeesView",
    "notificationsView",
  ]);
  const viewId = allowedViews.has(event.notification.data?.viewId)
    ? event.notification.data.viewId
    : "notificationsView";
  const target = new URL("./index.html", self.registration.scope);
  target.searchParams.set("open", viewId);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin !== target.origin) continue;
        await client.navigate(target.href);
        return client.focus();
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);

  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) return;
  const videoPath = new URL("./Assets/video.mp4", self.registration.scope).pathname;
  if (requestUrl.pathname === videoPath) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const responseToCache = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(async (cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const responseToCache = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
      }
      return response;
    })
  );
});

function openOfflineDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("lambas-test-mode-attendance-offline-v1", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("events")) {
        request.result.createObjectStore("events", { keyPath: "eventId" });
      }
      if (!request.result.objectStoreNames.contains("roster")) {
        request.result.createObjectStore("roster", { keyPath: "id" });
      }
      if (!request.result.objectStoreNames.contains("metadata")) {
        request.result.createObjectStore("metadata", { keyPath: "key" });
      }
      if (!request.result.objectStoreNames.contains("apiCache")) {
        request.result.createObjectStore("apiCache", { keyPath: "cacheKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline database"));
  });
}

async function showBackgroundSyncNotification(title, body, tag) {
  if (
    typeof self.Notification === "undefined" ||
    self.Notification.permission !== "granted" ||
    !self.registration.showNotification
  ) return;
  await self.registration.showNotification(title, {
    body,
    tag,
    icon: "./Assets/icons/icon-192.png",
  });
}

async function readSyncData(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(["events", "metadata"], "readonly");
    const eventsRequest = transaction.objectStore("events").getAll();
    const credentialsRequest = transaction.objectStore("metadata").get("syncCredentials");
    transaction.oncomplete = () => resolve({
      events: eventsRequest.result,
      credentials: credentialsRequest.result,
    });
    transaction.onerror = () => reject(transaction.error || new Error("Could not read pending events"));
  });
}

async function saveSyncResult(database, events, results) {
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(["events", "metadata"], "readwrite");
    const store = transaction.objectStore("events");
    for (const event of events) {
      const result = results.find((item) => item && item.eventId === event.eventId);
      if (result && result.status === "complete" &&
        result.result && result.result.success !== false && result.result.kind !== "error") {
        store.delete(event.eventId);
      } else {
        store.put({
          ...event,
          status: "pending",
          lastSyncError: result && (result.message || result.result?.message)
            ? result.message || result.result.message
            : "Background sync did not complete.",
          lastSyncFailedAt: new Date().toISOString(),
        });
      }
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not save background sync results"));
  });
}

async function syncPendingEvents() {
  const database = await openOfflineDatabase();
  try {
    const { events, credentials } = await readSyncData(database);
    if (
      !credentials ||
      !credentials.apiUrl ||
      !credentials.idToken ||
      !credentials.testModeSessionToken ||
      !credentials.email
    ) {
      if (events.some((event) => event.status !== "complete")) {
        throw new Error("Background sync credentials are unavailable.");
      }
      return;
    }
    const pendingEvents = events
      .filter(
        (event) =>
          String(event.queuedBy || "").toLowerCase().trim() ===
            String(credentials.email || "").toLowerCase().trim() &&
          event.status !== "complete",
      )
      .sort((left, right) => left.timestamp.localeCompare(right.timestamp));
    const accessResponse = await fetch(credentials.apiUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "check_test_access",
        idToken: credentials.idToken,
      }),
    });
    if (!accessResponse.ok) {
      throw new Error(`Test Mode access check returned HTTP ${accessResponse.status}.`);
    }
    const accessResult = await accessResponse.json();
    if (
      !accessResult ||
      !accessResult.success ||
      !accessResult.authorized ||
      String(accessResult.email || "").toLowerCase().trim() !==
        String(credentials.email).toLowerCase().trim()
    ) {
      throw new Error("Test Mode access could not be verified for background sync.");
    }
    for (let index = 0; index < pendingEvents.length; index += 20) {
      const batch = pendingEvents.slice(index, index + 20);
      const response = await fetch(credentials.apiUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "sync_offline_events",
          idToken: credentials.idToken,
          testModeSessionToken: credentials.testModeSessionToken,
          requestId: `sw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          events: batch,
        }),
      });
      if (!response.ok) throw new Error(`Background sync returned HTTP ${response.status}.`);
      const result = await response.json();
      if (result && result.code === "TEST_MODE_SESSION_REQUIRED") {
        throw new Error("Test Mode unlock expired. Sign in again to resume background sync.");
      }
      if (!result || !result.success || !Array.isArray(result.results)) {
        throw new Error("Background sync returned an invalid response.");
      }
      await saveSyncResult(database, batch, result.results);
      if (
        result.results.length !== batch.length ||
        result.results.some((item) => !item || item.status === "pending")
      ) {
        throw new Error("The server has not completed all pending events.");
      }
    }
    const remaining = await new Promise((resolve, reject) => {
      const transaction = database.transaction("events", "readonly");
      const request = transaction.objectStore("events").getAll();
      request.onsuccess = () =>
        resolve(
          request.result.filter(
            (event) =>
              event.status !== "complete" &&
              String(event.queuedBy || "").toLowerCase().trim() ===
                String(credentials.email || "").toLowerCase().trim(),
          ).length,
        );
      request.onerror = () => reject(request.error || new Error("Could not count pending events"));
    });
    if (!remaining) {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction("metadata", "readwrite");
        transaction.objectStore("metadata").delete("syncCredentials");
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not clear background credentials"));
      });
      await showBackgroundSyncNotification(
        "Attendance sync complete",
        "Saved attendance actions were synchronized.",
        "attendance-sync-complete",
      );
    }
  } finally {
    database.close();
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "sync-pending-events") {
    event.waitUntil(syncPendingEvents().catch(async (error) => {
      await showBackgroundSyncNotification(
        "Attendance sync needs attention",
        error.message || "Some saved actions are still waiting to sync.",
        "attendance-sync-failed",
      );
      throw error;
    }));
  }
});
