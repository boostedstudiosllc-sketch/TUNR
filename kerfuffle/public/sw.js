// Shows pushed messages, and lets "Got it" be tapped on the notification itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data.json(); } catch { /* quiet: an unreadable push still has to show something, below */ }
  const url = typeof data.url === 'string' ? data.url : '/app';
  const isMessage = new URL(url, self.location.origin).pathname.startsWith('/k/');
  event.waitUntil((async () => {
    if (data.code) for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ code: String(data.code) });
    await self.registration.showNotification(data.title || 'Kerfuffle', {
      body: data.body || 'You have a new message. Open it to see what it says.',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: data.tag || url,
      renotify: true,
      requireInteraction: isMessage,
      vibrate: isMessage ? [200, 80, 200, 80, 400] : [120],
      data: { url },
      actions: isMessage ? [{ action: 'got', title: 'Got it' }] : [],
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/app', self.location.origin);
  if (url.origin !== self.location.origin) return; // never leave the site from a notification
  event.waitUntil((async () => {
    if (event.action === 'got') {
      try {
        const res = await fetch(`/api${url.pathname}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        if (res.ok) return undefined;
      } catch { /* quiet: falls through and opens the page, which shows what went wrong */ }
    }
    for (const client of await self.clients.matchAll({ type: 'window' })) if (client.url === url.href) return client.focus();
    return self.clients.openWindow(url.href);
  })());
});
