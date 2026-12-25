// Browser push: asks permission, subscribes this device, and passes codes from the service worker.
export function pushProblem() {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'Notifications are blocked for this site in your browser. Allow them in the browser’s site settings, then come back.' : null;
  }
  return /iP(hone|ad|od)/.test(navigator.userAgent)
    ? 'On an iPhone or iPad, first add Kerfuffle to your Home Screen (Share, then Add to Home Screen), open it from there, and try again.'
    : 'This browser cannot receive push notifications. Try Chrome, Edge, Firefox or Safari, and not a private window.';
}

const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Returns a PushSubscription as plain JSON, ready to post as a channel target. */
export async function pushTarget() {
  const { get } = await import('./api.js');
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') throw new Error(answer === 'denied' ? 'You said no to notifications, so push cannot be turned on. You can change that in the browser’s site settings.' : 'The permission question was closed without an answer. Try again and choose Allow.');
  const { key } = await get('/api/push-key');
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  try {
    const old = await reg.pushManager.getSubscription();
    const same = old && btoa(String.fromCharCode(...new Uint8Array(old.options.applicationServerKey))) === btoa(String.fromCharCode(...bytes(key)));
    if (old && !same) await old.unsubscribe(); // made for an earlier server key; it would never arrive
    const sub = (same && old) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    return sub.toJSON();
  } catch (error) {
    throw new Error(`Your browser would not set up push. (${error.message})`);
  }
}

export function onPushCode(use) {
  navigator.serviceWorker?.addEventListener('message', (e) => { if (/^\d{6}$/.test(e.data?.code)) use(e.data.code); });
}
