// Push notifications to an iPhone (Jarvis added to the home screen). Uses the Web Push
// standard: keys in data/vapid.json (created once), subscriptions in data/push.json.
// Every reminder/alert that goes to the Mac also goes to subscribed devices.
import webpush from "web-push";
import { loadJson, saveJson } from "./store.js";

let keys = null;
let subs = [];

export async function init() {
  keys = await loadJson("vapid.json", null);
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    await saveJson("vapid.json", keys);
  }
  // The contact is required by the standard; it's only sent to Apple's push service.
  webpush.setVapidDetails("mailto:jarvis@localhost", keys.publicKey, keys.privateKey);
  subs = await loadJson("push.json", []);
}

export const publicKey = () => keys?.publicKey;

export async function subscribe(sub) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error("invalid subscription");
  subs = subs.filter((s) => s.endpoint !== sub.endpoint).concat({ ...sub, added: new Date().toISOString() });
  await saveJson("push.json", subs);
}

export async function unsubscribe(endpoint) {
  subs = subs.filter((s) => s.endpoint !== endpoint);
  await saveJson("push.json", subs);
}

export const count = () => subs.length;

export async function send(title, body) {
  if (!subs.length) return;
  const payload = JSON.stringify({ title, body });
  const gone = [];
  await Promise.all(
    subs.map((s) =>
      webpush.sendNotification(s, payload, { TTL: 3600 }).catch((err) => {
        // 404/410: the device unsubscribed or the app was removed.
        if (err.statusCode === 404 || err.statusCode === 410) gone.push(s.endpoint);
        else console.error("Push failed:", err.statusCode ?? err.message);
      }),
    ),
  );
  if (gone.length) {
    subs = subs.filter((s) => !gone.includes(s.endpoint));
    await saveJson("push.json", subs);
  }
}
