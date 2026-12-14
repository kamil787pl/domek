// Domek service worker: shows push reminders and opens the app on tap. No offline cache (data is live).
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let m={title:'Domek',body:''};try{m=e.data.json()}catch{}
  e.waitUntil(self.registration.showNotification(m.title,{body:m.body,icon:'notif-icon.png',badge:'badge.png',tag:m.tag||'domek-'+new Date().toISOString().slice(0,10),renotify:!!m.tag}))});
self.addEventListener('notificationclick',e=>{e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{for(const c of l)if('focus' in c)return c.focus();return clients.openWindow('./')}))});
