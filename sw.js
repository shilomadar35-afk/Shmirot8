/* על המשמר — Service Worker
   מטמון מעטפת לאופליין + Web Push (כולל כשהאפליקציה סגורה, כשהשרת שולח).
   לא נשמר במטמון שום מידע אישי: בקשות ל-Supabase/אימות תמיד הולכות לרשת. */
"use strict";

var CACHE = "al-hamishmar-v5";
var SCOPE = self.registration.scope;
/* באתר האמיתי ה-SW בשורש; בתצוגה מקדימה הוא תחת assets/ — הבסיס הוא שורש האפליקציה בשני המקרים */
var BASE = SCOPE.replace(/assets\/$/, "");
var SHELL = [
  "index.html",
  "manifest.json",
  "assets/manifest.json",
  "icon-192.png",
  "icon-512.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "apple-touch-icon.png",
  "assets/logo.webp",
  "assets/splash-sunset.jpg",
  "assets/tower-sunset.jpg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* כל קובץ בנפרד: קובץ חסר אחד לא מפיל את כל ההתקנה */
      return Promise.all(SHELL.map(function (path) {
        return cache.add(new URL(path, BASE).href).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isPrivateRequest(url) {
  /* שרת חשבונות/נתונים/אחסון: אף פעם לא מהמטמון, אף פעם לא נשמר */
  return url.hostname.indexOf("supabase.co") > -1 ||
    url.pathname.indexOf("/auth/v1/") > -1 ||
    url.pathname.indexOf("/rest/v1/") > -1 ||
    url.pathname.indexOf("/storage/v1/") > -1 ||
    url.pathname.indexOf("/functions/v1/") > -1 ||
    url.pathname.indexOf("/realtime/v1/") > -1;
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (isPrivateRequest(url)) return; /* רשת בלבד */

  if (req.mode === "navigate") {
    /* עמוד: נותנים לרשת עד 2.5 שניות להביא גרסה עדכנית; אם היא איטית
       (קליטה חלשה בבסיס) מציגים מיד את המעטפת מהמטמון במקום לחכות,
       והרשת ממשיכה ברקע ומעדכנת את המטמון לפתיחה הבאה. */
    var indexUrl = new URL("index.html", BASE).href;
    var network = fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (cache) { cache.put(indexUrl, copy); });
      return res;
    });
    event.respondWith(
      Promise.race([
        network.catch(function () { return null; }),
        new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 2500); })
      ]).then(function (res) {
        if (res) return res;
        return caches.match(indexUrl, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          return network.catch(function () {
            return new Response(
              "<!doctype html><html lang=\"he\" dir=\"rtl\"><meta charset=\"utf-8\">" +
              "<title>על המשמר</title><body style=\"font-family:sans-serif;background:#070b09;color:#eef6f1;padding:32px\">" +
              "<h1>אין חיבור לאינטרנט</h1><p>פתח את על המשמר שוב כשהחיבור יחזור.</p>",
              { headers: { "Content-Type": "text/html; charset=utf-8" } });
          });
        });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return; /* פונטים וכו׳: רשת רגילה */

  /* קבצי מעטפת ואייקונים: מטמון קודם, ועדכון שקט ברקע */
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var refresh = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || refresh;
    })
  );
});

/* ---------- Web Push: מגיע מהשרת גם כשהאפליקציה סגורה לגמרי ---------- */
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) {
    try { data = { body: event.data ? event.data.text() : "" }; } catch (e2) {}
  }
  var title = data.title || "על המשמר";
  var opts = {
    body: data.body || "",
    tag: data.tag || "al-hamishmar",
    dir: "rtl",
    lang: "he",
    icon: new URL("assets/icon-192.png", BASE).href,
    badge: new URL("assets/icon-192.png", BASE).href,
    renotify: !!data.tag,
    data: { url: data.url || new URL("index.html", BASE).href }
  };
  /* תג מספר על האייקון: השרת יכול לשלוח badge עם מספר הלא-נקראו */
  var badgeJob = Promise.resolve();
  try {
    if ("setAppBadge" in self.navigator) {
      var n = Number(data.badge);
      badgeJob = (isFinite(n) && n > 0
        ? self.navigator.setAppBadge(n)
        : self.navigator.setAppBadge()).catch(function () {});
    }
  } catch (e) {}
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, opts), badgeJob
  ]));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) ||
    new URL("index.html", BASE).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(function (clients) {
        for (var i = 0; i < clients.length; i++) {
          var c = clients[i];
          if (c.url.indexOf(BASE) === 0 && "focus" in c) {
            if ("navigate" in c && c.url !== target) {
              return c.navigate(target).then(function (w) { return w && w.focus(); })
                .catch(function () { return c.focus(); });
            }
            return c.focus();
          }
        }
        return self.clients.openWindow(target);
      })
  );
});

/* מנוי Push שהוחלף על ידי הדפדפן: מחדשים עם אותו מפתח ומודיעים לאפליקציה
   לשמור את המנוי החדש בשרת (הטוקן נמצא רק באפליקציה, לא כאן). */
self.addEventListener("pushsubscriptionchange", function (event) {
  var key = event.oldSubscription && event.oldSubscription.options &&
    event.oldSubscription.options.applicationServerKey;
  event.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key || undefined
    }).catch(function () { return null; }).then(function () {
      return self.clients.matchAll({ type: "window", includeUncontrolled: true });
    }).then(function (clients) {
      clients.forEach(function (c) {
        c.postMessage({ type: "push-subscription-changed" });
      });
    })
  );
});
