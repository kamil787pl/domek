// Page test: real index.html in Chromium, fake Supabase and weather/trains, never touches the real database.
// Run: npm i --no-save playwright@1.63.0 && npx playwright install chromium && node tests/strona.mjs
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');

const ROOT=new URL('..',import.meta.url),NOW='2026-06-10T10:00:00+02:00'; // a Wednesday, outside the Christmas theme
const SIZES={telefon:[390,844],tablet:[820,1180],komputer:[1280,900],'duży ekran':[1920,1080]};
const TABS={start:'Mój Domek',wywozy:'Wywozy',kalendarz:'Kalendarz',rachunki:'Rachunki',energia:'Energia',zakupy:'Zakupy',przepisy:'Przepisy'};
const DOCS=[
 ['terminy',{kind:'szklo',label:'Szkło',mode:'repeat',start:'2026-06-11',every:2,unit:'w'}],
 ['terminy',{kind:'szambo',label:'Szambo',mode:'repeat',start:'2026-05-20',every:6,unit:'w'}],
 ['rachunki',{name:'Prąd',amount:120.5,due:'2026-06-15',monthly:false,paid:false}],
 ['rachunki',{name:'Internet',amount:60,due:'2026-06-08',monthly:true,paid:false}],
 ['energia',{from:'2024-04-30',to:'2025-04-30',kwh:1000,bud:true}],
 ['energia',{from:'2025-04-30',to:'2026-02-28',kwh:900,zl:990}],
 ['energia',{from:'2026-02-28',to:'2026-04-30',kwh:610,zl:671}],
 ['zakupy',{name:'Mleko',done:false,t:1,cat:'nabial'}],
 ['wydarzenia',{type:'lekarz',title:'Dentysta',date:'2026-06-12',time:'09:30',repeat:'',note:''}],
 ['przepisy',{title:'Naleśniki',url:'',image:'',ingredients:['2 szklanki mąki','3 jajka'],steps:[],t:1}],
].map(([coll,data],i)=>({id:'d'+i,coll,data}));

// Runs in the page instead of supabase-js; covers only the calls index.html makes.
function fakeSupabase({docs,member}){
  const T={domek_docs:docs,domek_members:member?[{email:'kamil@domek.local'}]:[],domek_prefs:[],domek_push:[]};let session=null,n=0;
  const from=t=>{let op=null,f=()=>true,one=false;const q={
    select:()=>q,eq:(k,v)=>{const g=f;f=r=>g(r)&&r[k]===v;return q},maybeSingle:()=>{one=true;return q},
    insert:r=>{op=()=>T[t].push({id:'n'+(++n),...r});return q},upsert:r=>{op=()=>T[t].push(r);return q},
    update:p=>{op=()=>T[t].filter(f).forEach(r=>Object.assign(r,p));return q},delete:()=>{op=()=>{T[t]=T[t].filter(r=>!f(r))};return q},
    then:(ok,no)=>Promise.resolve().then(()=>{if(op){op();return{data:null,error:null}}const d=structuredClone(T[t].filter(f));return{data:one?d[0]??null:d,error:null}}).then(ok,no)};return q};
  const ch={on:()=>ch,subscribe:()=>ch};
  window.supabase={createClient:(url,key,o)=>{if(o?.auth?.storageKey!=='domek-auth')throw new Error('storageKey musi być domek-auth');return{from,channel:()=>ch,auth:{
    getSession:async()=>({data:{session}}),signOut:async()=>{session=null;return{error:null}},
    signInWithPassword:async({email,password})=>password==='dobre-haslo'?(session={access_token:'x',user:{email}},{data:{session},error:null}):{data:{},error:{message:'Invalid login credentials'}}}}}};
}
const days=Array.from({length:7},(_,i)=>`2026-06-${10+i}`);
const WEATHER={current:{temperature_2m:21.4,apparent_temperature:20,weather_code:0,wind_speed_10m:3,is_day:1},
 daily:{time:days,weather_code:days.map(()=>0),temperature_2m_max:days.map(()=>23),temperature_2m_min:days.map(()=>12),precipitation_probability_max:days.map(()=>40)}};
const train=(dir,hm,to)=>({dir,t:`2026-06-10T${hm}:00`,to,from:'Jarocin',delay:0,cancelled:false,peron:'1',cat:'R',num:'77001'});
const TRAINS={now:'2026-06-10T10:00:00',live:true,deps:[train('poznan','10:40','Poznań Główny'),train('jarocin','11:05','Jarocin')],days:{}};

const MIME={'.html':'text/html','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(q,r)=>{const p=new URL(q.url,'http://x').pathname;
  try{const b=await readFile(new URL('.'+(p==='/'?'/index.html':p),ROOT));r.writeHead(200,{'content-type':MIME[extname(p)]||'text/html'});r.end(b)}catch{r.writeHead(404).end()}});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const URL0=`http://127.0.0.1:${server.address().port}/`;
