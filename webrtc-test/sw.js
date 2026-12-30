const CACHE='turnierstudio-webrtc-test-03:'+self.registration.scope;
const ASSETS=['./index.html','./style.css?v=03','./app.js?v=03','./qr.js?v=03','./qr-reader.js?v=03','./logo.png','./manifest.webmanifest?v=03'];
const SCOPE=self.registration.scope, URLS=new Set(ASSETS.map(a=>new URL(a,SCOPE).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(a=>new Request(new URL(a,SCOPE),{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(SCOPE))return;
  if(event.request.mode==='navigate'&&(url.pathname===new URL(SCOPE).pathname||url.pathname===new URL('index.html',SCOPE).pathname)){event.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||fetch(event.request)));return}
  if(URLS.has(url.href))event.respondWith(caches.open(CACHE).then(c=>c.match(event.request)).then(r=>r||fetch(event.request)));
});
