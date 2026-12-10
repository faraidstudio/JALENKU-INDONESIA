self.addEventListener('push', function (event) {
  if (!event.data) return;

  var data = {};
  try {
    data = event.data.json();
  } catch (e) {
    try {
      data = { body: event.data.text() };
    } catch (err) {
      data = {};
    }
  }

  var title = data.title || 'JALENKU INDONESIA';
  var statusType = String(data.statusType || 'INFO').toUpperCase();
  var targetUrl = typeof data.url === 'string' && data.url ? data.url : '/';

  var options = {
    body: data.body || 'Ada pembaruan informasi terbaru dari JALENKU INDONESIA.',
    icon: data.icon || '/pwa-192x192.png',
    badge: data.badge || '/pwa-192x192.png',
    tag: data.tag || 'jalenku-notif-' + statusType.toLowerCase(),
    renotify: true,
    silent: false,
    requireInteraction: statusType === 'MAINTENANCE' || statusType === 'TUTUP',
    vibrate: [180, 70, 180],
    data: {
      url: targetUrl,
      statusType: statusType,
      timestamp: data.timestamp || new Date().toISOString(),
    },
    actions: [
      {
        action: 'open',
        title: 'Buka Aplikasi',
      },
    ],
  };

  var notifyClients = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        try {
          clientList[i].postMessage({
            type: 'JALENKU_PUSH_RECEIVED',
            payload: { title: title, body: options.body, statusType: statusType, url: targetUrl },
          });
        } catch (e) {}
      }
    })
    .catch(function () {});

  event.waitUntil(Promise.all([self.registration.showNotification(title, options), notifyClients]));
});

function urlBase64ToUint8ArraySw(base64String) {
  var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  var rawData = self.atob(base64);
  var outputArray = new Uint8Array(rawData.length);
  for (var i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    (async function () {
      try {
        var appServerKey =
          event.oldSubscription &&
          event.oldSubscription.options &&
          event.oldSubscription.options.applicationServerKey;

        if (!appServerKey) {
          var cfgRes = await fetch('/api/public/config', { cache: 'no-store' });
          if (cfgRes && cfgRes.ok) {
            var cfg = await cfgRes.json();
            if (cfg && cfg.vapidPublicKey) {
              appServerKey = urlBase64ToUint8ArraySw(String(cfg.vapidPublicKey).trim());
            }
          }
        }

        if (!appServerKey || !self.registration || !self.registration.pushManager) {
          return;
        }

        var newSub =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          }));

        if (!newSub) return;

        var subJson = newSub.toJSON ? newSub.toJSON() : {};
        var endpoint = newSub.endpoint || subJson.endpoint || '';
        var p256dh = (subJson.keys && subJson.keys.p256dh) || '';
        var auth = (subJson.keys && subJson.keys.auth) || '';
        if (!endpoint || !p256dh || !auth) return;

        var previousEndpoint =
          event.oldSubscription && event.oldSubscription.endpoint
            ? event.oldSubscription.endpoint
            : '';

        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            previousEndpoint: previousEndpoint || undefined,
            subscription: {
              endpoint: endpoint,
              keys: { p256dh: p256dh, auth: auth },
            },
          }),
        });

        var clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (var i = 0; i < clientList.length; i++) {
          try {
            clientList[i].postMessage({ type: 'JALENKU_PUSH_RESUBSCRIBED' });
          } catch (e) {}
        }
      } catch (err) {
        // Best-effort background re-subscription
      }
    })()
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var rawUrl = (event.notification.data && event.notification.data.url) || '/';
  var targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if (client && 'focus' in client) {
          if (client.url === targetUrl || client.url.indexOf(self.location.origin) === 0) {
            return client.focus().then(function (focused) {
              if (focused && 'navigate' in focused && focused.url !== targetUrl) {
                return focused.navigate(targetUrl).catch(function () {
                  return focused;
                });
              }
              return focused;
            });
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
