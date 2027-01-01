import {Chess} from "https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm";
import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getDatabase,ref,get,set,update,push,remove,onValue,onDisconnect,runTransaction} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import config from "./config.js";

const app=initializeApp(config), auth=getAuth(app), db=getDatabase(app);
const $=id=>document.getElementById(id), R=p=>ref(db,p);
let uid,user,profile,gid,G,sel,view=null,flipped=false,offset=0,search,unsub;
const now=()=>Date.now()+offset;
onValue(R(".info/serverTimeOffset"),s=>offset=s.val()||0);
const show=id=>["login","level","lobby","game"].forEach(x=>$(x).hidden=x!==id);
const label=p=>p.r+(p.games<10?"?":"");

$("google").onclick=()=>signInWithPopup(auth,new GoogleAuthProvider()).catch(e=>alert(e.message));
$("logout").onclick=()=>{stopSearch();signOut(auth)};
onAuthStateChanged(auth,async u=>{
  user=u; if(!u) return show("login");
  uid=u.uid; profile=(await get(R("users/"+uid))).val();
  if(!profile) return show("level");
  profile.active?join(profile.active):lobby();
});
document.querySelectorAll("[data-r]").forEach(b=>b.onclick=async()=>{
  profile={r:+b.dataset.r,games:0}; await set(R("users/"+uid),profile); lobby();
});
function lobby(){
  unsub?.(); unsub=gid=G=null; show("lobby"); $("status").textContent="";
  $("me").textContent=`${user.displayName} · ${label(profile)}`;
}

// ---------- matchmaking: closest rating, window widens while you wait ----------
document.querySelectorAll("[data-tc]").forEach(b=>b.onclick=async()=>{
  stopSearch();
  const tc=b.dataset.tc, q=R("queue/"+tc), mine=R(`queue/${tc}/${uid}`);
  const entry={r:profile.r,games:profile.games,name:user.displayName,photo:user.photoURL||"",ts:now(),seen:now()};
  await set(mine,entry); onDisconnect(mine).remove();
  const s=search={mine}; $("cancel").hidden=false;
  s.off=onValue(q,snap=>{const me=snap.val()?.[uid]; if(me?.game && !me.host && search===s){stopSearch();join(me.game)}});
  s.timer=setInterval(async()=>{
    const window_=100+(now()-entry.ts)/1000*15;
    $("status").textContent=`Searching ${tc}: ${Math.max(100,Math.round(profile.r-window_))}–${Math.round(profile.r+window_)}`;
    await update(mine,{seen:now()});
    const id=push(R("games")).key; let other;
    const res=await runTransaction(q,all=>{
      other=null; const me=all?.[uid]; if(!me||me.game&&!me.host) return all;
      const found=Object.entries(all).filter(([k,p])=>k!==uid&&!p.game&&now()-p.seen<8000&&Math.abs(p.r-me.r)<=window_)
        .sort((a,b)=>Math.abs(a[1].r-me.r)-Math.abs(b[1].r-me.r))[0];
      if(found){other=found; me.host=true; me.game=id; found[1].game=id;}
      return all;
    });
    if(!res.committed||!other||search!==s) return;
    const [oid,o]=other, [base,inc]=tc.split("+").map(Number);
    const a={uid,name:entry.name,photo:entry.photo,r:entry.r,games:entry.games};
    const c={uid:oid,name:o.name,photo:o.photo,r:o.r,games:o.games};
    const white=Math.random()<.5;
    await set(R("games/"+id),{w:white?a:c,b:white?c:a,inc,wt:base*60000,bt:base*60000,last:now(),moves:"",status:"live"});
    stopSearch(); join(id);
  },2000);
});
function stopSearch(){
  if(!search) return; clearInterval(search.timer); search.off(); remove(search.mine);
  search=null; $("cancel").hidden=true; $("status").textContent="";
}
$("cancel").onclick=stopSearch;

