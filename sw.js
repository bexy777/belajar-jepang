const CACHE='konnichi-shell-v10';
const APP_SHELL=['./','./index.html','./style.css','./app.js','./simulations.js','./v3.js','./v4.js','./manifest.webmanifest','./offline.html','./icons/icon-192.svg','./icons/icon-512.svg','./icons/apple-touch-icon.svg','./data/kana.json','./data/vocab.json','./data/vocab_themes.json','./data/kanji.json','./data/grammar.json','./data/book_lessons.json','./data/anime_quiz.json','./data/kaiwa_videos.json','./data/jlpt_n5_bank.json','./data/jft_basic_bank.json','./data/videos.json','./data/phrases.json'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(APP_SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('konnichi-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  const shell=new Set(APP_SHELL.map(path=>new URL(path,self.registration.scope).href));
  if(!shell.has(url.href)){
    if(request.mode==='navigate')event.respondWith(fetch(request).catch(()=>caches.match(new URL('./offline.html',self.registration.scope).href)));
    return;
  }
  if(url.pathname.includes('/data/')&&url.pathname.endsWith('.json')){
    event.respondWith(fetch(request).then(response=>{
      if(response.ok)caches.open(CACHE).then(cache=>cache.put(request,response.clone()));
      return response;
    }).catch(()=>caches.match(request).then(cached=>cached||caches.match(new URL('./offline.html',self.registration.scope).href))));
    return;
  }
  event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{
    if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}
    return response;
  }).catch(()=>caches.match(new URL('./offline.html',self.registration.scope).href))));
});
