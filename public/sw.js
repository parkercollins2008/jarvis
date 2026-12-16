// Service worker: shows Jarvis's push notifications on the iPhone and opens Jarvis when
// one is tapped.
self.addEventListener("push", (event) => {
  let data = { title: "Jarvis", body: "" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {}
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: "/apple-touch-icon.png", badge: "/apple-touch-icon.png" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).pathname === "/");
      return open ? open.focus() : self.clients.openWindow("/");
    }),
  );
});