// ---------- game ----------
const list=g=>g.moves?g.moves.split(" "):[];
function replay(n){const c=new Chess(); list(G).slice(0,n).forEach(m=>c.move(m)); return c;}
const color=()=>G.w.uid===uid?"w":"b";
function join(id){
  unsub?.(); gid=id; sel=view=null; show("game"); $("chat").hidden=true; set(R(`users/${uid}/active`),id);
  unsub=onValue(R("games/"+id),s=>{
    if(!s.val()) return;
    G=s.val(); render(); if(G.status!=="live") rate(id,G);
  });
}
function left(c){
  const running=G.status==="live"&&list(G).length>=2&&replay().turn()===c;
  return G[c+"t"]-(running?now()-G.last:0);
}
const act=fn=>runTransaction(R("games/"+gid),g=>{if(!g||g.status!=="live") return g; return fn(g)},{applyLocally:false});
const end=(g,result,reason)=>Object.assign(g,{status:reason,result});

function play(from,to,promotion){
  act(g=>{
    const c=new Chess(); (g.moves?g.moves.split(" "):[]).forEach(m=>c.move(m));
    const side=c.turn(); if(g[side].uid!==uid) return g;
    const n=c.history().length, t=now();
    if(n>=2){g[side+"t"]-=t-g.last; if(g[side+"t"]<=0) return end(g,side==="w"?"0-1":"1-0","timeout");}
    let mv; try{mv=c.move({from,to,promotion})}catch{return g}
    if(n>=2) g[side+"t"]+=g.inc*1000;
    g.moves=(g.moves?g.moves+" ":"")+mv.san; g.last=t; delete g.offer;
    if(c.isCheckmate()) end(g,side==="w"?"1-0":"0-1","checkmate");
    else if(c.isStalemate()) end(g,"½-½","stalemate");
    else if(c.isThreefoldRepetition()) end(g,"½-½","repetition");
    else if(c.isInsufficientMaterial()) end(g,"½-½","insufficient material");
    else if(c.isDraw()) end(g,"½-½","50-move rule");
    return g;
  });
}

// each player updates only their own rating, once
async function rate(id,g){
  const c=g.w.uid===uid?"w":"b", me=g[c], opp=g[c==="w"?"b":"w"];
  await runTransaction(R("users/"+uid),p=>{
    if(!p) return p;
    if(p.last===id){p.active=null; return p;}
    if(g.result!=="*"){
      const s=g.result==="½-½"?.5:(g.result==="1-0")===(c==="w")?1:0;
      const exp=1/(1+10**((opp.r-me.r)/400));
      p.r=Math.max(100,Math.round(p.r+(p.games<10?64:24)*(s-exp))); p.games++;
    }
    p.last=id; p.active=null; return p;
  });
  profile=(await get(R("users/"+uid))).val();
}