const browser=await chromium.launch();

async function open([width,height],{member=true}={}){
  const ctx=await browser.newContext({viewport:{width,height},locale:'pl-PL',timezoneId:'Europe/Warsaw',serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(NOW));
  page.on('pageerror',e=>errors.push('błąd skryptu: '+e.message));
  page.on('console',m=>{if(['error','assert'].includes(m.type()))errors.push('konsola: '+m.text())});
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  await page.route(u=>!u.href.startsWith(URL0),route=>{const u=route.request().url(),json=x=>route.fulfill({json:x,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
    if(u.startsWith('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@'))return route.fulfill({contentType:'text/javascript',body:`(${fakeSupabase})(${JSON.stringify({docs:DOCS,member})})`});
    if(u.startsWith('https://fonts.googleapis.com/'))return route.fulfill({contentType:'text/css',body:''});
    if(u.startsWith('https://api.open-meteo.com/'))return json(WEATHER);
    if(u.endsWith('/functions/v1/domek-pociagi'))return json(TRAINS);
    errors.push('nieznany adres: '+u);return route.abort()});
  await page.goto(URL0);
  const login=async(name,pass)=>{await page.fill('#lEmail',name);await page.fill('#lPass',pass);await page.click('#lForm button[type=submit]')};
  return {page,errors,login,close:()=>ctx.close()};
}
const has=(page,sel,text)=>page.locator(sel).filter({hasText:text}).first().waitFor();
const gone=(page,sel,text)=>page.locator(sel).filter({hasText:text}).first().waitFor({state:'detached'});
const go=async(page,t)=>{await page.click(`.tabs a[data-t=${t}]`);await page.locator(`.tab[data-tab=${t}]`).waitFor()};

const tests={
  async 'zakładki i układ'({page}){
    const ref={};
    for(const [t,title] of Object.entries(TABS)){
      await go(page,t);
      assert.equal(await page.textContent('h1'),title);
      assert.equal(await page.locator('.tab:visible').count(),1,`${t}: widoczna ma być jedna zakładka`);
      const m=await page.evaluate(t=>{const r=e=>{const b=e.getBoundingClientRect();return [b.x,b.y].map(Math.round)};
        const card=[...document.querySelectorAll(`.tab[data-tab=${t}] section`)].find(e=>e.offsetParent);
        return {over:document.documentElement.scrollWidth-innerWidth,pos:{h1:r(document.querySelector('h1')),login:r(document.querySelector('#who')),menu:r(document.querySelector('.tabs')),karta:r(card)}}},t);
      assert.ok(m.over<=0,`${t}: strona szersza niż ekran o ${m.over} px`);
      for(const [k,p] of Object.entries(m.pos)){ref[k]??=p;assert.ok(Math.abs(p[0]-ref[k][0])<=1&&Math.abs(p[1]-ref[k][1])<=1,`${t}: ${k} w innym miejscu niż na Start (${p} zamiast ${ref[k]})`)}
    }
  },
  async 'start: wywóz, pogoda, pociągi'({page}){
    await has(page,'#hero','Szkło');await has(page,'#pogoda','21°');await has(page,'#pociagi','10:40');await has(page,'#upList','Dentysta');
    assert.ok(await page.waitForFunction(()=>document.querySelector('#scena img').naturalWidth>0),'brak obrazka domu');
    await page.fill('#qName','Chleb');await page.click('#qForm button');await go(page,'zakupy');await has(page,'#shopList','Chleb');
  },
  async 'zakupy: dodaj, odhacz, usuń'({page}){
    await go(page,'zakupy');await page.fill('#pName','Pomidory');await page.click('#pForm button');
    await has(page,'#shopList .grp','Owoce i warzywa');
    await page.locator('#shopList .row',{hasText:'Pomidory'}).locator('input[type=checkbox]').click();await has(page,'#shopList h3','Kupione (1)');
    await page.click('#clearDone');await gone(page,'#shopList .row','Pomidory');await has(page,'#shopList','Mleko');
  },
  async 'rachunki: suma, zapłata, cofnij, dodaj'({page}){
    const sum=x=>page.waitForFunction(x=>document.querySelector('#billSum').textContent.replace(/\s/g,' ')===x,x);
    await go(page,'rachunki');await sum('180,50 zł');
    await page.locator('#billList .brow',{hasText:'Prąd'}).locator('[data-pay]').click();await sum('60,00 zł');
    await page.click('#undo button');await sum('180,50 zł');
    await page.locator('#billList .brow',{hasText:'Internet'}).locator('[data-pay]').click();await has(page,'#billList','8 lipca'); // monthly bill moves on
    await page.click('#bOpen');await page.fill('#bName','Woda');await page.fill('#bAmt','40');await page.fill('#bDue','2026-06-20');await page.click('#bSave');await sum('220,50 zł');
  },
  async 'energia: suma, dodaj, nakładanie, usuń i cofnij'({page}){
    const sum=x=>page.waitForFunction(x=>document.querySelector('#enSum').textContent.replace(/\s/g,' ')===x,x),row=page.locator('#enList .enrow');
    await go(page,'energia');await sum('1510 kWh');await has(page,'#enCmp','51% więcej');
    await has(page,'#enTip','Marzec–kwiecień');await has(page,'#enTip','610 kWh');await page.click('[data-eng="0"]');await has(page,'#enTip','Styczeń–luty');await page.click('#enAll summary');
    await has(page,'#enList .enrow','10,0 kWh/dzień');
    await has(page,'#enZl','1661,00');await has(page,'#enCmp','1,10');await has(page,'#enSite','Do 30 kwietnia 2025 był prąd budowlany');
    await page.click('[data-eng="1"]');await page.click('[data-enu=zl]');await has(page,'#enTip','671 zł');await page.click('[data-enu=kwh]');
    await page.click('#enOpen');assert.equal(await page.inputValue('#enFrom'),'2026-04-30');
    await page.fill('#enTo','2026-05-31');await page.fill('#enKwh','310');await page.click('#enForm .pri');await has(page,'#enList .enrow','310 kWh');
    await page.click('#enOpen');await page.fill('#enFrom','2026-05-01');await page.fill('#enTo','2026-05-20');await page.fill('#enKwh','5');await page.click('#enForm .pri');
    assert.match(await page.evaluate(()=>document.querySelector('#enTo').validationMessage),/pokrywa/);assert.equal(await row.count(),4);await page.click('#enCancel');
    await row.first().locator('[data-endel]').click();await sum('1510 kWh');await page.click('#undo button');await has(page,'#enList .enrow','310 kWh');
  },
  async 'kalendarz: dodaj wydarzenie'({page}){
    await go(page,'kalendarz');await has(page,'#calTitle','Czerwiec 2026');
    await page.click('[data-cal="2026-06-12"]');await has(page,'#dayList','Dentysta');
    await page.click('#eAdd');await page.fill('#eTitle','Wycieczka');await page.fill('#eDate','2026-07-03');await page.click('#eForm button[type=submit]');
    await has(page,'#calTitle','Lipiec 2026');await has(page,'#dayList','Wycieczka');
  },
  async 'wywozy: nowy harmonogram'({page}){
    await go(page,'wywozy');await has(page,'#nextList','Szkło');await has(page,'#szWidget','21');
    await page.click('#presets [data-new=bio]');await page.selectOption('#sMode','dates');await page.fill('#sDates','18.06.2026');await page.click('#sForm button[type=submit]');
    await has(page,'#nextList','Bio');await has(page,'#nextList','za 8 dni');
  },
  async 'przepisy: składniki do zakupów'({page}){
    await go(page,'przepisy');await page.click('#recList summary');await page.click('[data-rshop]');
    await go(page,'zakupy');await has(page,'#shopList','2 szklanki mąki');await has(page,'#shopList','3 jajka');
  },
  async 'profil: zakładki i wylogowanie'({page}){
    await page.click('#who');await has(page,'#profil','Mój tydzień');
    await page.click('[data-ptab=powiad]');await page.locator('#pHour').waitFor();
    await page.click('[data-ptab=konto]');await page.click('#pOut');await page.locator('#login').waitFor();
  },
};

let bad=0,ok=0;const only=process.argv[2]||''; // optional: run only tests whose name contains this text
async function run(name,size,opt,fn){
  if(!name.includes(only))return;
  let s;try{s=await open(size,opt);await fn(s);assert.deepEqual(s.errors,[],'błędy na stronie');ok++}
  catch(e){bad++;console.log(`✗ ${name}\n    ${String(e.message).split('\n').slice(0,6).join('\n    ')}`+(s?.errors.length?`\n    ${s.errors.join('\n    ')}`:''))}
  finally{await s?.close()}
}
for(const [label,size] of Object.entries(SIZES))for(const [name,fn] of Object.entries(tests))
  await run(`${label}: ${name}`,size,{},async s=>{await s.login('Kamil','dobre-haslo');await s.page.locator('#who').waitFor();await fn(s)});
await run('logowanie: złe hasło',SIZES.telefon,{},async s=>{await s.login('Kamil','zle-haslo');await has(s.page,'#lMsg','zły login lub hasło')});
await run('logowanie: konto spoza Domku',SIZES.telefon,{member:false},async s=>{await s.login('obcy','dobre-haslo');await has(s.page,'#lMsg','nie ma jeszcze dostępu');assert.ok(!await s.page.locator('#who').isVisible())});
await browser.close();server.close();
console.log(bad?`Nie przeszło: ${bad}, przeszło: ${ok}`:`Wszystkie testy przeszły (${ok})`);
process.exit(bad?1:0);
