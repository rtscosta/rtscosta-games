/* GLOAM, playing with friends.
   Loaded only when somebody presses "Play with friends" or opens an invite link; solo play never touches this file.
   - Everybody signs in anonymously and can only write to their own place in the room (see database.rules.json).
   - The host's browser is the referee: it deals roles, checks every action and announces results.
   - On every screen the local player is Game.agents[0]. On the network players are known by slot, "0" to "7". */
(()=>{'use strict';
const {Game,Ship,Nav,Main,UI,Muster,Eject,Input,Snd,Cam,R,Settings,Profile,Store,Friends,X}=window.GLOAM;
const {$,$$,el,esc,clamp,lerp,rnd,pick,faceTo,mkAgent,makeTasks,updatePlayer,updatePet,gait,portrait,drawKeeper,COLORS,COS,PLAYER_LINES,MW,MH,T,R_BODY,pathLen}=X;

const MIN=4,MAX=8,TALK=60,VOTE=30,INTRO=4.6,KILL_START=15,KILL_AFTER=12,BELL=15,CHORES=7;
const SEND=200,DELAY=260,GRACE=20000,STALE=65000,LIFE=7200000,SPEED=172;
// random codes skip letters that look alike; people may type any they like
const ABC='ABCDEFGHJKMNPQRSTUVWXYZ23456789',CODE=/^[A-Z0-9]{6}$/,NAME=/^[A-Za-z0-9][A-Za-z0-9 _-]{0,11}$/;
const local=/^(localhost|127\.0\.0\.1)$/.test(location.hostname),EMU=local&&/[?&]emu=1(&|$)/.test(location.search);

// ---------- small helpers ----------
const secure=n=>{const b=new Uint32Array(1),lim=Math.floor(4294967296/n)*n;do crypto.getRandomValues(b);while(b[0]>=lim);return b[0]%n;};
const deal=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=secure(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
const newCode=()=>Array.from({length:6},()=>ABC[secure(ABC.length)]).join('');
const cleanName=s=>String(s||'').normalize('NFD').replace(/[^A-Za-z0-9 _-]/g,'').replace(/^[ _-]+/,'').slice(0,12).trim();
const int=(v,hi)=>Number.isInteger(v)&&v>=0&&v<=hi?v:0;
const cleanAp=a=>{a=a||{};const o={color:int(a.color,COLORS.length-1)};for(const k in COS)o[k]=int(a[k],COS[k].length-1);return o;};
const has=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);
const session={get(){try{return sessionStorage.getItem('gloam.room')||'';}catch(e){return'';}},set(v){try{v?sessionStorage.setItem('gloam.room',v):sessionStorage.removeItem('gloam.room');}catch(e){}}};
const quiet=p=>p&&p.catch?p.catch(()=>{}):p;

let fb=null,db=null,uid=null,offset=0,online=false;
let S=null;      // the room this browser is in
let ref=null;    // the referee, host only
const now=()=>Date.now()+offset;
const at=p=>fb.ref(db,`rooms/${S.code}${p?'/'+p:''}`);
const put=(p,v)=>fb.set(at(p),v);
const many=o=>{const q={};for(const k in o)q[`rooms/${S.code}/${k}`]=o[k];return fb.update(fb.ref(db),q);};

async function connect(){
  if(uid)return;
  fb=fb||await import('./lib/firebase-mp.js');
  const cfg=window.FIREBASE_CONFIG;if(!cfg)throw new Error('Missing Firebase config');
  if(!db){const app=fb.initializeApp(EMU?Object.assign({},cfg,{projectId:'demo-gloam',databaseURL:'https://demo-gloam-default-rtdb.firebaseio.com'}):cfg,'gloam');
    // one identity per tab, kept across a refresh, forgotten when the tab closes
    connect.auth=fb.initializeAuth(app,{persistence:fb.browserSessionPersistence});db=fb.getDatabase(app);
    if(EMU){fb.connectAuthEmulator(connect.auth,'http://127.0.0.1:9099',{disableWarnings:true});fb.connectDatabaseEmulator(db,'127.0.0.1',9000);}
    fb.onValue(fb.ref(db,'.info/serverTimeOffset'),s=>offset=s.val()||0);
    fb.onValue(fb.ref(db,'.info/connected'),s=>{const was=online;online=!!s.val();if(S&&online)hello();else if(S&&was)UI.toast('Connection lost. Trying to get back aboard...','alarm');});}
  await connect.auth.authStateReady();
  uid=(connect.auth.currentUser||(await fb.signInAnonymously(connect.auth)).user).uid;
}

// ---------- styles ----------
document.head.append(el('style','',`
#ui.s-mp,#ui.s-mplobby{background:rgba(7,13,21,.66)}
.mpf{display:grid;gap:10px}.mpf label{font-weight:700}.mpf input{width:100%;background:#0d1720;border:2px solid #3c5464;border-radius:8px;padding:.5em .7em;font-size:1.1rem;font-weight:700;user-select:text;-webkit-user-select:text}
.mpf .cd{position:static;display:block;font:700 1.5rem monospace;letter-spacing:.28em;text-transform:uppercase}.mpf .go{font-size:1.15rem}.mpor{display:flex;align-items:center;gap:12px;color:var(--mute);margin:6px 0}.mpor::before,.mpor::after{content:"";flex:1;height:2px;background:#2c4252}
.mperr{color:#ffb9ae;font-weight:700;min-height:1.45em;margin:0!important}
.mpcode{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;background:#0d1720;border-radius:12px;padding:12px 16px;margin-bottom:14px}.mpcode b{font:700 2rem monospace;letter-spacing:.2em;color:#ffd35a;user-select:text;-webkit-user-select:text}.mpcode span{flex:1 1 190px;font-size:.95rem;color:#d5dde0}
.mpp{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:9px;margin-bottom:14px}.mpp>div{display:grid;grid-template-columns:52px 1fr auto;align-items:center;gap:0 10px;background:#0f2230;border:2px solid #2c4252;border-radius:12px;padding:7px 9px;min-height:68px}.mpp img{width:52px;border-radius:9px;grid-row:1/3}.mpp b,.mpp em{grid-column:2}.mpp .free{grid-column:auto}.mpp b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;align-self:end}.mpp em{font-style:normal;font-size:.86rem;color:var(--mute);align-self:start}.mpp .rdyok{border-color:var(--sea)}.mpp .rdyok em{color:#8fe0b0}.mpp .off{opacity:.5}.mpp .free{place-content:center;display:grid;grid-template-columns:1fr;color:var(--mute);border-style:dashed;text-align:center}.mpp button{grid-row:1/3;grid-column:3;font-size:.8rem;padding:.3em .6em;background:#54241f}
.mpsw{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 14px}.mpsw button{width:36px;height:36px;padding:0;border-radius:50%;border:3px solid #0a1219}.mpsw [aria-pressed=true]{outline:3px solid #ffe08a}.mpsw button:disabled{opacity:.18}
.mpft{display:flex;gap:12px;align-items:center;justify-content:space-between;border-top:2px solid #2c4252;padding-top:14px}.mpft p{margin:0}.mpft .go{font:400 1.4rem Caprasimo,serif;white-space:nowrap}
.mpend{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}.mpend span{display:flex;align-items:center;gap:7px;background:#14202c;border-radius:10px;padding:4px 11px 4px 5px;font-weight:700}.mpend img{width:34px;border-radius:7px}.mpend .g{background:#4a1f63;color:#f0cdff}
@media(max-width:820px){.mpft{flex-direction:column;align-items:stretch;position:sticky;bottom:-16px;margin-bottom:-16px;padding-bottom:16px;background:var(--deep)}.mpp .free{min-height:40px}.mpp .free:nth-child(n+6){display:none}.mpcode b{font-size:1.5rem}}`));

// ---------- first screen: make a room or join one ----------
function home(code,err){
  const c=CODE.test(code||'')?code:'';
  UI.show('mp',`<div class="sheet slim"><header><h2>Play with friends</h2>${UI.back()}</header><form class="mpf" autocomplete="off">
    <label for="mpn">Nickname</label><input id="mpn" maxlength="12" spellcheck="false" value="${esc(cleanName(Profile.name))}" placeholder="Letters and numbers">
    ${c?'':`<button type="button" class="go" id="mpc">Create room</button><div class="mpor">or</div>`}
    <label for="mpr">Room code</label><input id="mpr" class="cd" maxlength="6" spellcheck="false" autocapitalize="characters" value="${c}" placeholder="------">
    <button type="submit" id="mpj" class="${c?'go':''}">Join room</button><p class="mperr" role="alert">${esc(err||'')}</p>
    ${c?'<button type="button" id="mpc">Create a new room instead</button>':''}<p class="hint">4 to 8 players. Roles are dealt at random.</p></form></div>`);
  const nick=()=>{const n=cleanName($('#mpn').value);if(!NAME.test(n)){tell('Type a nickname first. Letters and numbers only.');return'';}$('#mpn').value=n;Profile.name=n;Store.set('profile',Profile);return n;};
  $('#mpc').onclick=()=>{const n=nick();if(n)choose(n,c);};
  $('.mpf').onsubmit=e=>{e.preventDefault();const k=$('#mpr').value.trim().toUpperCase();if(!CODE.test(k))return tell('A room code has 6 letters or numbers.');const n=nick();if(n)attempt(()=>join(k,n));};
  $('#mpr').oninput=tidy;
  UI.bindBack(()=>UI.menu());
}
const tell=s=>{const p=$('.mperr');if(p)p.textContent=s;},tidy=e=>{e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'');};
async function attempt(fn){const busy=b=>$$('.mpf button').forEach(q=>q.disabled=b);tell('Connecting...');busy(true);
  try{await connect();await fn();}catch(e){if(!e.friendly)console.error(e);tell(e.friendly||'Could not reach the server. Check your connection and try again.');busy(false);}}
// second step for the host: keep the random code or type one
function choose(name,invited){
  UI.show('mp',`<div class="sheet slim"><header><h2>Create a room</h2>${UI.back()}</header><form class="mpf" autocomplete="off">
    <label for="mpk">Room code</label><input id="mpk" class="cd" maxlength="6" spellcheck="false" autocapitalize="characters" value="${newCode()}">
    <button type="button" id="mprand">Random code</button><p class="hint">Keep this code or type your own: 6 letters or numbers. Random codes are harder for strangers to guess.</p>
    <button type="submit" class="go" id="mpo">Create room</button><p class="mperr" role="alert"></p></form></div>`);
  const k=$('#mpk');k.oninput=e=>{tidy(e);tell('');};$('#mprand').onclick=()=>{k.value=newCode();tell('');};
  $('.mpf').onsubmit=e=>{e.preventDefault();const code=k.value.trim().toUpperCase();if(!CODE.test(code))return tell('A room code needs exactly 6 letters or numbers.');attempt(()=>create(name,code));};
  UI.bindBack(()=>home(invited));
}
const oops=s=>Object.assign(new Error(s),{friendly:s});
const myPlayer=(slot,name)=>({slot:String(slot),name,ap:cleanAp(Profile),ready:false,on:true});

async function create(name,code){
  const taken=()=>oops(`Room ${code} already exists. Type another code or use a random one.`),look=async()=>(await fb.get(fb.ref(db,`rooms/${code}/meta`))).val();
  const old=(await fb.get(fb.ref(db,'owners/'+uid))).val();
  if(old)await quiet(fb.remove(fb.ref(db,'rooms/'+old)));
  const there=await look();
  // a room nobody is running any more gives its code back
  if(there){if(now()>there.created+LIFE||(there.off&&now()-there.off>STALE))await quiet(fb.remove(fb.ref(db,'rooms/'+code)));else throw taken();}
  try{await fb.update(fb.ref(db),{[`owners/${uid}`]:code,[`rooms/${code}/meta`]:{host:uid,created:fb.serverTimestamp(),open:true},[`rooms/${code}/slots/0`]:uid,[`rooms/${code}/players/${uid}`]:Object.assign(myPlayer(0,name),{ready:true}),[`rooms/${code}/state`]:{phase:'lobby',match:0,mn:0}});}
  catch(e){if(await look())throw taken();throw e;} // somebody else was quicker
  enter(code,true,false);
}
async function join(code,name){
  for(let n=0;n<4;n++){
    const meta=(await fb.get(fb.ref(db,`rooms/${code}/meta`))).val();
    if(!meta||now()>meta.created+LIFE)throw oops('There is no open room with that code.');
    const slots=(await fb.get(fb.ref(db,`rooms/${code}/slots`))).val()||{},mine=Object.keys(slots).find(k=>slots[k]===uid);
    if(mine!==undefined){if(meta.host===uid){await quiet(fb.remove(fb.ref(db,'rooms/'+code)));throw oops('The room closed because its host left the page.');}return enter(code,false,true);}
    if(!meta.open)throw oops('That match has already started. Ask the host to go back to the lobby.');
    let slot=-1;for(let i=0;i<MAX;i++)if(!has(slots,String(i))){slot=i;break;}
    if(slot<0)throw oops('That room is full.');
    try{await fb.update(fb.ref(db),{[`rooms/${code}/slots/${slot}`]:uid,[`rooms/${code}/players/${uid}`]:myPlayer(slot,name)});return enter(code,false,false);}
    catch(e){if(n===3)throw oops('You can’t join that room.');await new Promise(r=>setTimeout(r,150+rnd(250)));}
  }
}

// ---------- being in a room ----------
function enter(code,host,resumed){
  S={code,host,resumed,meta:null,players:{},state:null,role:null,out:{},offs:[],seenMe:false,warned:false,built:0,gone:{},known:{},ghost:false,meetN:-1,sub:'',pend:{},snuffs:{},sendT:0,last:'',lastSent:0,beat:0,aboard:0};
  session.set(code);Friends.code=code;history.replaceState(null,'',location.pathname+location.search+'#room='+code);
  install();if(host)ref=referee();
  const s=S,live=fn=>v=>{if(S===s)fn(v);},bad=()=>setTimeout(()=>{if(S===s)closed(now()>(s.meta?s.meta.created+LIFE-2000:Infinity)?'This room is two hours old, so it has closed.':s.meta&&s.meta.off?'The host left, so the room has closed.':'You are no longer in that room. It closed, or the host removed you.');},200);
  const on=(kind,p,fn)=>s.offs.push(fb[kind](at(p),live(fn),bad));
  on('onValue','meta',q=>{s.meta=q.val();if(!s.meta)closed('The host closed the room.');});
  on('onValue','players',q=>{s.players=q.val()||{};if(has(s.players,uid))s.seenMe=true;else if(s.seenMe)return closed('You were removed from the room.');colourClash();if(ref)ref.roster();lobby();if(Game.state==='end')endFoot();});
  on('onValue','role/'+uid,q=>{s.role=q.val();sync();chores();});
  on('onValue','out',q=>{s.out=q.val()||{};setTimeout(()=>{if(S===s)losses();},90);});
  on('onValue','state',q=>{if(!q.val())return;s.state=q.val();sync();});
  const inbox=q=>{const d=q.val();if(!s.state&&!s.role||!d)return;letter(d);};on('onChildAdded','inbox/'+uid,inbox);
  const pos=q=>moved(q.key,q.val(),false);on('onChildAdded','pos',pos);on('onChildChanged','pos',pos);
  const talk=q=>heard(q.key,q.val());on('onChildAdded','talk',talk);on('onChildChanged','talk',talk);
  if(host){const act=q=>{if(q.key!==uid)ref.act(q.key,q.val());};on('onChildAdded','act',act);on('onChildChanged','act',act);on('onValue','vote',q=>ref.votes(q.val()||{}));}
  s.timer=setInterval(()=>{if(S===s)heartbeat();},1000);hello();lobby();
}
// tell the server we are here, and what to do if we vanish
function hello(){const s=S;if(!s)return;
  if(s.host){quiet(fb.onDisconnect(at('meta/off')).cancel());quiet(put('meta/off',null));quiet(fb.onDisconnect(at('meta/off')).set(fb.serverTimestamp()));}
  quiet(fb.onDisconnect(at(`players/${uid}/on`)).set(false));quiet(put(`players/${uid}/on`,true));}
function heartbeat(){const s=S,m=s.meta;if(!m)return;
  if(now()>m.created+LIFE){if(s.host)quiet(fb.remove(at('')));return closed('This room is two hours old, so it has closed.');}
  if(!s.warned&&now()>m.created+LIFE-600000){s.warned=true;UI.toast('This room closes in 10 minutes.','alarm');}
  if(!s.host&&m.off){const gone=now()-m.off;if(gone>GRACE){quiet(fb.remove(at('')));return closed('The host left, so the room has closed.');}if(gone>2000)UI.toast(`The host lost connection. Waiting ${Math.ceil((GRACE-gone)/1000)}s.`,'alarm');}
}
function drop(){const s=S;if(!s)return;const marks=['meta/off',`players/${uid}/on`].map(at);S=null;clearInterval(s.timer);for(const f of[...s.offs,...(s.ghostOffs||[])])try{f();}catch(e){}if(ref){ref.stop();ref=null;}
  for(const m of marks)quiet(fb.onDisconnect(m).cancel());
  Game.state='boot';session.set('');Friends.code='';history.replaceState(null,'',location.pathname+(EMU?'?friends=1&emu=1':'?friends=1'));uninstall();Game.paused=false;}
function leave(){const s=S;if(!s)return;s.leaving=true;
  if(s.host)quiet(fb.update(fb.ref(db),{[`rooms/${s.code}`]:null}).then(()=>fb.remove(fb.ref(db,'owners/'+uid))));
  else if(s.players[uid])quiet(many({[`slots/${s.players[uid].slot}`]:null,[`players/${uid}`]:null}));
  drop();UI.wipe(()=>Main.toMenu());}
function closed(why){if(!S||S.leaving)return;drop();Main.toMenu();home('',why);}

// ---------- lobby ----------
const roster=()=>Object.entries(S.players).map(([u,p])=>({u,slot:String(p.slot),name:NAME.test(p.name)?p.name:'Player',ap:cleanAp(p.ap),ready:!!p.ready,on:p.on!==false})).sort((a,b)=>a.slot-b.slot);
// two people in the same coat: the later arrival changes
function colourClash(){const L=roster(),me=L.find(p=>p.u===uid);if(!me||!S.state||S.state.phase!=='lobby')return;if(L.some(p=>p.u!==uid&&p.ap.color===me.ap.color&&+p.slot<+me.slot)){const free=COLORS.map((_,i)=>i).filter(i=>!L.some(p=>p.ap.color===i));quiet(put(`players/${uid}/ap/color`,pick(free)));}}
function lobby(){
  const s=S;if(!s||!s.state||s.state.phase!=='lobby'||UI.screen==='mpask')return;
  if(UI.screen!=='mplobby'){
    UI.show('mplobby',`<div class="sheet wide"><header><h2>Your room</h2><button id="mpl" data-back="1">${s.host?'Close room':'Leave room'}</button></header>
      <div class="mpcode"><b>${s.code}</b><span>Friends can open the invite link, or type this code.</span><button id="mpi" class="go">Copy invite link</button></div>
      <div class="mpp"></div><h3>Your color</h3><div class="mpsw"></div><div class="mpft"><p></p><button class="go" id="mpg"></button></div></div>`);
    $('#mpl').onclick=leave;$('#mpi').onclick=()=>invite();
    $('#mpg').onclick=()=>{if(s.host)ref.begin();else{const me=s.players[uid];if(me)quiet(put(`players/${uid}/ready`,!me.ready));}};}
  const L=roster(),me=L.find(p=>p.u===uid);if(!me)return;
  const box=$('.mpp');box.innerHTML='';
  for(const p of L){const d=el('div',(p.ready?'rdyok':'')+(p.on?'':' off'),`<img src="${portrait(p.ap,false)}" alt=""><b>${esc(p.name)}${p.u===uid?' (you)':''}</b><em>${!p.on?'Reconnecting':s.meta&&p.u===s.meta.host?'Host':p.ready?'Ready':'Getting ready'}</em>`);
    if(s.host&&p.u!==uid){const k=el('button','','Remove');k.onclick=()=>ref.kick(p.u,true);d.append(k);}box.append(d);}
  for(let i=L.length;i<MAX;i++)box.append(el('div','free',i<MIN?'Waiting for a player':'Open seat'));
  const sw=$('.mpsw');sw.innerHTML='';COLORS.forEach((c,i)=>{const b=el('button');b.style.background=c[1];b.title=c[0];b.setAttribute('aria-label',c[0]);b.setAttribute('aria-pressed',String(me.ap.color===i));b.disabled=L.some(p=>p.u!==uid&&p.ap.color===i);b.onclick=()=>{Profile.color=i;Store.set('profile',Profile);quiet(put(`players/${uid}/ap/color`,i));};sw.append(b);});
  const g=$('#mpg'),n=L.filter(p=>p.on).length,wait=L.filter(p=>!p.ready&&p.u!==uid).length,note=$('.mpft p');
  if(s.host){g.textContent='Start match';g.disabled=n<MIN||wait>0;note.textContent=n<MIN?`You need at least ${MIN} players. ${MIN-n} more to go.`:wait?`Waiting for ${wait} ${wait===1?'player':'players'} to be ready.`:`Everyone is ready. ${n>=7?'Two of you':'One of you'} will be the Gloam.`;}
  else{g.disabled=false;g.textContent=me.ready?'Not ready':'Ready';note.textContent=me.ready?'Waiting for the host to start.':'Press Ready when you are set.';}
}
async function invite(){const u=`${location.origin}${location.pathname}${EMU?'?emu=1':''}#room=${S.code}`;try{await navigator.clipboard.writeText(u);UI.toast('Invite link copied.','ok');}catch(e){window.prompt('Copy this link:',u);}}

// ---------- following the referee ----------
const bySlot=s=>Game.agents.find(a=>a.slot===String(s))||null,byUid=u=>Game.agents.find(a=>a.uid===u)||null;
function sync(){const s=S,st=s&&s.state;if(!st)return;
  if(st.phase==='lobby'){s.resumed=false;colourClash();if(s.built||UI.screen!=='mplobby'){if(s.built){s.built=0;quietGhost();UI.close();UI.musterClose();UI.introT=0;Game.mp=null;Snd.ambience(false);Snd.music('menu');Main.attract();UI.hide();}lobby();}return;}
  if(s.built!==st.match){if(!s.role||s.role.n!==st.match||!build())return;}
  Game.tasksTotal=st.total||0;Game.tasksDone=st.done||0;
  if(st.phase==='meet')meeting();
  else if(st.phase==='play'){if(Game.state!=='play')resumePlay();}
  else if(st.phase==='end'&&Game.state!=='end')finish();
}
function seats(list){const f=Ship.furn.find(f=>f.k==='muster'),cx=f.x+f.w/2,cy=f.y+f.h/2,o={};list.forEach((s,i)=>{const g=i/list.length*Math.PI*2+Math.PI/2,p=Ship.freeNear(cx+Math.cos(g)*118,cy+Math.sin(g)*84);o[s]={x:Math.round(p.x),y:Math.round(p.y),d:Math.abs(Math.cos(g))>.7?(Math.cos(g)>0?'l':'r'):(Math.sin(g)>0?'u':'d')};});return o;}
function seatAll(){const L=Game.agents.filter(a=>a.alive||!S.known[a.id]).map(a=>a.slot).sort(),p=seats(L);for(const a of Game.agents){const q=p[a.slot]||p[L[0]];a.x=q.x;a.y=q.y;a.dir=q.d;a.vx=a.vy=0;a.buf=[];a.work=null;a.watch=0;a.pet.init=false;}Cam.snap=true;}
function build(){const s=S,st=s.state,cast=st.cast||{},mine=Object.keys(cast).find(k=>cast[k]&&cast[k].u===uid);if(mine===undefined)return false;
  quietGhost();UI.close();UI.musterClose();UI.hide();UI.introT=0;Input.clear();
  Game.newMatch('classic',true);const G=Game;
  const mk=(k,i)=>{const c=cast[k],a=mkAgent(i,cleanAp(c.ap),NAME.test(c.n)?c.n:'Player '+(+k+1),null);a.slot=String(k);a.uid=String(c.u);a.role='crew';a.kind='keeper';a.buf=[];return a;};
  const keys=[mine,...Object.keys(cast).filter(k=>k!==mine&&/^[0-7]$/.test(k)).sort()];G.agents=keys.map(mk);
  const me=G.me;me.player=true;me.reads={};
  if(s.role.r==='g'){me.role='gloam';me.kind='gloam';for(const k in s.role.m||{}){const a=bySlot(k);if(a&&a!==me){a.role='gloam';a.kind='gloam';me.reads[a.id]='gloam';}}me.tasks=makeTasks(6);}
  G.attract=false;G.mp={aboard:()=>s.ghost?`Ghost. ${G.agents.filter(a=>a.alive).length} still alive`:`${s.aboard} aboard`};
  G.state='play';G.paused=false;G.killCd=KILL_START;G.sabCd=1e9;G.bellCd=99;G.sandbox={nocd:false,blind:false,debug:false};
  s.built=st.match;s.builtAt=performance.now();s.gone={};s.known={};s.snuffs={};s.pend={};s.meetN=-1;s.sub='';s.gl=st.gl||1;s.aboard=keys.length;s.last='';s.was=me.role;
  if(st.phase==='play'||st.phase==='meet')s.meetN=st.phase==='meet'?-1:st.mn;
  seatAll();losses(true);chores();UI.dirty=true;const sand=$('.sand');if(sand)sand.innerHTML='';
  Snd.music('calm');Snd.ambience(true);
  if(!s.resumed&&st.phase==='play'){UI.intro();const m=G.agents.filter(a=>a!==me&&a.role==='gloam').map(a=>a.name);if(m.length)UI.toast(`${m.join(' and ')} is a Gloam too.`,'alarm');}
  // everybody says they are ready again next time
  if(!s.host&&s.players[uid]&&s.players[uid].ready)quiet(put(`players/${uid}/ready`,false));
  s.resumed=false;return true;}
function chores(){const s=S;if(!s||!s.role||s.built!==s.role.n||s.role.r==='g'||s.ghost)return;const q=s.role.q||{};Game.me.tasks=Object.keys(q).map(Number).sort((a,b)=>a-b).filter(i=>Ship.stations[q[i].s]).map(i=>({st:q[i].s,i,done:!!q[i].d||has(s.pend,i)}));for(const i in s.pend)if(!q[i]||q[i].d)delete s.pend[i];UI.dirty=true;}
function closeMenu(){if(Game.paused||UI.screen){Game.paused=false;UI.hide();}UI.introT=0;}
function resumePlay(){const s=S,G=Game;closeMenu();UI.close();UI.musterClose();G.bodies=[];G.deaths=[];G.anim=null;G.fx=[];G.state='play';G.killCd=KILL_AFTER;s.meetN=s.state.mn;s.last='';s.sub='';losses(true);for(const a of G.agents)if(!a.alive)s.known[a.id]=true;if(!G.me.alive&&!s.ghost)ghostUp();seatAll();Snd.music('calm');Snd.ambience(true);UI.dirty=true;}

// who has lost their light, and how
function losses(quick){const s=S;if(!s||!s.state||s.built!==s.state.match)return;const G=Game;
  for(const u in s.out){const o=s.out[u];if(!o||o.n!==s.built||s.gone[u])continue;const a=byUid(u);if(!a)continue;s.gone[u]=true;
    if(o.w==='s'){a.x=o.x;a.y=o.y;a.vx=a.vy=0;const by=s.snuffs[a.slot];a.alive=false;
      if(o.m!==s.state.mn||s.state.phase!=='play'){if(a.player&&s.state.phase==='play')ghostUp();continue;}
      const body={id:a.id,x:o.x,y:o.y,reg:Ship.regionAt(o.x,o.y),age:0,ap:a.ap,t:G.t};
      if(by&&!quick)snuff(a,by,body);else{G.bodies.push(body);if(a.player)ghostUp();}}
    else{a.alive=false;if(o.w==='l'){s.known[a.id]=true;s.aboard--;UI.toast(`${a.name} left the ship.`);}}}
}
function snuff(v,by,body){const G=Game,mine=v.player||by.player,A={k:'snuff',t:0,dur:.95,v,by,x:v.x,y:v.y,body};
  if(mine){if(G.anim)G.bodies.push(G.anim.body);G.anim=A;UI.close();}else G.deaths.push(A);by.dir=faceTo(by,v);
  if(by.player){G.killCd=G.cfg.kill;G.stats.kills++;G.me.vx=G.me.vy=0;}if(v.player){closeMenu();G.slayer=by;}
  Snd.play('snuff',mine?1:.7);if(mine)Cam.shake=Settings.shake?7:0;for(let i=0;i<22;i++)G.fx.push({k:'smoke',x:v.x,y:v.y-30,vx:rnd(-50,50),vy:rnd(-70,10),t:0,d:rnd(.5,1.3),s:rnd(4,11),c:i%3?'#2b1740':COLORS[v.ap.color][1]});UI.dirty=true;}
// private news from the referee
function letter(d){const s=S;if(!s.state||d.n!==(s.role?s.role.n:s.state.match))return;
  if(d.k==='snuff'){const go=()=>{const by=bySlot(d.by);if(by)s.snuffs[d.v]=by;};if(s.built===d.n)go();}
  else if(d.k==='snap'&&s.built===d.n&&performance.now()-s.builtAt>1000&&Game.state==='play'&&Game.me.alive){Game.me.x=d.x;Game.me.y=d.y;Game.me.vx=Game.me.vy=0;}}

// ---------- ghosts ----------
function ghostUp(){const s=S,G=Game,me=G.me;if(s.ghost)return;s.ghost=true;me.alive=false;me.ghost=true;me.role='crew';me.kind='keeper';me.tasks=[];me.work=null;UI.close();UI.dirty=true;s.last='';
  const code=s.code,f=q=>{if(S===s)moved(q.key,q.val(),true);};s.ghostOffs=[fb.onChildAdded(at('ghost'),f,()=>{}),fb.onChildChanged(at('ghost'),f,()=>{})];
  UI.toast('Your light is out. You are a ghost now: walk anywhere, even through walls.','alarm');}
function quietGhost(){const s=S;if(s.ghostOffs)for(const f of s.ghostOffs)f();s.ghostOffs=null;s.ghost=false;}
function ghostMove(a,dt){const ax=Game.paused?{x:0,y:0}:Input.axis(),k=1-Math.exp(-dt*9);a.vx+=(ax.x*SPEED*1.35-a.vx)*k;a.vy+=(ax.y*SPEED*1.35-a.vy)*k;a.x=clamp(a.x+a.vx*dt,20,MW*T-20);a.y=clamp(a.y+a.vy*dt,40,MH*T-10);face(a);}
function face(a){if(Math.hypot(a.vx,a.vy)>12)a.dir=Math.abs(a.vx)>Math.abs(a.vy)*.85?(a.vx>0?'r':'l'):(a.vy>0?'d':'u');}

// ---------- movement over the network ----------
function moved(u,p,ghost){const s=S;if(u===uid||!p||!s.built)return;const a=byUid(u);if(!a||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
  if(ghost){if(a.alive)return;a.ghost=true;}else{if(ref)ref.pos(u,p);if(!a.alive)return;}
  a.buf.push({x:p.x,y:p.y,d:String(p.d),t:performance.now()});if(a.buf.length>12)a.buf.shift();}
function remote(a,dt){const b=a.buf,t=performance.now()-DELAY;while(b.length>1&&b[1].t<=t)b.shift();if(!b.length)return;
  const p=b[0],q=b[1];let x=p.x,y=p.y;if(q&&t>p.t){const from=Math.max(p.t,q.t-SEND*1.5),k=clamp((t-from)/Math.max(1,q.t-from),0,1);x=lerp(p.x,q.x,k);y=lerp(p.y,q.y,k);}else if(t<p.t)return;
  const ox=a.x,oy=a.y,d=Math.hypot(x-ox,y-oy);if(d>400){a.x=x;a.y=y;a.vx=a.vy=0;a.pet.init=false;}else{const k=1-Math.exp(-dt*22);a.x+=(x-a.x)*k;a.y+=(y-a.y)*k;a.vx=(a.x-ox)/dt;a.vy=(a.y-oy)/dt;}
  const still=Math.hypot(a.vx,a.vy)<12,c=p.d;if(a.ghost){face(a);}else gait(a,Math.hypot(a.x-ox,a.y-oy),dt,false);
  a.work=still&&c==='w'?{}:null;a.watch=still&&c==='c'?1:0;if(still)a.dir=/^[udlr]$/.test(c)?c:'u';}
function report(dt){const s=S,me=Game.me;if(Game.state!=='play'||UI.introT>0||!online)return;const t=performance.now();if(t-s.lastSent<SEND)return;
  const d=UI.modal==='task'?'w':UI.modal==='cams'?'c':me.dir,x=Math.round(me.x),y=Math.round(me.y),key=x+','+y+d;if(key===s.last&&t-s.lastSent<3000)return;
  s.last=key;s.lastSent=t;if(ref&&!s.ghost)ref.pos(uid,{x,y});quiet(put(`${s.ghost?'ghost':'pos'}/${uid}`,{x,y,d,t:fb.serverTimestamp()}));}

// ---------- asking the referee ----------
function ask(k,a){const s=S,d={k,n:s.built,t:fb.serverTimestamp()};if(a!==undefined)d.a=a;if(ref)ref.act(uid,{k,a,n:s.built});else quiet(put('act/'+uid,d));}
// a finished chore counts once the referee says so; ask again if the message was lost
function nagChores(dt){const s=S;s.nag=(s.nag||0)-dt;if(s.nag>0)return;s.nag=1.2;for(const i in s.pend){if(s.pend[i]++>6){delete s.pend[i];chores();UI.toast('That chore did not register. Try it again.');}else ask('chore',+i);break;}}

function update(dt){const G=Game,s=S;if(!s||!s.built){own.Game.update.call(G,dt);return;}
  if(G.state==='muster'){muster(dt);return;}if(G.state==='eject'){Eject.update(dt);return;}if(G.state!=='play')return;
  const me=G.me;G.t+=dt;G.stats.time+=dt;if(!G.anim&&!(UI.introT>0))G.killCd=Math.max(0,G.killCd-dt);G.bellCd=Math.max(0,((s.state.bell||0)-now())/1000);
  if(G.anim){const A=G.anim;A.t+=dt;if(A.t>=A.dur){G.anim=null;G.bodies.push(A.body);if(A.v.player)ghostUp();}}
  for(let i=G.deaths.length-1;i>=0;i--){const A=G.deaths[i];A.t+=dt;if(A.t>=A.dur){G.deaths.splice(i,1);G.bodies.push(A.body);}}
  if(s.ghost)ghostMove(me,dt);else if(me.alive){if(UI.introT>0||G.paused){me.vx=me.vy=0;me.mv=0;}else updatePlayer(me,dt);}
  for(const a of G.agents){if(!a.player&&(a.alive||a.ghost))remote(a,dt);if(a.alive||a.ghost){a.reg=Ship.regionAt(a.x,a.y);updatePet(a,dt);if(a.player&&a.reg>=0&&(!a.hist.length||a.hist[a.hist.length-1].reg!==a.reg)){a.hist.push({t:G.t,reg:a.reg});if(a.hist.length>24)a.hist.shift();}}}
  for(const b of G.bodies)b.age+=dt;for(let i=G.fx.length-1;i>=0;i--){const f=G.fx[i];f.t+=dt;f.x+=(f.vx||0)*dt;f.y+=(f.vy||0)*dt;if(f.t>f.d)G.fx.splice(i,1);}
  nagChores(dt);report(dt);}

// ---------- muster ----------
const L2=(...a)=>a;
const SAY={ // k: lines(target name, room, victim)
  alibi:(n,r)=>L2(`I was doing chores in the ${r}.`,`${r}. Working through my list.`,`I was in the ${r} the whole time.`),
  near:(n,r)=>L2(`I saw ${n} near the ${r}. Something seemed off.`),vent:n=>L2(`I saw ${n} climb into a hatch. I know what I saw.`),
  kill:(n,r,v)=>L2(`It's ${n}. I watched them put out ${v}'s light.`),follow:n=>L2(`${n} has been following me around.`),gut:n=>L2(`It's ${n}. They've been acting strange all night.`),
  vouch:n=>L2(`${n} is fine. I was with them.`),askWho:n=>L2(`${n}, where were you?`),deny:()=>L2('I was nowhere near there.','It wasn’t me. I was on the other side of the ship.','You’ve got the wrong lantern.'),
  counter:n=>L2(`That makes no sense, ${n}.`),doubt:()=>L2('None of this makes any sense. Where’s the proof?'),agree:n=>L2(`I agree. ${n} is worrying me too.`),disagree:n=>L2(`I disagree. It isn't ${n}.`),
  askReporter:(n,r,v,b)=>L2(b?'Who reported the body?':'Who rang the bell?'),askLast:(n,r,v)=>L2(`Who was with ${v} last?`),skip:()=>L2('I think we should skip. We’d only be guessing.')};
const NEEDS=['near','vent','kill','follow','gut','vouch','askWho','counter','agree','disagree'],ACC=['near','vent','kill','follow','gut','counter','agree'];
function line(k,t,reg,i){if(!has(SAY,k)||(NEEDS.includes(k)&&!t))return null;const L=SAY[k](t?t.name:'',Ship.regions[reg]?Ship.rname(reg):'dark',Muster.victim?Muster.victim.name:'them',!!Muster.body);return L[int(i,L.length-1)];}
function speak(a,k,t,reg,i){const M=Muster,s=line(k,t,reg,i);if(!s)return;const x={k,target:t?t.id:undefined};M.speaker=a.id;M.speakT=1.8;if(ACC.includes(k)&&t)M.lastAcc={by:a.id,target:t.id,k};Snd.play('talk');UI.musterLine(a,s,x);if(t&&t.player&&!a.player&&t.alive){if(k==='askWho')UI.musterPrompt('where',a);else if(ACC.includes(k))UI.musterPrompt(k,a);}}
function heard(u,d){const s=S;if(u===uid||!d||!s.state||d.m!==s.state.mn||s.meetN!==d.m||Game.state!=='muster')return;const a=byUid(u);if(!a||!a.alive)return;speak(a,String(d.k),d.s===undefined?null:bySlot(d.s),d.r,d.i);}
function say(k,o={}){const M=Muster,me=Game.me,A=M.lastAcc;if(M.phase!=='talk'||M.talkCd>0||!me.alive)return false;let t=o.target!==undefined?Game.agents[o.target]:null,reg=o.reg;
  if(k==='nonsense'){if(A&&A.target===0){k='counter';t=Game.agents[A.by];}else k='doubt';}
  else if(k==='agree'){if(!A||A.target===0)return false;t=Game.agents[A.target];}
  else if(k==='disagree'){if(!A)return false;if(A.target===0)k='deny';else t=Game.agents[A.target];}
  if(!has(SAY,k))return false;const n=SAY[k]('','','',false).length,i=Math.floor(rnd(n));M.talkCd=1.6;speak(me,k,t,reg,i);
  const d={k,m:S.state.mn,i,t:fb.serverTimestamp()};if(t)d.s=t.slot;if(Number.isInteger(reg)&&reg>=0)d.r=reg;quiet(put('talk/'+uid,d));return true;}
function meeting(){const s=S,G=Game,M=Muster,m=s.state.meet;if(!m)return;
  if(s.meetN!==s.state.mn||(G.state!=='muster'&&G.state!=='eject')){s.meetN=s.state.mn;s.sub='';losses(true);closeMenu();UI.close();Input.clear();
    G.state='muster';G.stats.meetings++;G.anim=null;G.deaths=[];if(!G.me.alive&&!s.ghost)ghostUp();
    for(const a of G.agents){a.vx=a.vy=0;a.work=null;a.watch=0;if(!a.alive&&!s.known[a.id]){s.known[a.id]=true;s.aboard--;}}
    M.kind=m.kind;M.rep=bySlot(m.by)||G.me;M.victim=m.body!==undefined?bySlot(m.body):null;M.body=M.victim?{id:M.victim.id,reg:int(m.reg,40),age:0}:null;if(!M.body)M.kind='bell';
    Object.assign(M,{phase:'gather',t:2,newDead:[],log:[],q:[],lastAcc:null,votes:{},talkCd:0,speaker:-1,speakT:0,casts:[],result:null,el:0,order:[],rev:0});
    Snd.ambience(false);Snd.play(M.body?'found':'bell');Snd.music('muster');UI.musterOpen();}
  if(m.sub==='talk'&&s.sub!=='talk'){M.phase='talk';UI.musterPhase();}
  if(m.sub==='vote'&&s.sub!=='vote'){M.phase='vote';Snd.play('bell',.35);UI.musterPhase();}
  if(m.sub==='talk')readyButton();
  if(m.sub==='vote'){let n=0;for(const k in m.voted||{}){const a=bySlot(k);if(a&&M.votes[a.id]===undefined){M.votes[a.id]=-1;n++;}}if(n){Snd.play('vote',.5);UI.musterVotes();}}
  if(m.sub==='tally'&&s.sub!=='tally'){M.votes={};for(const k in m.votes||{}){const a=bySlot(k),v=m.votes[k],t=v===-1?null:bySlot(v);if(a)M.votes[a.id]=t?t.id:-1;}const o=m.out>=0?bySlot(m.out):null;M.phase='tally';M.order=Object.keys(M.votes).map(Number);M.rev=0;M.revT=.6;M.result=o?{out:o.id}:{out:-1,why:m.why};UI.musterPhase();}
  if(m.sub==='eject'&&s.sub!=='eject'){closeMenu();UI.musterClose();const o=m.out>=0?bySlot(m.out):null;if(o){if(!o.player)o.role=m.g?'gloam':'crew';o.alive=false;if(!s.known[o.id]){s.known[o.id]=true;s.aboard--;}if(m.g)s.gl=Math.max(0,s.gl-1);}
    Eject.start(o?{out:o.id}:{out:-1,why:m.why});if(o&&o.player&&s.was==='gloam')Eject.msg=`${o.name} was a Gloam.`;Eject.sub=s.gl?`${s.aboard} lanterns left. ${s.gl>1?s.gl+' Gloams are':'A Gloam is'} still aboard.`:'The dark is off the ship.';}
  s.sub=m.sub;}
function readyButton(){const b=$('#callv'),m=S.state.meet;if(!b)return;const n=Object.keys(m.ready||{}).length,mine=has(m.ready,Game.me.slot);b.style.display=Game.me.alive?'':'none';b.disabled=mine;b.textContent=mine?`Ready to vote (${n} of ${Game.agents.filter(a=>a.alive).length})`:'Ready to vote';}
function muster(dt){const M=Muster,m=S.state.meet;if(!m)return;M.talkCd=Math.max(0,M.talkCd-dt);if(M.speakT>0)M.speakT-=dt;M.t=Math.max(0,(m.ends-now())/1000);
  if(M.phase==='tally'){M.revT-=dt;if(M.revT<=0&&M.rev<M.order.length){M.rev++;M.revT=.35;Snd.play('vote');UI.musterTally();}if(!M.order.length&&!M.said0){M.said0=true;const o=$('#muster .out');if(o)o.textContent='Nobody voted. Nobody goes.';}}else M.said0=false;
  UI.musterTick(dt);}
const watching='<p class="wait">You are a ghost. You can watch, but the living can’t hear you.</p>';

// ---------- the end ----------
function finish(){const s=S,G=Game,e=s.state.end||{},g=e.g||{};closeMenu();UI.close();UI.musterClose();G.state='end';G.anim=null;for(const a of G.agents)a.role=has(g,a.slot)?'gloam':'crew';
  const was=s.was,win=(e.w==='g')===(was==='gloam');G.result=win;Snd.ambience(false);Snd.music(win?'win':'lose');
  const why={parity:'Too few lanterns left to hold back the dark.',caught:'The last of the dark is drifting away in a dinghy.',chores:'Every chore is done. The ship burns too bright for anything to hide in.',left:'The Gloam slipped overboard and left the game.'}[e.c]||'';
  UI.show('end',`<div class="end ${was==='gloam'?'':'cr '}${win?'win':'lose'}"><div class="ew"><canvas id="pv" width="440" height="520"></canvas><div class="et"><h2>${e.w==='g'?'Lights out':'The light holds'}</h2><p class="vd">${win?'Victory':'Defeat'}</p><p>${why}</p>
    <div class="mpend">${G.agents.slice().sort((a,b)=>(b.role==='gloam')-(a.role==='gloam')).map(a=>`<span class="${a.role==='gloam'?'g':''}"><img src="${portrait(a.ap,!a.alive)}" alt="">${esc(a.name)}${a.role==='gloam'?', Gloam':''}</span>`).join('')}</div><div class="row mpef"></div></div></div></div>`);
  UI.prev={cv:$('#pv'),ap:Object.assign({gl:was==='gloam'?1:0},G.me.ap)};endFoot();}
function endFoot(){const f=$('.mpef'),s=S;if(!f||!s)return;const n=roster().filter(p=>p.on).length;f.innerHTML=s.host?`<button class="go" id="mpa" ${n<MIN?'disabled':''}>${n<MIN?`Need ${MIN} players`:'Play again'}</button><button id="mpb">Back to lobby</button><button id="mpx" data-back="1">Close room</button>`:'<p>Waiting for the host to start again.</p><button id="mpx" data-back="1">Leave room</button>';
  if(s.host){$('#mpa').onclick=()=>ref.begin();$('#mpb').onclick=()=>ref.lobby();}$('#mpx').onclick=leave;}

// ---------- the referee: runs only in the host's browser ----------
function referee(){
  let P={},phase='lobby',match=0,mn=0,seq=0,total=0,done=0,bellAt=0,startAt=0,settle=0,meet=null,over=null,bodies={},cast={},ballots={},offAt={},stopped=false;
  const t0=()=>Date.now(),living=()=>Object.values(P).filter(p=>p.alive),crew=()=>living().filter(p=>p.role==='c'),gloams=()=>living().filter(p=>p.role==='g'),slot=s=>Object.values(P).find(p=>p.slot===String(s));
  const los=(a,b)=>Ship.los(a.x,a.y,b.x,b.y)||Ship.los(a.x,a.y,b.x,b.y-18)||Ship.los(b.x,b.y,a.x,a.y-18);
  const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const send=o=>many(o).catch(e=>{console.error('referee',e);});
  const wipeAll=o=>{for(const u of new Set([...Object.keys(P),...Object.keys(S.players),...Object.values(cast).map(c=>c.u)]))for(const k of['out','pos','ghost','act','inbox','talk','vote'])o[`${k}/${u}`]=null;return o;};
  const sit=()=>{const L=living().map(p=>p.slot).sort(),q=seats(L);for(const p of living()){p.x=q[p.slot].x;p.y=q[p.slot].y;p.sx=p.x;p.sy=p.y;p.t=t0();p.bank=80;p.viol=0;p.still=t0();p.ax=p.x;p.ay=p.y;}settle=t0()+1500;};

  function begin(){const L=roster().filter(p=>p.on);if(L.length<MIN||(phase!=='lobby'&&phase!=='end'))return;const o=wipeAll({});for(const u in P)o[`role/${u}`]=null;
    // anyone who is not here for the start gives up their seat
    for(const p of roster())if(!p.on){o[`slots/${p.slot}`]=null;o[`players/${p.u}`]=null;}
    match=Math.max(match,S.state?S.state.match:0)+1;mn=S.state?S.state.mn:mn;P={};cast={};bodies={};over=null;meet=null;ballots={};done=total=0;
    const used=new Set(),names=new Set();
    for(const p of L){let c=p.ap.color;if(used.has(c))c=COLORS.findIndex((_,i)=>!used.has(i)&&!L.some(q=>q.ap.color===i));used.add(c);let n=p.name;for(let i=2;names.has(n.toLowerCase());i++)n=p.name.slice(0,10)+' '+i;names.add(n.toLowerCase());
      cast[p.slot]={u:p.u,n,ap:Object.assign({},p.ap,{color:c})};P[p.u]={u:p.u,slot:p.slot,alive:true,role:'c',bells:1,tasks:[],killAt:0};}
    const gl=L.length>=7?2:1,G=deal(Object.values(P)).slice(0,gl);for(const p of G)p.role='g';
    for(const p of Object.values(P)){if(p.role==='c'){p.tasks=makeTasks(CHORES).map(q=>({s:q.st,d:false}));total+=p.tasks.length;o[`role/${p.u}`]={n:match,r:'c',q:Object.assign({},p.tasks)};}
      else{const m={};for(const q of G)m[q.slot]=true;o[`role/${p.u}`]={n:match,r:'g',m};}}
    phase='play';startAt=t0()+INTRO*1000;bellAt=startAt+BELL*1000;for(const p of G)p.killAt=startAt+KILL_START*1000;sit();settle=startAt+1500;
    o['meta/open']=false;o.state={phase,match,mn,gl,total,done,bell:bellAt+offset,cast};send(o);}
  function lobby(){if(phase!=='end')return;const o=wipeAll({});for(const u in P)o[`role/${u}`]=null;phase='lobby';P={};cast={};o['meta/open']=true;o.state={phase,match,mn};send(o);}

  // is this step possible on foot?
  function pos(u,p){const q=P[u];if(!q||!q.alive||phase!=='play')return;const t=t0();if(t<settle&&Math.hypot(p.x-q.sx,p.y-q.sy)>420)return;
    q.bank=Math.min(SPEED*1.3*2.2,(q.bank||0)+(t-q.t)/1000*SPEED*1.3);q.t=t;let d=Math.hypot(p.x-q.x,p.y-q.y),bad=u!==uid&&Ship.hit(p.x,p.y,R_BODY-5);
    if(!bad&&d>10&&!Ship.los(q.x,q.y,p.x,p.y))d=Math.max(d,pathLen(q.x,q.y,Nav.find(q.x,q.y,p.x,p.y,0,true))*.88);
    if(u!==uid&&(bad||d>q.bank+30)){q.viol++;if(t-(q.snapT||0)>700){q.snapT=t;send({[`inbox/${u}/${seq++}`]:{k:'snap',n:match,x:Math.round(q.x),y:Math.round(q.y)}});}if(q.viol>25)gone(u);return;}
    q.bank-=Math.min(d,q.bank);q.viol=Math.max(0,q.viol-.2);q.x=p.x;q.y=p.y;if(Math.hypot(q.x-q.ax,q.y-q.ay)>14){q.ax=q.x;q.ay=q.y;q.still=t;}}

  function act(u,a){const p=P[u];if(!p||!p.alive||!a||a.n!==match||over||stopped)return;const t=t0();
    if(a.k==='ready'){if(phase==='meet'&&meet&&meet.sub==='talk'&&!meet.ready[p.slot]){meet.ready[p.slot]=true;send({[`state/meet/ready/${p.slot}`]:true});}return;}
    if(phase!=='play'||t<startAt)return;
    if(a.k==='kill'){const v=slot(a.a);if(p.role!=='g'||t<p.killAt-400||!v||!v.alive||v.role!=='c'||gap(p,v)>130||!los(p,v))return;kill(p,v);}
    else if(a.k==='chore'){const q=p.tasks[a.a];if(p.role!=='c'||!q||q.d)return;const s=Ship.stations[q.s];if(Math.hypot(p.x-s.sx,p.y-s.sy)>95||t-p.still<700)return;q.d=true;done++;send({[`role/${u}/q/${a.a}/d`]:true,'state/done':done});check();}
    else if(a.k==='report'){const b=bodies[a.a];if(!b||gap(p,b)>150||!los(p,b))return;call('body',p,b);}
    else if(a.k==='bell'){const b=Ship.consoles.bell;if(p.bells<1||t<bellAt-300||Math.hypot(p.x-b.sx,p.y-b.sy)>120)return;p.bells--;call('bell',p,null);}}

  function kill(p,v){const t=t0(),x=Math.round(v.x),y=Math.round(v.y),o={};v.alive=false;p.killAt=t+Game.cfg.kill*1000;bodies[v.slot]={slot:v.slot,x,y};
    o[`out/${v.u}`]={n:match,m:mn,w:'s',x,y};o[`pos/${v.u}`]=null;
    // only those who could see it are told who did it
    for(const q of Object.values(P))if(q===p||q===v||!q.alive||((gap(q,v)<500&&los(q,v))||(gap(q,p)<500&&los(q,p))))if(S.players[q.u])o[`inbox/${q.u}/${seq++}`]={k:'snuff',n:match,v:v.slot,by:p.slot};
    pass(v,o);send(o);check(1400);}
  // unfinished chores go to the survivors
  function pass(v,o){const left=v.tasks.filter(q=>!q.d),al=crew();v.tasks.forEach((q,i)=>{if(!q.d)o[`role/${v.u}/q/${i}`]=null;});v.tasks=v.tasks.filter(q=>q.d);if(!al.length)return;for(const q of left){const c=al[secure(al.length)],i=c.tasks.push({s:q.s,d:false})-1;o[`role/${c.u}/q/${i}`]={s:q.s,d:false};}}

  function check(wait=900,left){if(over||phase==='end'||phase==='lobby')return;const g=gloams().length,k=crew().length;let r=null;if(!g)r=['c',left?'left':'caught'];else if(g>=k)r=['g','parity'];else if(total&&done>=total)r=['c','chores'];if(!r||phase!=='play')return;over={at:t0()+wait,w:r[0],c:r[1]};}
  function end(){const g={};for(const p of Object.values(P))if(p.role==='g')g[p.slot]=true;for(const k in cast)if(cast[k].g)g[k]=true;phase='end';send({'state/phase':'end','state/meet':null,'state/end':{w:over.w,c:over.c,g}});}

  function call(kind,p,b){mn++;phase='meet';ballots={};meet={sub:'gather',at:t0()+2600,ready:{},voted:{}};const m={kind,by:p.slot,sub:'gather',ends:now()+2600};if(b){m.body=b.slot;m.reg=Ship.regionAt(b.x,b.y);}send({'state/phase':phase,'state/mn':mn,'state/meet':m});}
  function stage(sub,secs,o={}){meet.sub=sub;meet.at=t0()+secs*1000;const q={'state/meet/sub':sub,'state/meet/ends':now()+secs*1000};for(const k in o)q[k]=o[k];send(q);}
  function votes(v){ballots=v;if(!meet||meet.sub!=='vote')return;const o={};let n=0;for(const p of living()){const b=v[p.u];if(b&&b.m===mn&&!meet.voted[p.slot]){meet.voted[p.slot]=true;o[`state/meet/voted/${p.slot}`]=true;n++;}}if(n)send(o);}
  function tally(){const o={},n={};for(const p of living()){const b=ballots[p.u];let v=b&&b.m===mn?b.v:-1;const q=v>=0?slot(v):null;if(v>=0&&(!q||!q.alive||q===p))v=-1;o[p.slot]=v;n[v]=(n[v]||0)+1;}
    let top=-1,tv=0,tie=false;for(const k in n){if(+k===-1)continue;if(n[k]>tv){tv=n[k];top=+k;tie=false;}else if(n[k]===tv)tie=true;}const sk=n[-1]||0,none=tv===0||tie||sk>=tv;meet.out=none?-1:top;meet.n=Object.keys(o).length;
    stage('tally',3.4+meet.n*.35,{'state/meet/votes':o,'state/meet/out':meet.out,'state/meet/why':!none?'vote':tie&&tv>sk?'tie':'skip'});}
  function eject(){const o={},p=meet.out>=0?slot(meet.out):null;if(p&&p.alive){p.alive=false;o[`out/${p.u}`]={n:match,m:mn,w:'v'};o[`pos/${p.u}`]=null;o['state/meet/g']=p.role==='g';pass(p,o);}else if(p)o['state/meet/g']=p.role==='g';stage('eject',p?7:4.2,o);}
  function back(){phase='play';meet=null;bodies={};check(0);if(over)return end();sit();const t=t0();for(const p of gloams())p.killAt=t+KILL_AFTER*1000;bellAt=t+20000;send({'state/phase':phase,'state/meet':null,'state/bell':bellAt+offset});}

  // somebody left for good
  function gone(u){const p=P[u],o={},pl=S.players[u];delete offAt[u];if(pl){o[`slots/${pl.slot}`]=null;o[`players/${u}`]=null;}if(p&&p.alive&&(phase==='play'||phase==='meet')){p.alive=false;o[`out/${u}`]={n:match,m:mn,w:'l'};o[`pos/${u}`]=null;pass(p,o);}send(o);check(900,true);}
  function kick(u,ban){const pl=S.players[u];if(!pl||u===uid)return;const o={[`slots/${pl.slot}`]:null,[`players/${u}`]:null};if(ban)o[`ban/${u}`]=true;send(o);}
  function rosterChange(){const t=t0();for(const u in S.players){if(S.players[u].on===false){if(!offAt[u])offAt[u]=t;}else delete offAt[u];}if(phase==='play'||phase==='meet')for(const u in P)if(P[u].alive&&!S.players[u])gone(u);}

  function tick(){if(stopped||!S)return;const t=t0();if(!online)return;
    for(const u in offAt)if(u!==uid&&t-offAt[u]>(phase==='lobby'?10000:GRACE)){if(phase==='lobby'||phase==='end')kick(u),delete offAt[u];else gone(u);}
    if(over&&phase==='play'&&t>=over.at)return end();
    if(phase!=='meet'||!meet)return;const L=living();
    if(meet.sub==='gather'&&t>=meet.at)stage('talk',TALK);
    else if(meet.sub==='talk'&&(t>=meet.at||L.every(p=>meet.ready[p.slot])))stage('vote',VOTE);
    else if(meet.sub==='vote'){if(L.every(p=>meet.voted[p.slot])){if(!meet.all)meet.all=t+900;if(t>=meet.all)tally();}else if(t>=meet.at+600)tally();}
    else if(meet.sub==='tally'&&t>=meet.at)eject();
    else if(meet.sub==='eject'&&t>=meet.at)back();}
  // a worker's clock keeps ticking when the host looks at another tab
  let w=null,iv=0;try{const url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),100)'],{type:'text/javascript'}));w=new Worker(url);URL.revokeObjectURL(url);w.onmessage=tick;w.onerror=()=>{w=null;iv=iv||setInterval(tick,100);};}catch(e){iv=setInterval(tick,100);}
  return{begin,lobby,pos,act,votes,kick,roster:rosterChange,stop(){stopped=true;if(w)w.terminate();clearInterval(iv);},peek:()=>({P,phase,match,mn,total,done,meet,over,bodies})};
}

// ---------- swapping the solo rules for the shared ones, and back again ----------
const own={Game:{},Muster:{},Eject:{},Main:{},UI:{},R:{}},objs={Game,Muster,Eject,Main,UI,R};let reasons=null;
function install(){
  const inMatch=()=>!!(S&&S.built),swap={
    Game:{update,gloams(){return inMatch()?Array(S.gl).fill(null):own.Game.gloams.call(Game);},canVent:()=>false,useVent:()=>false,sabotage:()=>false,closeDoors:()=>false,checkEnd(){},end(){},afterMuster(){},
      victim(){const m=Game.me;if(!inMatch()||!m.alive||m.role!=='gloam')return null;let b=null,bd=54;for(const a of Game.agents){if(a===m||!a.alive||a.role==='gloam')continue;const d=Math.hypot(a.x-m.x,a.y-m.y);if(d<bd&&Ship.los(m.x,m.y,a.x,a.y)){bd=d;b=a;}}return b;},
      kill(){if(!Game.dark||!Game.free()||Game.killCd>0||UI.modal||!Game.me.alive)return false;const v=Game.victim();if(!v)return false;Game.killCd=.8;ask('kill',+v.slot);return true;},
      report(){if(!Game.free()||!Game.me.alive)return false;const b=Game.bodyNear();if(!b)return false;ask('report',+Game.agents[b.id].slot);return true;},
      ringBell(a){if(Game.state!=='play'||Game.bellCd>0||a.bells<=0||!a.alive)return false;ask('bell');return true;},
      bodyNear(){return Game.me&&Game.me.alive?own.Game.bodyNear.call(Game):null;}},
    Muster:{playerSay:say,update(){},toVote(){if(Game.me.alive)ask('ready');},
      vote(id){const M=Muster;if(M.phase!=='vote'||M.votes[0]!==undefined||!Game.me.alive)return false;const a=id===-1?null:Game.agents[id];if(id!==-1&&(id===0||!a||!a.alive))return false;M.votes[0]=id;Snd.play('vote');UI.musterVotes();put('vote/'+uid,{m:S.state.mn,v:a?+a.slot:-1}).catch(()=>{if(S&&Muster.phase==='vote'){delete Muster.votes[0];UI.voteFoot();UI.toast('Your vote did not arrive. Try again.','alarm');}});return true;}},
    Eject:{done(){},skip(){}},
    Main:{faked(st){const G=Game,m=G.me;if(G.dark)return own.Main.faked.call(Main,st);const q=m.tasks.find(z=>z.st===st.id&&!z.done);if(!q)return;q.done=true;S.pend[q.i]=0;G.stats.chores++;UI.dirty=true;Snd.play('chore');S.nag=1.2;ask('chore',q.i);}},
    UI:{showEnd(){},
      menu(){if(S&&(UI.screen==='mplobby'||UI.screen==='mpask'))return leaveAsk();own.UI.menu.call(UI);},
      pause(){if(!inMatch())return;if(Game.state!=='play'&&Game.state!=='muster')return;Game.paused=true;Input.clear();UI.show('pause',`<div class="sheet slim"><h2>Menu</h2><p class="hint">The match keeps going while this is open.</p><div class="stack"><button class="go" id="p-r" autofocus>Back to the game</button><button id="p-s">Settings</button><button id="p-h">How to play</button><button id="p-m" data-back="1">${S.host?'Leave and close the room':'Leave the room'}</button></div></div>`);$('#p-r').onclick=()=>UI.resume();$('#p-s').onclick=()=>UI.settings();$('#p-h').onclick=()=>UI.howto();$('#p-m').onclick=leave;},
      act(k){if(k==='sab'||k==='vent'||k==='abil')return;if(S&&S.ghost&&k!=='pause'&&k!=='map')return;own.UI.act.call(UI,k);},
      findTarget(){return S&&S.ghost?null:own.UI.findTarget.call(UI);},
      resp(sub){if(S&&!Game.me.alive){const f=$('#muster .resp');if(f)f.innerHTML=watching;return;}own.UI.resp.call(UI,sub);},
      voteFoot(){if(S&&!Game.me.alive){const f=$('#muster .resp');if(f)f.innerHTML=watching;return;}own.UI.voteFoot.call(UI);},
      pickVote(id){if(Game.me.alive)own.UI.pickVote.call(UI,id);},
      musterPhase(){own.UI.musterPhase.call(UI);if(!Game.me.alive)$$('#muster .card').forEach(c=>c.disabled=true);if(Muster.phase==='talk')readyButton();}},
    R:{sees(m,a,p){return S&&S.ghost?true:own.R.sees.call(R,m,a,p);},
      lighting(c,V,W,H,z,t){if(!(S&&S.ghost&&Game.state==='play'))return own.R.lighting.call(R,c,V,W,H,z,t);c.fillStyle='rgba(16,20,58,.42)';c.fillRect(0,0,W,H);},
      keeper(c,a,t,o){if(!a.ghost)return own.R.keeper.call(R,c,a,t,o);c.save();c.globalAlpha=a.player?.62:.45;c.translate(a.x,a.y-7+Math.sin(t*2.4+a.id)*4);drawKeeper(c,a.ap,{dir:a.dir,ph:0,mv:0,t:t+a.id,seed:a.id,lit:0});c.restore();},
      overlay(c,V,t){own.R.overlay.call(R,c,V,t);if(!(S&&S.ghost)||!Settings.names)return;c.font='700 11.5px Figtree,sans-serif';c.textAlign='center';c.textBaseline='middle';c.lineWidth=3.4;c.strokeStyle='rgba(8,14,22,.8)';c.fillStyle='#b9c8ff';for(const a of Game.agents)if(a.ghost){const y=a.y-90;c.strokeText(a.name,a.x,y);c.fillText(a.name,a.x,y);}}}};
  for(const o in swap)for(const k in swap[o]){if(!has(own[o],k))own[o][k]=objs[o][k];objs[o][k]=swap[o][k];}
  window.__noAutoPause=true;
  // there are no hatches in a shared match yet
  if(!reasons)reasons=[PLAYER_LINES.reasons,PLAYER_LINES.reasonsCrew];PLAYER_LINES.reasons=reasons[0].filter(q=>q[0]!=='vent');PLAYER_LINES.reasonsCrew=reasons[1].filter(q=>q[0]!=='vent');
}
function uninstall(){for(const o in own)for(const k in own[o]){objs[o][k]=own[o][k];delete own[o][k];}window.__noAutoPause=false;if(reasons){PLAYER_LINES.reasons=reasons[0];PLAYER_LINES.reasonsCrew=reasons[1];reasons=null;}Game.mp=null;}
function leaveAsk(){const s=S;UI.show('mpask',`<div class="sheet slim"><h2>${s.host?'Close the room?':'Leave the room?'}</h2><div class="stack"><button class="go" id="mpy">Stay</button><button id="mpz" data-back="1">${s.host?'Close it for everyone':'Leave'}</button></div></div>`);$('#mpy').onclick=()=>{UI.hide();lobby();};$('#mpz').onclick=leave;}

// ---------- front door ----------
async function open(code){if(S)return;code=String(code||'').toUpperCase();
  // came back after a refresh: go straight to the same seat
  if(CODE.test(code)&&session.get()===code){UI.toast('Getting you back aboard...');try{await connect();await join(code,cleanName(Profile.name)||'Player');return;}catch(e){session.set('');return home('',e.friendly||'');}}
  home(code);}
window.GLOAM_MP=EMU?{open,get S(){return S;},get ref(){return ref;},get uid(){return uid;},SAY,now}:{open};
})();
