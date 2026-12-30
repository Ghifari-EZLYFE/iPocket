// iPocket: connects the app to your own Google Sheet backend (Apps Script).
(function(){
  window.__standalone=true;
  const CFG_K='ip_cfg',CACHE_K='ip_cache',Q_K='ip_queue';
  const load=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}};
  const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
  let cfg=load(CFG_K);
  async function gas(action,extra,c){c=c||cfg;const r=await fetch(c.url,{method:'POST',body:JSON.stringify(Object.assign({key:c.key,action},extra||{})),redirect:'follow'});const j=await r.json();if(j&&j.error)throw Object.assign(new Error(j.message||j.error),{code:j.error});return j}
  window.__gas=(a,e)=>gas(a,e);
  window.__ipCfg=()=>cfg;

  // ---------- local store + sync queue
  const BASE='data/users/me';
  const store=new Map();let fromCache=true,subs=[],queue=load(Q_K)||[],flushing=false,flushT=null,status='',statusFn=null;
  const cache=load(CACHE_K);if(cache&&Array.isArray(cache.docs))for(const d of cache.docs)store.set(d.path,d.data);
  const setStatus=s=>{status=s;try{statusFn&&statusFn(s)}catch(e){}};
  window.__ipStatus=f=>{statusFn=f;f(status)};
  function snapFor(path){const pre=path+'/',docs=[];for(const [k,v] of store)if(k.startsWith(pre)&&!k.slice(pre.length).includes('/'))docs.push({id:k.slice(pre.length),data:()=>JSON.parse(JSON.stringify(v))});return{docs,metadata:{fromCache}}}
  let notifyT=null,dirty=new Set(),dirtyAll=false;const par=p=>p.slice(0,p.lastIndexOf('/'));
  function notify(path){if(path)dirty.add(par(path));else dirtyAll=true;if(notifyT)return;notifyT=setTimeout(()=>{notifyT=null;const all=dirtyAll,d=dirty;dirty=new Set();dirtyAll=false;for(const s of subs){if(!all&&!d.has(s.path))continue;try{s.fn(snapFor(s.path))}catch(e){console.error(e)}}},0)}
  let cacheT=null;function persist(){clearTimeout(cacheT);cacheT=setTimeout(()=>save(CACHE_K,{at:Date.now(),docs:[...store].map(([path,data])=>({path,data}))}),400)}
  function apply(o){if(o.op==='delete')store.delete(o.path);else if(o.op==='update')store.set(o.path,Object.assign({},store.get(o.path)||{},o.data));else store.set(o.path,o.data)}
  let recent=[];function enqueue(o){recent.push({t:Date.now(),o});queue.push(o);save(Q_K,queue);apply(o);persist();notify(o.path);clearTimeout(flushT);flushT=setTimeout(flush,350)}
  // One op per path in a batch: the last value wins. (Two writes to the same new row in one batch make the script fail.)
  function squash(ops){const m=new Map();for(const o of ops){const p=m.get(o.path);m.delete(o.path);
    m.set(o.path,o.op==='update'&&p&&p.op!=='delete'?{op:p.op,path:o.path,data:Object.assign({},p.data,o.data)}:o.op==='update'&&p?{op:'set',path:o.path,data:o.data}:o)}return[...m.values()]}
  async function flush(){if(flushing||!queue.length||!cfg)return;flushing=true;const batch=queue.slice(0,150);
    try{await gas('write',{ops:squash(batch)});queue=queue.slice(batch.length);save(Q_K,queue);setStatus(queue.length?'Saving…':'')}
    catch(e){setStatus('Offline. Changes are kept on this phone and will save when you are back online.');setTimeout(flush,15000)}
    flushing=false;if(queue.length)setTimeout(flush,50)}
  addEventListener('online',flush);
  async function pull(){const t0=Date.now()-60000;try{const r=await gas('all');store.clear();for(const d of r.docs||[])store.set(d.path,d.data);for(const x of recent)if(x.t>=t0)apply(x.o);for(const o of queue)apply(o);fromCache=false;persist();notify();setStatus(queue.length?'Saving…':'');flush()}
    catch(e){setStatus(e.code==='bad_key'?'The secret key does not match your backend. Check it in Bring in more.':'Could not reach your Google Sheet. Showing what is saved on this phone.');fromCache=true;notify()}}
  window.__ipPull=pull;
  const db={collection:p=>({onSnapshot:(fn,err)=>{const s={path:p,fn};subs.push(s);setTimeout(()=>{try{fn(snapFor(p))}catch(e){}},0);return()=>{subs=subs.filter(x=>x!==s)}}}),
    doc:p=>({set:async v=>enqueue({op:'set',path:p,data:v}),update:async v=>enqueue({op:'update',path:p,data:v}),delete:async()=>enqueue({op:'delete',path:p})})};
  window.__ipStore=store;window.__ipEnqueueMany=ops=>{for(const o of ops){queue.push(o);apply(o)}save(Q_K,queue);persist();notify();flush()};
  window.__ipQueue=()=>queue.length;
  const user={id:async()=>'me',me:async()=>({name:'Ghifari'})};
  const mcp={fetchList:(q,max)=>gas('gmail_list',{q,max}),fetchGet:ids=>gas('gmail_get',{ids})};
  if(cfg&&cfg.url&&cfg.key){window.claude={use:async n=>n==='db'?db:n==='user'?user:n==='mcp'?mcp:null};setTimeout(pull,0)}

  // ---------- setup screen
  function setupUI(){
    const el=document.createElement('div');el.id='ipSetup';
    el.innerHTML='<div class="ips"><img src="icon-192.png" alt="" width="72" height="72" style="border-radius:18px"><h1>Welcome to iPocket</h1><p>Connect your own Google Sheet. Your money data lives there, in your Google account.</p>'+
      '<label for="ipUrl">Apps Script web app link</label><input id="ipUrl" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec">'+
      '<label for="ipKey">Secret key</label><input id="ipKey" autocomplete="off" placeholder="From the top of Code.gs">'+
      '<button type="button" class="go wide" id="ipGo">Connect</button><p class="ipm" id="ipMsg"></p></div>';
    document.body.appendChild(el);
    if(cfg){el.querySelector('#ipUrl').value=cfg.url||'';el.querySelector('#ipKey').value=cfg.key||''}
    el.querySelector('#ipGo').onclick=async()=>{const url=el.querySelector('#ipUrl').value.trim(),key=el.querySelector('#ipKey').value.trim(),m=el.querySelector('#ipMsg');
      if(!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)){m.textContent='That does not look like an Apps Script web app link. It starts with https://script.google.com/macros/s/';return}
      if(!key){m.textContent='Paste the secret key too.';return}
      m.textContent='Connecting…';
      try{const r=await gas('ping',{},{url,key});save(CFG_K,{url,key});m.textContent='Connected. Opening iPocket…';setTimeout(()=>location.reload(),500)}
      catch(e){m.textContent=e.code==='bad_key'?'The link works, but the secret key does not match Code.gs.':'Could not reach it. Check the link, and that the deployment is set to "Anyone".'}};
  }
  window.__ipSetup=setupUI;
  if(!(cfg&&cfg.url&&cfg.key))document.addEventListener('DOMContentLoaded',setupUI);

  // ---------- always run the newest version
  const chkVer=()=>{fetch('version.json?t='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(!j||!j.build||!window.__ipBuild||j.build===window.__ipBuild)return;
    const k='ip_reload_'+j.build;try{if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,'1')}catch(e){}
    location.replace(location.pathname+'?v='+j.build+location.hash)}).catch(()=>{})};
  // check on start and every time the app comes back to the front (iPhone keeps home-screen apps alive)
  addEventListener('load',chkVer);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')chkVer()});addEventListener('pageshow',e=>{if(e.persisted)chkVer()});
  // ---------- service worker
  if('serviceWorker' in navigator&&location.protocol==='https:')addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
