{
const $=s=>document.querySelector(s), main=$('#main');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const DAY=864e5, R={x:1,t:3,o:4}; // ✕=Again △=Good ○=Easy
const MARK={x:'<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 7 25 25M25 7 7 25"/></svg>',t:'<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 5 28 26H4Z"/></svg>',o:'<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11.5"/></svg>'};
const NAME={x:'想不起來',t:'普通',o:'熟悉'};
const F=FSRS.fsrs({request_retention:.9,maximum_interval:365,enable_fuzz:true,enable_short_term:true,learning_steps:['10m'],relearning_steps:['10m']});

/* ---------- 單字 ---------- */
let W=[],T={},by={};
// 例句標記：{漢字|かな} 是注音，[ ] 是單字本身
const ruby=s=>esc(s).replace(/\{(.*?)\|(.*?)\}/g,'<ruby>$1<rt>$2</rt></ruby>').replace(/\[/g,'<mark>').replace(/\]/g,'</mark>');
const plain=s=>s.replace(/\{(.*?)\|(.*?)\}/g,'$1'), kana=s=>s.replace(/\{(.*?)\|(.*?)\}/g,'$2');
const head=w=>w.k||w.r;
const topic=t=>(T[t]?.x?'Chapter '+t.split('-')[0]+' 補充':'Chapter '+t)+(T[t]?.ja?' '+T[t].ja:'（標題待補）');
const no=n=>n<1e4?n:'補充';
const tkeys=()=>Object.keys(T).filter(k=>k[0]!=='_').sort((a,b)=>{const [c,d]=a.split('-'),[e,f]=b.split('-');return c-e||d-f});
const uk=()=>tkeys().filter(t=>W.some(w=>w.t===t));
const types=w=>w.k?['kana','kanji','zh']:['kana','zh'];
const MIX={3:[[1],[.3,.7],[.2,.3,.5]],2:[[1],[.4,.6]]};
const pick=(w,st)=>{const ty=types(w),mix=MIX[ty.length][Math.min(st,ty.length)-1];let x=Math.random();for(let i=0;i<mix.length;i++)if((x-=mix[i])<0)return ty[i];return ty[mix.length-1]};

/* ---------- 資料：全部存在這支手機的 IndexedDB ---------- */
let P={}, S={perDay:10,round:10,order:'book',off:[]}, col=true, ready=false, view='home', PACK=null, IDB=null;
const openDB=()=>new Promise((ok,no)=>{const r=indexedDB.open('tango',1);r.onupgradeneeded=()=>{r.result.createObjectStore('p');r.result.createObjectStore('kv')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const put=(store,pairs)=>new Promise((ok,no)=>{const t=IDB.transaction(store,'readwrite'),o=t.objectStore(store);for(const [k,v] of pairs)o.put(JSON.parse(JSON.stringify(v)),k);t.oncomplete=()=>ok();t.onerror=t.onabort=()=>no(t.error)});
const all=store=>new Promise((ok,no)=>{const o=IDB.transaction(store).objectStore(store),k=o.getAllKeys(),v=o.getAll();v.onsuccess=()=>ok(Object.fromEntries(k.result.map((x,i)=>[x,v.result[i]])));v.onerror=()=>no(v.error)});
const fail=()=>toast('這筆沒有存進手機，請確認手機還有空間',6e3);
function save(id,body){
  body={...body,u:Date.now()};
  if(id==='settings')S=body;else P[id]=body;
  put(id==='settings'?'kv':'p',[[id,body]]).catch(fail);
}
// 書上打勾（或自己標記）的字視為已經會了，還沒考過之前不排進度
const known=w=>w.ck||P['w'+w.n]?.k;
const st=w=>{const s=P['w'+w.n]?.s;return s&&known(w)&&!s.kn&&s.l!=='x'?undefined:s}, dt=ms=>{const d=new Date(ms-4*36e5);d.setHours(4,0,0,0);return +d}; // 一天從凌晨 4 點算起
const today=()=>dt(Date.now());
const isDue=s=>s&&(!s.c||s.c.due<=(s.c.state===2?today()+DAY-1:Date.now()));
const on=w=>!S.off.includes(w.t);
let extra=0;
function stats(){
  const t0=today(),a=W.filter(w=>on(w));
  const due=a.filter(w=>isDue(st(w))), fresh=a.filter(w=>!st(w)&&!known(w));
  const got=W.filter(w=>st(w)?.i>=t0).length;
  return{due,fresh,quota:Math.max(0,Math.min(fresh.length,S.perDay+extra-got)),done:W.filter(w=>st(w)?.c?.last_review>=t0).length};
}

/* ---------- 複習排程 ---------- */
const lastX=s=>s?.x||(s?.l==='x'?s.c?.last_review:0)||0;
const weak=w=>{const s=st(w),x=lastX(s);return !!x&&(s.l==='x'||s.c.last_review<dt(x)+DAY)}; // 隔天以後答對才算脫離「不熟」
const missed=s=>s?.l==='x'&&s.c?.last_review>=today();
function plan(w,type){ // 三個按鍵各自會得到的結果
  const now=new Date(),ty=types(w),s=st(w)||(known(w)?0:{i:+now,g:1})||{i:1,g:ty.length,kn:1,c:{due:+now,stability:30,difficulty:4,elapsed_days:0,scheduled_days:30,learning_steps:0,reps:1,lapses:0,state:2,last_review:+now-30*DAY}};
  const card=s.c?{...s.c}:FSRS.createEmptyCard(now),rec=F.repeat(card,now),out={};
  for(const k in R){
    const c={...rec[R[k]].card};c.due=+c.due;c.last_review=+now;
    let g=s.g;
    if(k==='x'){g=Math.max(1,g-1);if(missed(s)){c.due=today()+DAY;c.scheduled_days=1}} // 同一天第二次想不起來，就留到明天
    else if(g<ty.length&&type===ty[g-1]){g++;const cap=g===2?4:7; // 換成更難的題型時，不讓間隔一下拉太長
      if(c.due>+now+cap*DAY){c.due=+now+cap*DAY;c.scheduled_days=cap}}
    out[k]={i:s.i,g,c,t:type,l:k,x:k==='x'?+now:lastX(s)};if(s.kn||known(w))out[k].kn=1;
  }
  return out;
}
const when=ms=>{const m=(ms-Date.now())/6e4;if(m<60)return Math.max(1,Math.round(m))+' 分鐘後';const d=Math.max(1,Math.round((dt(ms)-today())/DAY));return d<2?'明天':d<30?d+' 天後':d<360?'約 '+Math.round(d/30)+' 個月後':'約 1 年後'};

/* ---------- 一回合 ---------- */
let Q=null;
const shuf=a=>{a=[...a];for(let i=a.length;i>1;){const j=Math.random()*i--|0;[a[i],a[j]]=[a[j],a[i]]}return a};
let G={do:'',sc:'day',t:''}; // 首頁的選擇：看單字或考試、範圍
const inSc=w=>G.sc==='sec'?w.t===G.t||w.t.split('-')[0]===G.t:on(w);
function choose(){ // 依選擇列出這次的單字
  const a=W.filter(inSc),N=S.round,fresh=a.filter(w=>!st(w)&&!known(w)),seen=a.filter(w=>st(w)||known(w)),due=a.filter(w=>isDue(st(w))).sort((x,y)=>(st(x).c?.due??0)-(st(y).c?.due??0));
  if(G.do==='view'){
    const f=G.sc==='rand'||S.order==='rand'?shuf(fresh):fresh;
    if(G.sc==='day')return{l:f.slice(0,Math.min(N,stats().quota)),fresh:1};
    return f.length?{l:f.slice(0,N),fresh:1}:{l:(G.sc==='rand'?shuf(a):a).slice(0,G.sc==='rand'?N:200),fresh:0};
  }
  if(G.sc==='day'){const l=due.slice(0,N);if(l.length)l.push(...shuf(a.filter(w=>known(w)&&!st(w))).slice(0,Math.max(1,Math.round(N/10))));return{l:shuf(l)}}
  if(!seen.length)return{l:shuf(fresh).slice(0,N),raw:1};
  const left=G.all?seen:seen.filter(w=>!(st(w)?.c?.last_review>=today())||isDue(st(w)));if(!left.length)return{l:[],over:1}; // 今天考過的不重複考
  const d=new Set(due);return{l:shuf(G.sc==='rand'?shuf(left).slice(0,N):[...shuf(due),...shuf(left.filter(w=>!d.has(w)))].slice(0,N))};
}
function start(l,prac,back){
  prac??=G.all;l??=choose().l;G.all=0;if(!l.length)return;
  Q=G.do==='view'?{view:1,back,q:l.map(w=>w.n),i:0}:{prac,back,q:l.map(w=>({n:w.n})),i:0,open:0,hist:[],res:{},fail:{},seen:new Set};study();
}
const intro=n=>{const w=by[n];if(!st(w)&&!known(w))setS(n,{i:Date.now(),g:1})};
function viewing(el){ // 看單字：只看不考
  const n=Q.q[Q.i];
  if(!n){const t=Q.q.filter(n=>!known(by[n])).length;
    el.innerHTML=`<div class="top"><button type="button" data-a="quit">回首頁</button></div><div style="flex:1;overflow:auto"><h1 style="margin-top:20px">看完 ${Q.q.length} 個單字了</h1><p style="margin-top:14px">${t?'可以現在就考，也可以晚點再考。隔一段時間再考，記得會比較牢。':'這些都是你已經會的單字。'}</p><div class="panel vl">${Q.q.map(n=>`<div><b lang="ja">${esc(head(by[n]))}</b><span>${esc(by[n].m)}</span></div>`).join('')}</div></div><div class="acts ${t?'two':'one'}">${t?'<button type="button" data-a="quit">晚點再考</button><button type="button" data-a="testnow">現在考這些字</button>':'<button type="button" data-a="quit">回首頁</button>'}</div>`;return}
  const w=by[n];
  el.innerHTML=`<div class="top"><button type="button" data-a="quit">離開</button><div class="prog"><i style="width:${Q.i/Q.q.length*100}%"></i></div><span>${Q.i+1} / ${Q.q.length}</span></div><div class="card">${RING}<div class="scr">${answerHTML(w)}</div></div><div class="acts three"><button type="button" data-a="prev" ${Q.i?'':'disabled'}>上一個</button><button type="button" data-a="know">${known(w)?'已經會了':'我已經會了'}</button><button type="button" data-a="next">${Q.i+1<Q.q.length?'下一個':'看完了'}</button></div>`;
}
// 把讀音拆到每個漢字上；沒有逐字資料時，用送假名推算
function segs(w){
  if(w.f&&plain(w.f)===w.k&&(kana(w.f)===w.r||w.r.includes('／')))return w.f;
  const p=w.k.match(/[ぁ-んァ-ヶー]+|[^ぁ-んァ-ヶー]+/g)||[],isK=s=>/^[ぁ-んァ-ヶー]/.test(s);
  const m=w.r.split(/[／/]/)[0].trim().match(new RegExp('^'+p.map(s=>isK(s)?s:'(.+?)').join('')+'$'));let i=1;
  return m?p.map(s=>isK(s)?s:`{${s}|${m[i++]}}`).join(''):`{${w.k}|${w.r}}`;
}
const wordHTML=w=>w.k?segs(w).split(/(\{.*?\})/).map(s=>{const m=s.match(/^\{(.*?)\|(.*?)\}$/);return m?`<span class="sg"><span>${esc(m[1])}</span><small>${esc(m[2])}</small></span>`:esc(s)}).join(''):esc(w.r);
const sent=w=>{const f=w.k&&segs(w);return ruby(f&&!f.includes('／')?w.s.split(`{${w.k}|${w.r}}`).join(f):w.s)};
function answerHTML(w){
  const p=P['w'+w.n]||{},qs=[...(w.q||[]),...(p.q||[])];
  return `<div class="w" lang="ja">${w.pre?`<i>〔${esc(w.pre)}〕</i>`:''}${wordHTML(w)}${w.suf?`<i>〈${esc(w.suf)}〉</i>`:''}</div>
  <div class="r"><span>${w.a.length?'<span class="muted">重音</span> '+w.a.map(a=>`<span class="acc">${+a}</span>`).join(''):'<span class="muted">重音未查到</span>'}</span></div>
  ${(w.ha||[]).some(x=>!w.a.includes(x))?`<p class="remark">備註：你查過這個字有不同的念法，書上寫的是 ${w.ha.map(x=>`<span class="acc">${+x}</span>`).join('')}</p>`:''}
  ${w.a.length&&w.as===1?'<div class="muted">重音只在一份資料查到</div>':''}
  <div class="m"><span class="pos">${esc(w.p)}</span>${esc(w.m)}</div>
  <div class="ex"><p lang="ja">${sent(w)}</p><p>${esc(w.z)}</p></div>
  ${w.rel||w.tip?`<div class="rel">${(w.rel||[]).map(r=>{const [a,b,...c]=r.split(' ');return `<p><b>${esc(a)}</b><span lang="ja">${ruby(b)}</span> ${esc(c.join(' '))}</p>`}).join('')}${w.tip?`<p>${ruby(w.tip)}</p>`:''}</div>`:''}
  <div class="tabs"><button type="button" data-tab="n" aria-expanded="false" class="${p.n?'has':''}">筆記</button><button type="button" data-tab="q" aria-expanded="false" class="${qs.length?'has':''}">名言</button></div>
  <div data-pane="n" hidden><textarea id="memo" data-w="${w.n}" placeholder="寫下你的延伸筆記，會自動儲存" aria-label="筆記">${esc(p.n)}</textarea></div>
  <div data-pane="q" hidden>${quotesHTML(w)}</div>
  <div class="corner">${w.n<1e4?'No. '+w.n+'　':''}${esc(topic(w.t))}</div>`;
}
function quotesHTML(w,more){
  const mine=P['w'+w.n]?.q||[];
  return (w.q||[]).map(q=>`<div class="quote"><p lang="ja">「${ruby(q.x)}」</p><div>${esc(q.z)}<span class="muted">（中譯由 Claude 翻譯）</span></div><div class="muted">原作台詞　<span lang="ja">${esc(q.who)}</span>，${esc(q.from)}，${esc(q.at)}</div></div>`).join('')
  +mine.map((q,i)=>`<div class="quote"><p lang="ja">「${ruby(q.x)}」</p><div class="muted">我加的　${esc([q.who,q.from].filter(Boolean).join('，'))} <button type="button" class="hint" data-delq="${i}" data-w="${w.n}">刪除</button></div></div>`).join('')
  +(w.q?.length?'':mine.length&&!more?`<button type="button" class="hint" data-moreq="${w.n}" style="margin-top:12px">再加一句</button>`:`<form class="form" data-addq="${w.n}"><input type="text" id="qx" placeholder="加入你喜歡的台詞（日文）" aria-label="台詞" lang="ja" required><input type="text" id="qwho" placeholder="角色" aria-label="角色"><input type="text" id="qfrom" placeholder="作品與集數" aria-label="作品與集數"><button class="btn">加入台詞</button></form>`);
}
const ASK={kana:'是什麼意思？',kanji:'怎麼唸？是什麼意思？',zh:'日文怎麼說？'};
function study(){
  view='study'; let el=$('.study'); if(!el){el=document.createElement('div');el.className='study';document.body.append(el)}
  if(Q.view)return viewing(el);
  if(Q.i>=Q.q.length)return finish(el);
  const it=Q.q[Q.i],w=by[it.n];
  if(!Q.open)it.t??=pick(w,st(w)?.g||(known(w)?types(w).length:1));
  const top=`<div class="top"><button type="button" data-a="quit">離開</button><div class="prog"><i style="width:${Q.i/Q.q.length*100}%"></i></div><button type="button" data-a="undo" ${Q.hist.length?'':'disabled style="opacity:.35"'}>上一步</button></div>`;
  const ring=RING;
  if(!Q.open){
    const q=it.t==='kana'?w.r:it.t==='kanji'?w.k:w.m;
    el.innerHTML=top+`<div class="card">${ring}<div class="q"><p class="muted">${ASK[it.t]}</p><div class="big" ${it.t==='zh'?'':'lang="ja"'}>${esc(q)}</div><button type="button" class="hint" data-a="hint">看例句提示</button></div><button type="button" class="sheet" data-a="open">翻開看答案<small>先在心裡回答</small></button></div>`;
  }else{
    const pl=Q.pl;
    el.innerHTML=top+`<div class="card">${ring}<div class="scr">${answerHTML(w)}</div></div><div class="acts">${['x','t','o'].map(k=>`<button type="button" data-a="rate" data-k="${k}">${MARK[k]}<b>${NAME[k]}</b><span>${k==='x'&&(Q.prac?!Q.fail[w.n]:!missed(st(w)))?'等一下再考一次':Q.prac?'只是練習':when(pl[k].c.due)}</span></button>`).join('')}</div>`;
  }
}
const RING='<svg class="ring" viewBox="0 0 46 66" aria-hidden="true"><circle cx="23" cy="46" r="8" fill="var(--bg)"/><path d="M23 46C5 40 5 6 23 6s18 34 0 40" fill="none" stroke="#8d8587" stroke-width="5"/><path d="M12 14c3-5 7-6 11-6" fill="none" stroke="#e9e4e5" stroke-width="2" stroke-linecap="round"/></svg>';
function hintText(w,t){
  if(t==='kana')return kana(w.s).replace(/[\[\]]/g,'');
  if(t==='kanji')return plain(w.s).replace(/[\[\]]/g,'');
  return w.s.includes('[')?plain(w.s).replace(/\[.*?\]/g,'＿＿＿'):plain(w.s).split(head(w)).join('＿＿＿');
}
function snap(){Q.hist.push({i:Q.i,q:Q.q.map(x=>({...x})),n:Q.q[Q.i].n,k:P['w'+Q.q[Q.i].n]?.k,s:JSON.stringify(P['w'+Q.q[Q.i].n]?.s??null),res:{...Q.res},fail:{...Q.fail}})}
const setS=(n,s)=>{const b={...P['w'+n]};if(s)b.s=s;else delete b.s;save('w'+n,b)};
function rate(k){
  const it=Q.q[Q.i],w=by[it.n],again=k==='x'&&(Q.prac?!Q.fail[w.n]:!missed(st(w))); snap();
  if(Q.prac){if(again)Q.fail[w.n]=1}else setS(w.n,Q.pl[k]); Q.res[w.n]??=k; Q.seen.add(w.n);
  if(again)Q.q.splice(Math.min(Q.i+4,Q.q.length),0,{n:w.n});
  Q.i++;Q.open=0;study();
}
function act(a,el){
  if(a==='quit'){memoNow();const b=Q.back||'home';$('.study')?.remove();Q=null;go(b)}
  if(a==='prev'&&Q.i){memoNow();Q.i--;study()}
  if(a==='next'){memoNow();intro(Q.q[Q.i]);Q.i++;study()}
  if(a==='know'){memoNow();const n=Q.q[Q.i];if(!known(by[n])){save('w'+n,{...P['w'+n],k:1});toast('之後只會偶爾考你這個字')}Q.i++;study()}
  if(a==='testnow'){const l=Q.q.map(n=>by[n]).filter(w=>!known(w));const p=!!Q.back,b=Q.back;G.do='test';start(shuf(l),p,b)}
  if(a==='open'&&!Q.open){const it=Q.q[Q.i];Q.open=1;Q.pl=plan(by[it.n],it.t);const s=$('.sheet');s.classList.add('off');setTimeout(()=>Q?.open&&study(),matchMedia('(prefers-reduced-motion:reduce)').matches?0:160)}
  if(a==='hint'){const it=Q.q[Q.i];el.outerHTML=`<p class="hintx" lang="ja">${esc(hintText(by[it.n],it.t)).replace(/\n/g,'<br>')}</p>`}
  if(a==='rate'){memoNow();rate(el.dataset.k)}
  if(a==='undo'&&Q.hist.length){memoNow();const h=Q.hist.pop(),b={...P['w'+h.n]};if(h.k)b.k=1;else delete b.k;P['w'+h.n]=b;setS(h.n,JSON.parse(h.s));Object.assign(Q,{i:h.i,q:h.q,res:h.res,fail:h.fail,open:0});study()}
  if(a==='again'){Q=null;start();if(!Q){$('.study').remove();go('home')}}
}

/* ---------- 名言小遊戲：只用原作台詞或使用者自己加的台詞 ---------- */
const hitOf=(w,x)=>[w.k,w.r,w.p==='動'?head(w).slice(0,-1):''].find(y=>y&&y.length>(w.p==='動'?1:0)&&plain(x).includes(y));
// 挖空時連同注音一起遮住
const gapHTML=(x,h)=>{const i=x.indexOf('{'+h+'|'),G='<span class="gap">？</span>';if(i>=0){const j=x.indexOf('}',i)+1;return ruby(x.slice(0,i))+G+ruby(x.slice(j))}const p=x.includes(h)?x:plain(x),k=p.indexOf(h);return ruby(p.slice(0,k))+G+ruby(p.slice(k+h.length))};
function game(){
  const pool=[];
  for(const n of Q.seen){const w=by[n];
    for(const q of w.q||[]){pool.push({w,q,hit:q.h,kind:'gap'});if(q.o)pool.push({w,q,kind:'who'})}
    for(const q of P['w'+n]?.q||[]){const h=hitOf(w,q.x);if(h)pool.push({w,q,hit:h,kind:'gap'})}}
  return pool.length?shuf(pool)[0]:null;
}
function finish(el){
  if(Q.g===undefined)Q.g=game();
  const c=k=>Object.values(Q.res).filter(x=>x===k).length,more=!Q.prac&&choose().l.length;
  let g='';
  if(Q.g){const {w,q,hit,kind}=Q.g;
    Q.go??=kind==='gap'?shuf([hit,...shuf(W.filter(x=>x.p===w.p&&x.n!==w.n&&head(x)!==hit&&!plain(q.x).includes(head(x)))).slice(0,3).map(head)]):shuf([q.who,...q.o]);
    const right=kind==='gap'?hit:q.who;
    g=`<div class="panel"><h2>名言小遊戲　${kind==='gap'?'填回缺少的字':'這是誰說的？'}</h2><div class="quote"><p lang="ja">「${kind==='gap'&&!Q.ga?gapHTML(q.x,hit):ruby(q.x)}」</p><div class="muted">${esc([kind==='gap'||Q.ga?q.who:'',q.from,q.at].filter(Boolean).join('，'))}　${w.q?.includes(q)?'原作台詞':'我加的'}</div></div>
    <div class="opts" lang="ja">${Q.go.map((o,i)=>`<button type="button" data-opt="${i}" ${Q.ga?'disabled':''} class="${Q.ga?o===right?'ok':Q.ga===o?'no':'':''}">${esc(o)}</button>`).join('')}</div></div>`}
  else g=chatHTML();
  el.innerHTML=`<div class="top"><button type="button" data-a="quit">回首頁</button><span style="flex:1"></span><button type="button" data-a="undo">上一步</button></div><div style="flex:1;overflow:auto"><h1 style="margin-top:20px">這回合完成了</h1><div class="res">${['x','t','o'].map(k=>`<div>${MARK[k]}<b>${c(k)}</b>${NAME[k]}</div>`).join('')}</div>${g}</div><div class="acts one"><button type="button" data-a="${more?'again':'quit'}">${more?'再考一回合':Q.back?'回今天的練習':'回首頁'}</button></div>`;
}

/* ---------- 沒有合適的台詞時，動漫朋友傳來的訊息 ---------- */
let CH=[];
const iso=()=>{const d=new Date;return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
function nextChat(){if(!left())S={...S,seen:[]};const c=CH.find(c=>c.to>=iso()&&!(S.seen||[]).includes(c.id));if(!c)return;Q.chat.push(c);save('settings',{...S,seen:[...(S.seen||[]),c.id]})}
const left=()=>CH.some(c=>c.to>=iso()&&!(S.seen||[]).includes(c.id));
function chatHTML(){
  if(!Q.chat){Q.chat=[];nextChat()}
  if(!Q.chat.length)return '';
  return `<div class="panel chat"><h2>動漫朋友傳來訊息</h2>${Q.chat.map((c,i)=>`<div class="bub"><p lang="ja">${ruby(c.x)}</p>${c.z?c.open?`<p class="zh">${esc(c.z)}</p>`:`<button type="button" class="tr" data-tr="${i}">看中文翻譯</button>`:''}${/^https:\/\//.test(c.u||'')?`<a href="${esc(c.u)}" target="_blank" rel="noopener">消息來源</a>`:''}</div>`).join('')}
  ${left()?'<button type="button" class="hint" data-chat="1">還有嗎？</button>':''}<p class="muted" style="margin-top:12px">這位朋友由 Claude 扮演，動漫消息會附上來源。</p></div>`;
}

/* ---------- 首頁 ---------- */
function home(){
  const {due}=stats(),t0=today(),cnt=Array(7).fill(0),wk='日一二三四五六';
  for(const w of W){const s=st(w);if(!s||!on(w))continue;const d=s.c?Math.max(0,Math.round((dt(s.c.due)-t0)/DAY)):0;if(d<7)cnt[d]++}
  const mx=Math.max(...cnt,1);G.do||=due.length?'test':'view';G.t||=uk()[0];
  main.innerHTML=`<h1>今天想做什麼？</h1>${hintBar()}
  <div class="deck"><i></i><i></i>${RING}<div class="front">
  <div class="pick" role="group" aria-label="要做什麼"><button type="button" data-do="view" aria-pressed="${G.do==='view'}"><b>看單字</b><span>慢慢看，不考試</span></button><button type="button" data-do="test" aria-pressed="${G.do==='test'}"><b>考試</b><span>${due.length?due.length+' 個待考':'用 ✕ △ ○ 作答'}</span></button></div>
  <h2>範圍</h2><div class="pick three" role="group" aria-label="範圍">${[['day','今天的進度'],['sec','選章節'],['rand','隨機']].map(([k,n])=>`<button type="button" data-sc="${k}" aria-pressed="${G.sc===k}"><b>${n}</b></button>`).join('')}</div>
  ${G.sc==='sec'?`<button type="button" class="tocb" data-toc="1"><span>${esc(scName())}</span><b>換章節</b></button>`:''}
  <div id="plan"></div></div></div><button type="button" class="panel logb" data-log="open"><span><b>今天的練習</b><small>${(t=>`看了 ${t.look.length} 個新單字，考了 ${t.x.length+t.t.length+t.o.length} 個${t.x.length?`，${t.x.length} 個想不起來`:''}`)(todayLog())}</small></span><b>查看</b></button>
  <section class="panel"><h2>接下來 7 天要複習的單字</h2>${cnt.map((c,i)=>`<div class="bar"><span>${i?i===1?'明天':'星期'+wk[new Date(t0+i*DAY).getDay()]:'今天'}</span><span class="trk"><i style="width:${c/mx*100}%"></i></span><span>${c} 個</span></div>`).join('')}</section>
  <section class="panel wide"><h2>各主題學過或已經會的單字</h2>${uk().map(t=>{const a=W.filter(w=>w.t===t),l=a.filter(w=>st(w)||known(w)).length;return `<div class="bar"><span>${esc(topic(t))}</span><span>${l} / ${a.length}</span><span class="trk"><i style="width:${l/a.length*100}%"></i></span></div>`}).join('')}</section>`;
  planBox();
}
function planBox(){
  const {l,fresh,raw,over}=choose(),n=l.length,left=stats().fresh.length;let t,more='';
  if(G.do==='view')t=n?fresh?`看 ${n} 個還沒學過的單字，看完再決定要不要考。`:`這個範圍都看過了，會再看一次這 ${n} 個單字。`:left?'今天的新單字都看完了。':'已收錄的單字都看過了，可以到「收錄」新增。';
  else t=n?raw?`這個範圍你還沒看過，會直接考 ${n} 個字。`:`考 ${n} 個${G.sc==='day'?'該複習的':'學過的'}單字，約 ${Math.max(1,Math.round(n*8/60))} 分鐘。`:over?(f=>f?`看過的單字今天都考過了，還有 ${f} 個沒看過，可以先看單字。`:'這個範圍的單字今天都考過了。')(W.filter(w=>inSc(w)&&!st(w)&&!known(w)).length):'現在沒有該複習的單字。可以先看單字，或選章節、隨機來考。';
  if(over)more='<button class="btn" type="button" id="allagain">還是要再考一次</button>';
  if(!n&&G.do==='view'&&left)more='<button class="btn" type="button" id="more">再多看 5 個新單字</button>';
  $('#plan').innerHTML=`<p>${t}</p><button class="btn pri" type="button" id="go" ${n?'':'disabled'}>${G.do==='view'?'開始看單字':'開始考試'}</button>${more}`;
}

/* ---------- 目錄：選章節 ---------- */
const scName=()=>G.t.includes('-')?topic(G.t):`整個 Chapter ${G.t} ${T._cn?.[G.t]?.ja||''}`;
function toc(){
  let el=$('.study');if(!el){el=document.createElement('div');el.className='study';document.body.append(el)}
  const ks=tkeys(),cnt=k=>W.filter(w=>w.t===k).length;
  el.innerHTML=`<div class="top"><button type="button" id="tocx">返回</button><span style="flex:1"></span><b>目錄</b></div><div class="toc"><p class="muted">灰色的單元還沒收錄單字，收錄後就可以點。</p>${[...new Set(ks.map(k=>k.split('-')[0]))].map(c=>{
    const a=ks.filter(k=>k.split('-')[0]===c),n=a.reduce((s,k)=>s+cnt(k),0),cn=T._cn?.[c]||{};
    return `<section><button type="button" class="tch" data-pick="${c}" ${n?'':'disabled'} aria-pressed="${G.t===c}"><span class="cn">Chapter <b>${c}</b></span><span><b lang="ja">${esc(cn.ja||'')}</b><small>${esc(cn.zh||'')}</small></span><small>${n?`整章 ${n} 個`:''}</small></button>${a.map(k=>{const m=cnt(k);return `<button type="button" class="tse" data-pick="${k}" ${m?'':'disabled'} aria-pressed="${G.t===k}"><i>${T[k].x?'＋':k.split('-')[1]}</i><span><b lang="ja">${esc(T[k].ja||topic(k))}</b> <small>${esc(T[k].zh||'')}</small></span><small>${m?m+' 個':'未收錄'}</small></button>`}).join('')}</section>`}).join('')}</div>`;
  el.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'center'});
}

/* ---------- 今天的練習 ---------- */
let LG='today';
function todayLog(){
  const t0=today(),r={x:[],t:[],o:[],look:[]};
  for(const w of W){const s=st(w);if(!s)continue;
    if(s.c?.last_review>=t0)r[lastX(s)>=t0?'x':s.l==='o'?'o':'t'].push(w);
    if(s.i>=t0&&!s.kn)r.look.push(w)}
  return r;
}
function log(){
  const t=todayLog(),wk=W.filter(weak),row=w=>`<button type="button" class="li two" data-see="${w.n}"><span><b lang="ja">${esc(head(w))}</b><small lang="ja">${w.k?esc(w.r):''}</small><br><small>${esc(w.m)}</small></span><small class="d">${status(w)}</small></button>`;
  const btn=k=>`<div class="row"><button type="button" class="btn" data-log="view-${k}">再看一次</button><button type="button" class="btn pri" data-log="test-${k}">再考一次</button></div>`;
  const sec=(k,mark,name,l)=>l.length?`<section class="panel grp"><h2>${mark}<span>${name}</span><span>${l.length} 個</span></h2>${btn(k)}<div>${l.map(row).join('')}</div></section>`:'';
  main.innerHTML=`<h1>練習紀錄</h1><div class="pick" style="margin-top:16px" role="group" aria-label="範圍"><button type="button" class="sm" data-log="today" aria-pressed="${LG==='today'}"><b>今天</b></button><button type="button" class="sm" data-log="weak" aria-pressed="${LG==='weak'}"><b>所有不熟的字</b></button></div>
  <p class="muted" style="margin-top:12px">${LG==='today'?'按過 ✕ 的字，就算後來答對，今天也會留在「想不起來」。':'按過 ✕ 的字會留在這裡，直到之後的日子答對為止。'}在這裡再考只是練習，不會改變原本的複習時間。</p>
  ${LG==='weak'?sec('x',MARK.x,'還不熟',wk)||'<p class="panel">目前沒有不熟的字。</p>':sec('x',MARK.x,'想不起來',t.x)+sec('t',MARK.t,'普通',t.t)+sec('o',MARK.o,'熟悉',t.o)+sec('look','','今天看的新單字',t.look)||'<p class="panel">今天還沒有練習。回「今天」選看單字或考試，做完就會出現在這裡。</p>'}`;
}

/* ---------- 單字列表 ---------- */
let L={q:'',t:'',f:'',max:200};
const status=w=>{const s=st(w);return !s?known(w)?'已經會了':'還沒學':isDue(s)?'待複習':when(s.c.due)};
const hits=()=>W.filter(w=>(!L.t||w.t===L.t)&&(!L.q||[w.k,w.r,w.m,w.n,P['w'+w.n]?.n].join(' ').includes(L.q))&&(!L.f||(L.f==='ck'?known(w):L.f==='new'?!st(w)&&!known(w):L.f==='note'?P['w'+w.n]?.n:L.f==='weak'?st(w)?.l==='x'||st(w)?.c?.lapses>1:w.q||P['w'+w.n]?.q?.length)));
function list(){
  main.innerHTML=`<h1>單字</h1><div class="flt"><input type="search" id="lq" placeholder="搜尋單字、讀音、意思、編號" aria-label="搜尋" value="${esc(L.q)}"><select id="lt" aria-label="主題"><option value="">所有主題</option>${uk().map(t=>`<option value="${t}" ${L.t===t?'selected':''}>${esc(topic(t))}</option>`).join('')}</select><select id="lf" aria-label="篩選">${[['','全部'],['new','還沒學'],['weak','常想不起來'],['note','有筆記'],['quote','有名言'],['ck','已經會了']].map(([v,n])=>`<option value="${v}" ${L.f===v?'selected':''}>${n}</option>`).join('')}</select></div><div class="panel" id="rows"></div>`;
  rows();
}
function rows(){const a=hits();$('#rows').innerHTML=a.slice(0,L.max).map(w=>`<button type="button" class="li" data-see="${w.n}"><small>${no(w.n)}</small><span><b lang="ja">${esc(head(w))}</b><small lang="ja">${w.k?esc(w.r):''}</small><br><small>${esc(w.m)}</small></span><small class="d">${status(w)}</small></button>`).join('')+(a.length>L.max?'<button class="btn" type="button" id="lmore" style="width:100%;margin-top:12px">顯示更多</button>':'')||'<p>沒有符合的單字，換個關鍵字或篩選試試。</p>'}
addEventListener('claude:export',e=>$('#rows')&&e.detail.setRows('#rows',W.map(w=>({編號:w.n,單字:head(w),讀音:w.r,重音:w.a.join(','),意思:w.m,狀態:status(w),筆記:P['w'+w.n]?.n||''}))));
function see(n){
  const w=by[n];let el=$('.study');if(!el){el=document.createElement('div');el.className='study';document.body.append(el)}
  el.innerHTML=`<div class="top"><button type="button" id="shut">返回</button><span style="flex:1"></span><button type="button" data-know="${n}">${P['w'+n]?.k?'取消已經會了':w.ck?'':'我已經會了'}</button>${st(w)?`<button type="button" data-reset="${n}">重新學</button>`:''}${col?`<button type="button" data-edit="${n}">修改</button>`:''}</div><div class="card">${RING}<div class="scr">${answerHTML(w)}</div></div>`;
}

/* ---------- 收錄：查詢進度、用照片新增、修改單字 ---------- */
let BASE=[],BT={},BQ='',OP=null;
function rebuild(){BASE=PACK?.words||[];BT=PACK?.topics||{};CH=PACK?.chat||[];T=BT;by={};for(const w of BASE)by[w.n]=w;W=[...BASE].sort((a,b)=>a.n-b.n)}
const runs=a=>{const o=[];for(const n of a){const l=o[o.length-1];if(l&&n===l[1]+1)l[1]=n;else o.push([n,n])}return o};
const rtxt=r=>r.map(([a,b])=>a===b?a:a+'–'+b).join('、');
function gaps(a,lo,hi){const h=new Set(a),o=[];for(let n=lo;n<=hi;n++)if(!h.has(n))o.push(n);return runs(o)}
function book(){
  const ks=tkeys(),chs=[...new Set(ks.map(k=>k.split('-')[0]))];
  main.innerHTML=`<h1>收錄</h1><div class="panel"><div class="nums two"><div><b>${W.length}</b>已收錄的單字</div><div><b>${uk().length}<small> / ${ks.length}</small></b>已收錄的單元</div></div>
  <input type="search" id="bq" placeholder="編號、單字或標題，例如 120" aria-label="查詢收錄狀況" value="${esc(BQ)}"><div id="bres"></div></div>
  <div class="panel"><h2>加入新單字</h2><p class="muted">匯入新的單字檔，新單字會加進來，原本的進度和筆記都會保留。${PACK?.made?'目前的單字檔日期：'+esc(PACK.made):''}</p>${FILE('匯入單字檔')}</div>
  ${chs.map(c=>{const a=W.filter(w=>w.t.split('-')[0]===c).map(w=>w.n).filter(n=>n<1e4),rg=T._ch?.[c],lo=rg?rg[0]:a[0],hi=rg?rg[1]:a[a.length-1],sp=hi-lo+1,miss=a.length?gaps(a,lo,hi):[],kc=ks.filter(k=>k.split('-')[0]===c),dn=kc.filter(k=>W.some(w=>w.t===k)).length;OP??=new Set(uk().map(k=>k.split('-')[0]));
    return `<details class="panel chap" data-ch="${esc(c)}" ${OP.has(c)?'open':''}><summary><span><b>Chapter ${esc(c)} ${esc(T._cn?.[c]?.ja||'')}</b><small>${esc(T._cn?.[c]?.zh||'')}</small></span><small>${dn} / ${kc.length} 單元</small></summary>${a.length?`<div class="strip" role="img" aria-label="已收錄 ${rtxt(runs(a))}">${runs(a).map(([x,y])=>`<i style="left:${(x-lo)/sp*100}%;width:${(y-x+1)/sp*100}%"></i>`).join('')}</div><div class="ends"><span>${lo}</span><span>${rg?`${a.length} / ${sp} 個`:a.length+' 個'}</span><span>${hi}</span></div>`:''}
    ${kc.map(k=>{const b=W.filter(w=>w.t===k).map(w=>w.n),pg=T[k].p?`第 ${T[k].p[0]===T[k].p[1]?T[k].p[0]:T[k].p.join('–')} 頁`:'';return `<button type="button" class="sec" data-sec="${k}"><span><b>${esc(topic(k))}</b><small>${esc(T[k].zh||'')}</small></span><small>${b.length?`${b.length} 個<br>${rtxt(runs(b.filter(n=>n<1e4)))||pg}`:'還沒收錄'+(pg&&'<br>'+pg)}</small></button>`}).join('')}
    ${miss.length?`<p class="muted" style="margin-top:12px">還沒收錄的編號：${rtxt(miss)}</p>`:''}</details>`}).join('')}`;
  main.querySelectorAll('.chap').forEach(x=>x.ontoggle=()=>x.open?OP.add(x.dataset.ch):OP.delete(x.dataset.ch));
  bres();
}
function bres(){
  const el=$('#bres');if(!el)return;if(!BQ){el.innerHTML='';return}
  if(/^\d+$/.test(BQ)){const w=by[BQ];el.innerHTML=w?`<p class="found"><b>No. ${w.n} 已收錄</b></p><button type="button" class="sec" data-see="${w.n}"><span><b lang="ja">${esc(head(w))}</b><small>${esc(w.m)}</small></span><small>${esc(topic(w.t))}</small></button>`:`<p class="found"><b>No. ${esc(BQ)} 還沒收錄</b></p>`;return}
  const q=BQ.toLowerCase(),s=tkeys().filter(k=>(topic(k)+(T[k].zh||'')).toLowerCase().includes(q)),w=W.filter(w=>[w.k,w.r,w.m].join(' ').includes(BQ));
  el.innerHTML=s.map(k=>{const c=W.filter(w=>w.t===k).length;return `<button type="button" class="sec" data-sec="${k}"><span><b>${esc(topic(k))}</b></span><small>${c?'已收錄 '+c+' 個':'還沒收錄'+(T[k].p?'，第 '+T[k].p[0]+' 頁起':'')}</small></button>`}).join('')+w.slice(0,20).map(w=>`<button type="button" class="sec" data-see="${w.n}"><span><b lang="ja">${esc(head(w))}</b><small>${esc(w.m)}</small></span><small>No. ${w.n}</small></button>`).join('')||'<p class="found"><b>沒有找到，可能還沒收錄。</b></p>';
}
const bal=s=>(s.match(/\{/g)||[]).length===(s.match(/\{[^{}|]+\|[^{}|]*\}/g)||[]).length&&(s.match(/\[/g)||[]).length===(s.match(/\]/g)||[]).length;
/* 修改一個字 */
let ED=null;
function edit(o){
  ED=o;const w=o.w;let el=$('.study');if(!el){el=document.createElement('div');el.className='study';document.body.append(el)}
  const f=(id,l,v,ja,big)=>`<label for="e_${id}">${l}${big?`<textarea id="e_${id}" ${ja?'lang="ja"':''}>${esc(v)}</textarea>`:`<input type="text" id="e_${id}" ${ja?'lang="ja"':''} value="${esc(v)}">`}</label>`;
  el.innerHTML=`<div class="top"><button type="button" data-book="edx">取消</button><span style="flex:1"></span><b>${w.n<1e4?'No. '+w.n:'補充'}</b></div><div class="card"><form class="scr eform" id="eform">
  ${f('k','漢字寫法（沒有漢字就留空）',w.k,1)}${f('r','讀音',w.r,1)}${f('a','重音數字，多種用逗號分開',(w.a||[]).join(','))}${f('p','詞性',w.p)}${f('m','中文意思',w.m)}${f('s','例句',w.s,1,1)}<p class="muted">例句寫法：{漢字|かな} 會變成注音，單字本身用 [ ] 包起來。</p>${f('z','例句中譯',w.z,0,1)}${f('t','單元，例如 1-1',o.t||'')}
  <button class="btn pri">儲存</button></form></div>`;
}
async function edSave(){
  const v=k=>$('#e_'+k).value.trim(),t=v('t').replace(/\s/g,''),s=v('s');
  if(!/^[1-9]\d*-[1-9]\d*$/.test(t))return toast('單元請寫成 1-1 這樣的格式');if(!v('r')||!v('m'))return toast('讀音和意思不能空白');if(!bal(s))return toast('例句的 { | } 或 [ ] 沒有成對');
  const w={...ED.w,k:v('k'),r:v('r'),a:v('a').split(/[,，、\s]+/).filter(x=>/^\d+$/.test(x)).map(Number),p:v('p')||'名',m:v('m'),s,z:v('z')};delete w.as;
  w.t=t;w.ed=1;PACK={...PACK,words:[...PACK.words.filter(x=>x.n!==w.n),w]};
  try{await put('kv',[['pack',PACK]]);rebuild();toast('已儲存');see(w.n)}catch{fail()}
}
function bookClick(b,d){
  if(d.edit)edit({w:by[d.edit],t:by[d.edit].t});
  else if(d.sec){L={...L,q:'',t:d.sec,f:''};go('list')}
  else if(d.book==='edx')see(ED.w.n);
  else return false;
  return true;
}
document.addEventListener('submit',e=>{if(e.target.id==='eform'){e.preventDefault();edSave()}});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='bq'){BQ=t.value.trim();bres()}});

/* ---------- 匯入與備份 ---------- */
const FILE=t=>`<label class="btn pri file">${t}<input type="file" class="imp" accept=".json,application/json"></label>`;
const phone=/iPhone|iPad|iPod/.test(navigator.userAgent), app=navigator.standalone===true||matchMedia('(display-mode:standalone)').matches;
const HOW='<ol class="how"><li>按 Safari 下方的「分享」按鈕</li><li>選「加入主畫面」，再按「加入」</li><li>從主畫面的圖示打開，在那裡匯入單字</li></ol>';
function hintBar(){
  if(phone&&!app)return `<div class="panel"><h2>請從主畫面的圖示使用</h2><p>在 Safari 裡的進度，和主畫面圖示裡的進度是分開的，而且可能會被系統清掉。</p>${HOW}</div>`;
  const n=Object.values(P).filter(p=>p.s||p.n||p.q).length,old=Date.now()-(S.bk||S.t0||Date.now())>7*DAY;
  return n&&old?`<div class="panel bk"><span>${S.bk?'超過 7 天沒有備份了':'還沒有備份過進度'}</span><button type="button" class="btn" data-bk="1">匯出備份</button></div>`:'';
}
function empty(){
  document.querySelector('nav').hidden=true;
  main.innerHTML=`<h1>日文單字卡</h1><div class="deck"><i></i><i></i>${RING}<div class="front">${phone&&!app?`<h2>先加入主畫面</h2>${HOW}<p class="muted">一定要從圖示打開後再匯入，進度才會好好留著。</p>`:`<h2>還沒有單字</h2><p style="margin:10px 0 4px">選擇單字檔（japanese-words.json），匯入一次就好。</p>${FILE('匯入單字')}<p class="muted" style="margin-top:14px">檔案只會存在這支手機裡，不會上傳到任何地方。</p>`}</div></div>`;
}
async function importFile(f){
  let x;try{x=JSON.parse(await f.text())}catch{return toast('讀不了這個檔案，請確認選的是單字檔或備份檔',5e3)}
  if(Array.isArray(x?.words)&&x.topics){ // 單字檔
    const ok=x.words.filter(w=>w&&w.n>0&&typeof w.r==='string'&&typeof w.m==='string'&&typeof w.s==='string'&&typeof w.t==='string'&&Array.isArray(w.a));
    if(!ok.length)return toast('這個單字檔裡沒有單字',5e3);
    const m={},had=PACK?.words.length||0;for(const w of PACK?.words||[])m[w.n]=w;for(const w of ok)if(!m[w.n]?.ed)m[w.n]=w; // 自己改過的字不覆蓋
    const next={type:'tango-words',made:String(x.made||''),topics:x.topics,chat:Array.isArray(x.chat)?x.chat:[],words:Object.values(m)};
    try{await put('kv',[['pack',next]])}catch{return fail()}
    PACK=next;OP=null;rebuild();if(!S.t0)save('settings',{...S,t0:Date.now()});navigator.storage?.persist?.().catch(()=>{});
    document.querySelector('nav').hidden=false;go('home');toast(had?`已匯入，新增 ${W.length-had} 個單字，共 ${W.length} 個`:`已匯入 ${W.length} 個單字`,5e3);
  }else if(x?.words&&typeof x.words==='object'){ // 備份檔
    if(!PACK)return toast('這是備份檔。請先匯入單字檔，再匯入備份',5e3);
    IMP=x;go('set');$('#impask').innerHTML=`<p style="margin-top:12px">備份裡有 ${Object.keys(x.words).length} 個單字的紀錄，會蓋過手機上相同單字的紀錄。</p><button class="btn pri" type="button" id="impgo" style="margin-top:8px">確定匯入</button>`;$('#impask').scrollIntoView({block:'center'});
  }else toast('這不是單字檔或備份檔',5e3);
}
async function backup(){
  const {u,...s}=S,d=iso(),txt=JSON.stringify({type:'tango-backup',v:1,made:d,settings:s,words:P}),name=`japanese-backup-${d}.json`;
  const done=()=>{save('settings',{...S,bk:Date.now()});toast('備份檔已匯出');if(view==='home'&&!$('.study'))home()};
  const f=new File([txt],name,{type:'application/json'});
  if(phone&&navigator.canShare?.({files:[f]})){try{await navigator.share({files:[f]});return done()}catch(e){if(e.name==='AbortError')return toast('沒有匯出備份')}}
  const l=document.createElement('a');l.href=URL.createObjectURL(f);l.download=name;document.body.append(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(l.href),6e4);done();
}

/* ---------- 設定 ---------- */
function sett(){
  main.innerHTML=`<h1>設定</h1><div class="panel set"><label for="s1">每天幾個新單字<input type="number" id="s1" min="0" max="100" inputmode="numeric" value="${S.perDay}"></label><label for="s2">一回合幾張<select id="s2">${[5,10,15,20].map(n=>`<option ${n===S.round?'selected':''}>${n}</option>`).join('')}</select></label><label for="s3">新單字的順序<select id="s3"><option value="book">照書的順序</option><option value="rand" ${S.order==='rand'?'selected':''}>隨機</option></select></label><p class="muted">新單字越多，之後每天要複習的就越多。覺得太多時，把新單字調成 0，先把複習消化完。</p></div>
  <div class="panel set chk"><h2>要背哪些主題</h2>${uk().map(t=>`<label for="t${t}"><span>${esc(topic(t))} <span class="muted">${W.filter(w=>w.t===t).length} 個</span></span><input type="checkbox" id="t${t}" data-t="${t}" ${S.off.includes(t)?'':'checked'}></label>`).join('')}</div>
  <div class="panel"><h2>備份</h2><p class="muted">進度只存在這支手機裡。建議每週匯出一次，存到 iCloud 雲碟或傳到電腦。${S.bk?'上次備份：'+new Date(S.bk).toLocaleDateString('zh-TW'):'還沒有備份過。'}</p><div class="row"><button class="btn pri" type="button" data-bk="1">匯出備份</button><label class="btn file" style="margin:0">匯入備份<input type="file" class="imp" accept=".json,application/json"></label></div><div id="impask"></div></div>
  <div class="panel"><h2>重音數字怎麼看</h2><p>數字代表從第幾拍之後音調下降。<br>0：第一拍低，後面高，不下降。<br>1：第一拍高，之後下降。<br>2 以上：高到那一拍為止，之後下降。</p></div>
  <div class="panel"><h2>資料來源</h2><p class="muted">重音資料來自 <a href="https://github.com/mifunetoshiro/kanjium" target="_blank" rel="noopener">Kanjium</a>（CC BY-SA 4.0，已整理成只含數字的格式）。複習排程使用 ts-fsrs。</p></div>
  <div class="panel"><h2>電腦鍵盤</h2><p>看單字時，空白鍵或 → 是下一個，← 是上一個。考試時，空白鍵翻開，1 是 ✕，2 是 △，3 是 ○。Z 回上一步。</p></div>`;
}

/* ---------- 操作 ---------- */
let tm;function toast(t,ms=2500){const n=$('#note');n.textContent=t;n.hidden=false;clearTimeout(tm);tm=setTimeout(()=>n.hidden=true,ms)}
const refresh=()=>({home,list:rows,book,log,set:sett})[view]();
function go(v){view=v;document.querySelectorAll('nav button').forEach(b=>b.dataset.go===(v==='log'?'home':v)?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));({home,list,book,log,set:sett})[v]();scrollTo(0,0)}
let mt;function memoNow(){clearTimeout(mt);const m=$('#memo');if(!m)return;const id='w'+m.dataset.w,v=m.value;if(v===(P[id]?.n||''))return;const b={...P[id]};if(v.trim())b.n=v;else delete b.n;save(id,b);document.querySelector('[data-tab=n]')?.classList.toggle('has',!!v.trim())}
addEventListener('pagehide',memoNow);document.addEventListener('visibilitychange',()=>{if(document.hidden)memoNow();else if(ready&&view==='home')home()});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!ready)return;const d=b.dataset;
  if(d.go)go(d.go);
  else if(d.a)act(d.a,b);
  else if(d.do){G.do=d.do;home()}
  else if(d.sc){G.sc=d.sc;home();if(d.sc==='sec')toc()}
  else if(d.toc)toc();
  else if(d.pick){G.t=d.pick;$('.study').remove();home()}
  else if(b.id==='tocx')$('.study').remove();
  else if(d.log){if(d.log==='open')go('log');else if(d.log==='today'||d.log==='weak'){LG=d.log;log()}else{const [m,k]=d.log.split('-'),t=todayLog(),l=LG==='weak'?W.filter(weak):t[k];G.do=m;start(m==='test'?shuf(l):l,1,'log')}}
  else if(b.id==='go')start();
  else if(b.id==='allagain'){G.all=1;start()}
  else if(b.id==='more'){extra+=5;home()}
  else if(b.id==='lmore'){L.max+=200;rows()}
  else if(d.see)see(d.see);
  else if(b.id==='shut'){memoNow();$('.study').remove();refresh()}
  else if(d.reset){if(b.textContent==='確定重新學？'){setS(d.reset,null);$('.study').remove();refresh();toast('已清除這個字的進度，筆記還在')}else b.textContent='確定重新學？'}
  else if(d.know&&b.textContent){const id='w'+d.know,c={...P[id]};if(c.k)delete c.k;else c.k=1;save(id,c);see(d.know)}
  else if(d.tr){Q.chat[d.tr].open=1;finish($('.study'))}
  else if(d.chat==='1'){nextChat();finish($('.study'))}
  else if(bookClick(b,d)){}
  else if(d.tab){const p=document.querySelector(`[data-pane=${d.tab}]`);p.hidden=!p.hidden;b.setAttribute('aria-expanded',!p.hidden);if(!p.hidden)p.scrollIntoView({block:'nearest'})}
  else if(d.moreq)b.closest('[data-pane]').innerHTML=quotesHTML(by[d.moreq],1);
  else if(d.delq){const id='w'+d.w,c={...P[id],q:P[id].q.filter((_,i)=>i!=d.delq)};if(!c.q.length)delete c.q;save(id,c);b.closest('[data-pane]').innerHTML=quotesHTML(by[d.w])}
  else if(d.opt){Q.ga=Q.go[d.opt];finish($('.study'))}
  else if(d.bk)backup();
  else if(b.id==='impgo'&&IMP){const x=IMP;IMP=null;const l=Object.entries(x.words).filter(([i,v])=>/^w\d+$/.test(i)&&v&&typeof v==='object');for(const [i,v] of l)P[i]=v;S={...S,...x.settings,u:Date.now()};Promise.all([put('p',l),put('kv',[['settings',S]])]).then(()=>{go('set');toast('已匯入備份')}).catch(fail)}
});
let IMP=null;
document.addEventListener('submit',e=>{const f=e.target;if(!f.dataset.addq)return;e.preventDefault();const id='w'+f.dataset.addq,x=$('#qx').value.trim().replace(/^「|」$/g,'');if(!x)return;save(id,{...P[id],q:[...(P[id]?.q||[]),{x,who:$('#qwho').value.trim(),from:$('#qfrom').value.trim()}]});toast(hitOf(by[f.dataset.addq],x)?'已儲存，之後考到這個字會用這句出填空題':'已儲存。句子裡沒有找到這個單字，所以只會顯示，不會拿來出題',5e3);document.querySelector('[data-tab=q]').classList.add('has');f.parentNode.innerHTML=quotesHTML(by[f.dataset.addq])});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='memo'){clearTimeout(mt);mt=setTimeout(memoNow,700)}if(t.id==='lq'){L.q=t.value.trim();rows()}});
document.addEventListener('change',async e=>{const t=e.target,b={...S};
  if(t.classList.contains('imp')){const f=t.files[0];t.value='';if(f)importFile(f);return}
  if(t.id==='lt'){L.t=t.value;return rows()} if(t.id==='lf'){L.f=t.value;return rows()}
  if(t.id==='s1')t.value=b.perDay=Math.max(0,Math.min(100,Math.round(+t.value||0)));
  else if(t.id==='s2')b.round=+t.value; else if(t.id==='s3')b.order=t.value;
  else if(t.dataset.t)b.off=t.checked?b.off.filter(x=>x!==t.dataset.t):[...b.off,t.dataset.t];
  else return;
  save('settings',b);toast('已儲存')});
document.addEventListener('keydown',e=>{if(!Q||/INPUT|TEXTAREA/.test(e.target.tagName)||e.metaKey||e.ctrlKey||e.repeat)return;const k=e.key;
  if(k===' '||k==='Enter'){if(e.target.closest?.('.tabs,.opts,.top,.hint'))return;const b=$('.sheet')||$('[data-a=next]')||$('.acts.one button');if(b){e.preventDefault();b.click()}else if(Q.open)e.preventDefault()}
  else if(Q.view&&/^Arrow(Left|Right)$/.test(k))$(`[data-a=${k==='ArrowLeft'?'prev':'next'}]`)?.click();
  else if(Q.open&&'123'.includes(k))$(`[data-k=${'xto'[k-1]}]`)?.click();
  else if(k.toLowerCase()==='z')$('[data-a=undo]')?.click()});

/* ---------- 啟動 ---------- */
(async()=>{
  try{IDB=await openDB();const [kv,p]=await Promise.all([all('kv'),all('p')]);PACK=kv.pack||null;S={...S,...kv.settings};P=p}
  catch{$('#boot').textContent='這個瀏覽器不能儲存資料。請關閉私密瀏覽，再重新打開。';return}
  rebuild();ready=true;PACK?go('home'):empty();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
}
