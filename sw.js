/* Independent GitHub Pages version, offline app shell only. Only public shell files are cached; authenticated server data is never handled. */
const PREFIX = 'dobae-field-manager:' + self.registration.scope + ':';
const CACHE = PREFIX + 'v21';
const SHELL = ['index.html','app.js','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
const APP_URL = new URL('index.html',self.registration.scope).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(file=>new Request(new URL(file,self.registration.scope).href,{cache:"reload"})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(PREFIX)&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const req=event.request, url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  if(req.mode==='navigate'&&(url.pathname===new URL(self.registration.scope).pathname||url.pathname===new URL(APP_URL).pathname)){
    event.respondWith(fetch(req,{cache:"no-store"}).then(response=>{
      if(!response.ok)throw Error('Network unavailable');
      if(!response.redirected&&response.headers.get('content-type')?.includes('text/html')) {
        const copy=response.clone();
        event.waitUntil(caches.open(CACHE).then(cache=>cache.put(APP_URL,copy)));
      }
      return response;
    }).catch(()=>caches.match(APP_URL).then(response=>response||Response.error())));
    return;
  }
  const asset = SHELL.find(file=>new URL(file,self.registration.scope).pathname===url.pathname);
  if(!asset)return;
  const canonical = new URL(asset,self.registration.scope).href;
  event.respondWith(fetch(req,{cache:"no-store"}).then(response=>{
    if(!response.ok)throw Error('Network unavailable');
    const copy=response.clone();
    event.waitUntil(caches.open(CACHE).then(cache=>cache.put(canonical,copy)));
    return response;
  }).catch(()=>caches.match(canonical).then(response=>response||Response.error())));
});
