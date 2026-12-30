const CACHE='turnierstudio-webrtc-test-01';
const ASSETS=['./index.html','./style.css','./app.js','./qr.js','./qr-reader.js','./logo.png','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  if(event.request.mode==='navigate'){event.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||fetch(event.request)));return}
  event.respondWith(caches.open(CACHE).then(c=>c.match(event.request)).then(r=>r||fetch(event.request)));
});
