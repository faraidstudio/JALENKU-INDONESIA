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

  event.waitUntil(self.registration.showNotification(title, options));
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