function render(){
  const total=list(G).length, ply=view??total, c=replay(ply), me=color();
  const down=flipped?(me==="w"?"b":"w"):me, last=c.history({verbose:true}).at(-1);
  const targets=sel?c.moves({square:sel,verbose:true}):[];
  const files=down==="w"?"abcdefgh":"hgfedcba", ranks=down==="w"?"87654321":"12345678";
  $("board").replaceChildren();
  [...ranks].forEach((r,y)=>[...files].forEach((f,x)=>{
    const s=f+r, p=c.get(s), d=document.createElement("div");
    d.className="sq"+(("abcdefgh".indexOf(f)+ +r)%2?" d":"");
    if(last&&(s===last.from||s===last.to)) d.classList.add("hl");
    if(s===sel) d.classList.add("sel");
    if(targets.some(m=>m.to===s)) d.classList.add("dot");
    if(p?.type==="k"&&p.color===c.turn()&&c.inCheck()) d.classList.add("chk");
    if(p) d.innerHTML=img(p.color,p.type);
    if(x===7) d.innerHTML+=`<i class="r">${r}</i>`;
    if(y===7) d.innerHTML+=`<i class="f">${f.toUpperCase()}</i>`;
    d.onclick=()=>tap(c,s,targets); $("board").append(d);
  }));
  player($("bottom"),down,c); player($("top"),down==="w"?"b":"w",c);
  $("msg").textContent=G.status!=="live"?`${G.result==="*"?"":G.result+" · "}${G.status}`
    :G.offer&&G.offer!==uid?"Draw offered. Tap ½ to accept.":G.offer?"Draw offer sent":c.turn()===me?"Your move":"";
  $("again").hidden=G.status==="live";
  $("log").replaceChildren(...Object.values(G.chat||{}).map(m=>Object.assign(document.createElement("div"),{textContent:`${m.n}: ${m.t}`})));
  clocks();
}
const img=(c,t)=>`<img src="pieces/${c}${t.toUpperCase()}.svg" data-c="${c}" alt="${c}${t}">`;
function player(el,c,chess){
  const p=G[c], other=c==="w"?"b":"w", val={p:1,n:3,b:3,r:5,q:9};
  const h=chess.history({verbose:true});
  const taken=side=>h.filter(m=>m.color===side&&m.captured).map(m=>m.captured);
  const sum=a=>a.reduce((n,t)=>n+val[t],0), diff=sum(taken(c))-sum(taken(other));
  el.innerHTML=`<img class="av" alt=""><div><b></b> <small>${label(p)}</small><div class="cap">${taken(c).map(t=>img(other,t)).join("")}${diff>0?" +"+diff:""}</div></div><span class="clock" data-c="${c}"></span>`;
  el.querySelector("b").textContent=p.name; if(p.photo) el.querySelector(".av").src=p.photo;
}
function clocks(){
  if(!G) return; const turn=replay().turn();
  document.querySelectorAll(".clock").forEach(e=>{
    const ms=Math.max(0,left(e.dataset.c)), s=Math.ceil(ms/1000);
    e.textContent=String(s/60|0).padStart(2,"0")+":"+String(s%60).padStart(2,"0");
    e.classList.toggle("on",G.status==="live"&&e.dataset.c===turn);
  });
  if(G.status==="live"&&left(turn)<=0){
    const win=turn==="w"?"b":"w";
    const mat=replay().board().flat().filter(p=>p&&p.color===win&&p.type!=="k");
    const bare=!mat.length||(mat.length===1&&"nb".includes(mat[0].type));
    act(g=>end(g,bare?"½-½":win==="w"?"1-0":"0-1","timeout"));
  }
}
setInterval(clocks,250);

function tap(c,s,targets){
  if(G.status!=="live"||view!==null||c.turn()!==color()) return;
  const m=targets.find(m=>m.to===s);
  if(!m){sel=c.get(s)?.color===color()?s:null; return render();}
  const from=sel; sel=null;
  if(!m.promotion) return play(from,s);
  $("promo").hidden=false;
  $("promo").innerHTML=[..."qrbn"].map(t=>img(color(),t)).join("");
  [...$("promo").children].forEach((e,i)=>e.onclick=()=>{$("promo").hidden=true;play(from,s,"qrbn"[i])});
}
function step(d){const t=list(G).length, n=Math.min(t,Math.max(0,(view??t)+d)); view=n===t?null:n; sel=null; render();}
$("prev").onclick=()=>step(-1); $("next").onclick=()=>step(1);
$("flip").onclick=()=>{flipped=!flipped;render()};
$("chatBtn").onclick=()=>$("chat").hidden=!$("chat").hidden;
$("say").onkeydown=e=>{const t=e.target.value.trim(); if(e.key==="Enter"&&t){push(R(`games/${gid}/chat`),{n:user.displayName,t});e.target.value=""}};
$("resign").onclick=()=>{
  if(G.status!=="live"||!confirm("Resign? (Before move 2 this aborts the game.)")) return;
  act(g=>list(g).length<2?end(g,"*","aborted"):end(g,g.w.uid===uid?"0-1":"1-0","resignation"));
};
$("draw").onclick=()=>act(g=>{if(g.offer&&g.offer!==uid) return end(g,"½-½","agreement"); g.offer=uid; return g;});
$("again").onclick=lobby;
