/* 선생님 폰의 과제 문의 알림. 이 폴더(jindo/alert/)만 맡으므로 학부모 알림장과 진도기록에는 영향이 없다 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
    let got = {};
    try { got = e.data.json(); } catch (err) { /* 내용을 못 읽어도 알림은 띄운다. 띄우지 않으면 아이폰이 알림을 끊는다 */ }
    e.waitUntil(self.registration.showNotification(got.title || '과제 문의가 왔습니다', {
        body: got.body || '눌러서 확인해 주세요.', icon: '../icon-192.png', lang: 'ko', data: { url: got.url }
    }));
});

self.addEventListener('notificationclick', e => {
    e.notification.close();
    let url = new URL('./', self.location).href;
    try { const to = new URL(e.notification.data.url); if (to.origin === self.location.origin) url = to.href; } catch (err) { /* 알림 페이지를 연다 */ }
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(all => {
        const open = all.find(c => c.url.split('#')[0] === url);
        return open ? open.focus() : self.clients.openWindow(url);
    }));
});
