{
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let TD=null,TM=null,tdLoading=null,tmLoading=null,mode='van';
const loadTD=()=>tdLoading||(tdLoading=fetch('baro-talents.json?v=2026120302').then(r=>r.json()).then(j=>TD=j).catch(()=>{tdLoading=null;return null}));
const loadTM=()=>tmLoading||(tmLoading=fetch('baro-talents-mods.json?v=2026120302').then(r=>r.json()).then(j=>TM=j).catch(()=>{tmLoading=null;return null}));
const TA=()=>mode==='mod'&&TM?TM:TD;
const lc=k=>String(k).toLowerCase();
const hasT=(c,k)=>c.talents.some(x=>lc(x)===lc(k));
window.baroEdLoad=loadTD;

/* ---------- Dateiformat ---------- */
const streamTo=async(u8,ts)=>new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ts)).arrayBuffer());
const gunzip=u8=>streamTo(u8,new DecompressionStream('gzip'));
const gzip=u8=>streamTo(u8,new CompressionStream('gzip'));
function unpack(u8){
 const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);let p=0;const files=[];
 while(p<u8.length){
  const nl=dv.getInt32(p,true);p+=4;if(nl<=0||nl>500)throw new Error('Unbekanntes Save-Format.');
  let name='';for(let i=0;i<nl;i++){name+=String.fromCharCode(dv.getUint16(p,true));p+=2}
  const cl=dv.getInt32(p,true);p+=4;if(cl<0||p+cl>u8.length)throw new Error('Save-Datei ist beschädigt.');
  files.push({name,data:u8.slice(p,p+cl)});p+=cl;
 }
 return files;
}
function pack(files){
 let size=0;files.forEach(f=>size+=8+f.name.length*2+f.data.length);
 const out=new Uint8Array(size),dv=new DataView(out.buffer);let p=0;
 for(const f of files){dv.setInt32(p,f.name.length,true);p+=4;for(let i=0;i<f.name.length;i++){dv.setUint16(p,f.name.charCodeAt(i),true);p+=2}
  dv.setInt32(p,f.data.length,true);p+=4;out.set(f.data,p);p+=f.data.length}
 return out;
}
const parseXML=u8=>{const d=new DOMParser().parseFromString(new TextDecoder('utf-8').decode(u8),'application/xml');if(d.getElementsByTagName('parsererror').length)throw new Error('XML im Spielstand konnte nicht gelesen werden.');return d};
const writeXML=d=>new TextEncoder().encode('﻿<?xml version="1.0" encoding="utf-8"?>\n'+new XMLSerializer().serializeToString(d.documentElement));
const kid=(el,tag)=>el?[...el.children].find(c=>c.tagName===tag)||null:null;
const kids=(el,tag)=>el?[...el.children].filter(c=>c.tagName===tag):[];

/* ---------- Zustand ---------- */
let S=null; // {files,gsIdx,gs,camp,cd,cdName,base,chars:[]}
let dl=null;
try{if(window.claude&&typeof window.claude.use==='function')window.claude.use('downloads').then(d=>{dl=d;hint()}).catch(()=>{})}catch(e){}
function hint(){$('beSaveHint').textContent=dl?'Du bekommst eine ZIP-Datei. Entpacken und die Datei(en) darin in denselben Ordner wie das Original legen, dann die Kampagne im Spiel laden.':'Die neue(n) Datei(en) in denselben Ordner wie das Original legen und die Kampagne im Spiel laden.'}
const LOCKS=['beCamp','beSet','beCrewCard','beSave'];
const lock=on=>LOCKS.forEach(id=>$(id).classList.toggle('locked',on));

const FAC_DEFAULT=['coalition','separatists','huskcult','clowns','descendants'];
const SET_LABEL={RadiationEnabled:'Strahlung (Jove-Strahlung rückt vor)',MaxMissionCount:'Max. Missionen gleichzeitig',WorldHostility:'Feindseligkeit der Welt',CrewVitalityMultiplier:'Lebenskraft der Crew',NonCrewVitalityMultiplier:'Lebenskraft anderer Charaktere',OxygenMultiplier:'Sauerstoff-Vorrat',FuelMultiplier:'Treibstoff-Haltbarkeit',MissionRewardMultiplier:'Missionsbelohnung',ExperienceRewardMultiplier:'Erfahrung (EP)',ShopPriceMultiplier:'Shop-Preise',ShipyardPriceMultiplier:'Werft-Preise',RepairFailMultiplier:'Reparatur-Fehlschläge',ShowHuskWarning:'Husk-Warnung anzeigen',PatdownProbability:'Leibesvisitationen'};
const SET_SKIP=new Set(['PresetName','TutorialEnabled','StartItemSet','StartingBalanceAmount']);
const ENUMS={WorldHostility:[['Low','Niedrig'],['Medium','Mittel'],['High','Hoch'],['Hellish','Höllisch']],PatdownProbability:[['Off','Aus'],['Low','Selten'],['Medium','Mittel'],['High','Häufig']]};
const SRC_LBL={sp:'Crew',bot:'Bot',player:'Spieler'};
const facName=k=>TD&&TD.factions[k]||k;
const skName=k=>TD&&TD.skills[k]||k;
const tal=k=>{const a=TA(),b=a===TD?TM:TD;for(const d of [a,b])if(d){const t=d.talents[k]||d.talents[lc(k)];if(t)return t}return null};
const talName=k=>{const t=tal(k);return t?t.n:k};

/* ---------- Laden ---------- */
async function load(fileList){
 const msg=$('beLoadMsg');msg.className='msg';msg.textContent='Lese Spielstand …';
 try{
  await Promise.all([loadTD(),loadTM()]);
  const fs=[...fileList];const saveF=fs.find(f=>/\.save$/i.test(f.name)),cdF=fs.find(f=>/\.xml$/i.test(f.name));
  if(!saveF)throw new Error('Bitte die .save-Datei auswählen (bei Mehrspieler zusammen mit der CharacterData.xml).');
  const files=unpack(await gunzip(new Uint8Array(await saveF.arrayBuffer())));
  const gsIdx=files.findIndex(f=>f.name.toLowerCase()==='gamesession.xml');
  if(gsIdx<0)throw new Error('Keine gamesession.xml im Spielstand gefunden.');
  const gs=parseXML(files[gsIdx].data),root=gs.documentElement;
  if(root.tagName!=='Gamesession')throw new Error('Das sieht nicht nach einem Barotrauma-Spielstand aus.');
  const camp=kid(root,'SinglePlayerCampaign')||kid(root,'MultiPlayerCampaign');
  if(!camp)throw new Error('In diesem Spielstand ist keine Kampagne.');
  const mp=camp.tagName==='MultiPlayerCampaign';
  let cd=null;
  if(cdF){cd=parseXML(new Uint8Array(await cdF.arrayBuffer()));if(cd.documentElement.tagName!=='CharacterData')throw new Error(cdF.name+' ist keine CharacterData-Datei.')}
  const base=saveF.name.replace(/\.save$/i,'');
  S={files,gsIdx,gs,root,camp,mp,cd,base,chars:[]};
  // Charaktere
  const add=(el,src,wallet,owner)=>{
   const job=kid(el,'job');let tl=kid(el,'Talents');
   S.chars.push({el,src,wallet,owner,job,talEl:tl,talents:tl?kids(tl,'Talent').map(t=>t.getAttribute('identifier')):[],orig:null,added:0});
  };
  if(mp){kids(kid(camp,'bots'),'Character').forEach(c=>add(c,'bot'));
   if(cd)kids(cd.documentElement,'CharacterCampaignData').forEach(d=>{const c=kid(d,'Character');if(c)add(c,'player',kid(d,'Wallet'),d.getAttribute('name'))});}
  else kids(kid(camp,'crew'),'Character').forEach(c=>add(c,'sp'));
  S.chars.forEach(c=>c.orig=c.talents.slice());
  {const pk0=(root.getAttribute('selectedcontentpackagenames')||'').split('|').filter(Boolean);mode=TM&&pk0.some(n=>/baroverhaul|jobsextended|acolyte|diver job|husk job|abnormalities/i.test(n))?'mod':'van';$('beMode').value=mode;$('beMode').querySelector('[value=mod]').disabled=!TM}
  render();
  lock(false);
  $('beName').value=base+' bearbeitet';
  const pk=(root.getAttribute('selectedcontentpackagenames')||'').split('|').filter(Boolean);
  msg.className='msg ok';
  msg.textContent=`Geladen: ${mp?'Mehrspieler':'Einzelspieler'}-Kampagne · U-Boot ${root.getAttribute('submarine')||'?'} · Version ${root.getAttribute('version')||'?'} · ${S.chars.length} Charaktere`+(mp&&!cd?' · Tipp: CharacterData.xml mit auswählen, dann sind auch die Spielercharaktere dabei.':'');
  const map=kid(camp,'map'),li=map&&map.getAttribute('currentlocation'),loc=map&&kids(map,'location').find(l=>l.getAttribute('i')===li);
  $('beInfo').textContent=`Standort: ${loc&&loc.getAttribute('name')||'?'} · ${pk.length>2?pk.length-1+' Inhaltspakete/Mods aktiv':'Inhalte: '+(pk.join(', ')||'Vanilla')}`;
 }catch(e){S=null;lock(true);msg.className='msg bad';msg.textContent='Fehler: '+(e&&e.message||'Datei konnte nicht gelesen werden.')}
}

/* ---------- Anzeige ---------- */
function metaEl(){let m=kid(S.camp,'Metadata');if(!m){m=S.gs.createElement('Metadata');S.camp.appendChild(m)}return m}
function repEntries(){
 const m=kid(S.camp,'Metadata');const found={};
 kids(m,'Data').forEach(d=>{const k=d.getAttribute('key')||'';if(k.startsWith('reputation.faction.'))found[k.slice(19)]=d});
 const pk=S.root.getAttribute('selectedcontentpackagenames')||'';
 const keys=FAC_DEFAULT.filter(f=>f!=='descendants'||/home\s*&\s*harbor/i.test(pk)||found[f]);
 Object.keys(found).forEach(k=>{if(!keys.includes(k))keys.push(k)});
 return keys.map(k=>({k,el:found[k]||null}));
}
function render(){
 const w=kid(S.camp,'Wallet');
 $('beMoney').value=w?w.getAttribute('balance'):'';$('beMoney').disabled=!w;
 $('beMoneyNow').textContent=w?'aktuell '+Number(w.getAttribute('balance')).toLocaleString('de-AT'):'Keine Bank im Spielstand gefunden.';
 $('beRep').innerHTML=repEntries().map(({k,el})=>{const v=el?Math.round(parseFloat(el.getAttribute('value'))*10)/10:'';
  return `<div class="frow"><label for="beRep_${esc(k)}">${esc(facName(k))}</label><input id="beRep_${esc(k)}" class="beRepIn" data-k="${esc(k)}" type="number" min="-100" max="100" step="1" value="${esc(v)}" placeholder="Start"></div>`}).join('');
 const st=kid(S.camp,'campaignsettings');
 $('beSettings').innerHTML=st?[...st.attributes].filter(a=>!SET_SKIP.has(a.name)).map(a=>{
  const id='beSet_'+a.name,lbl=esc(SET_LABEL[a.name]||a.name),v=a.value;
  let ctl;
  if(/^(true|false)$/i.test(v))ctl=`<label class="bchk"><input type="checkbox" id="${id}" data-a="${esc(a.name)}" class="beSetIn"${/^true$/i.test(v)?' checked':''}> an</label>`;
  else if(ENUMS[a.name]||!/^-?[\d.]+$/.test(v)){const o=(ENUMS[a.name]||[]).slice();if(!o.some(x=>x[0]===v))o.push([v,v]);ctl=`<select id="${id}" data-a="${esc(a.name)}" class="beSetIn">${o.map(([x,l])=>`<option value="${esc(x)}"${x===v?' selected':''}>${esc(l)}</option>`).join('')}</select>`}
  else{const isInt=/^-?\d+$/.test(v);ctl=`<input id="${id}" data-a="${esc(a.name)}" class="beSetIn" type="number" step="${isInt?1:0.05}" min="0" value="${esc(isInt?v:Math.round(parseFloat(v)*100)/100)}">`}
  return `<div class="frow"><label for="${id}">${lbl}</label>${ctl}${/Multiplier$/.test(a.name)?'<small>Faktor, 1 = normal</small>':''}</div>`;
 }).join(''):'<p class="hint">Keine Einstellungen gefunden.</p>';
 renderCrew();
}
function jobId(c){return c.job?(c.job.getAttribute('identifier')||'').toLowerCase():''}
function jobName(c){const j=jobId(c);const t=(TA()&&TA().jobs.find(x=>x.id===j))||(TD&&TD.jobs.find(x=>x.id===j))||(TM&&TM.jobs.find(x=>x.id===j));return t?t.n:(c.job&&c.job.getAttribute('name'))||j||'?'}
function renderCrew(){
 const open=new Set([...document.querySelectorAll('.bch[open]')].map(d=>+d.dataset.i));
 $('beCrew').innerHTML=S.chars.length?S.chars.map((c,i)=>{
  const el=c.el,dead=el.getAttribute('permanentlydead')==='true';
  const skills=c.job?kids(c.job,'skill'):[];
  return `<details class="bch" data-i="${i}"${open.has(i)?' open':''}><summary><b>${esc(el.getAttribute('name'))}</b><small>${esc(jobName(c))} · ${c.talents.length} Talente · ${esc(Number(el.getAttribute('experiencepoints')||0).toLocaleString('de-AT'))} EP</small><span class="t bp">${SRC_LBL[c.src]}${c.owner&&c.owner!==el.getAttribute('name')?': '+esc(c.owner):''}</span>${dead?'<span class="bdead">tot</span>':''}</summary>
  <div class="bchb">
   <div class="vgrid">
    <div class="frow"><label for="beN${i}">Name</label><input id="beN${i}" data-i="${i}" data-f="name" type="text" maxlength="40" value="${esc(el.getAttribute('name'))}"${c.src==='player'?' disabled title="Spielernamen kommen vom Steam-Konto"':''}></div>
    <div class="frow"><label for="beX${i}">Erfahrung (EP)</label><input id="beX${i}" data-i="${i}" data-f="experiencepoints" type="number" min="0" step="1" value="${esc(el.getAttribute('experiencepoints')||0)}"></div>
    <div class="frow"><label for="beT${i}">Zusätzliche Talentpunkte</label><input id="beT${i}" data-i="${i}" data-f="additionaltalentpoints" type="number" min="0" step="1" value="${esc(el.getAttribute('additionaltalentpoints')||0)}"></div>
    ${c.wallet?`<div class="frow"><label for="beW${i}">Eigenes Geld</label><input id="beW${i}" data-i="${i}" data-f="wallet" type="number" min="0" step="1" value="${esc(c.wallet.getAttribute('balance')||0)}"></div>`:''}
    ${dead?`<div class="frow"><span>Permanent tot</span><label class="bchk"><input type="checkbox" data-i="${i}" data-f="revive"> wiederbeleben</label></div>`:''}
   </div>
   <h4>Skills</h4>
   <div class="vgrid">${skills.map((s,si)=>`<div class="frow"><label for="beS${i}_${si}">${esc(skName(s.getAttribute('identifier')))}</label><input id="beS${i}_${si}" class="beSk" data-i="${i}" data-s="${si}" type="number" min="0" max="200" step="1" value="${esc(Math.round(parseFloat(s.getAttribute('level'))||0))}"></div>`).join('')||'<p class="hint">Keine Skills gefunden.</p>'}</div>
   <div class="tools"><button class="btn" data-act="sk100" data-i="${i}">Skills auf 100</button></div>
   <h4>Talente</h4>
   <div class="tchips btal" id="beTL${i}">${chips(c,i)}</div>
   <div class="tools"><button class="btn main" data-act="pick" data-i="${i}" aria-expanded="false" aria-controls="beP${i}">Talente auswählen</button></div>
   <div class="bpick" id="beP${i}" hidden></div>
  </div></details>`}).join(''):'<p class="hint">Keine Charaktere gefunden.</p>';
}
function chips(c,i){
 return c.talents.length?c.talents.map((k,x)=>`<span class="tchip${tal(k)?'':' mod'}${c.orig.includes(k)?'':' new'}" title="${esc((tal(k)||{}).d||k)}">${esc(talName(k))}<button data-act="rm" data-i="${i}" data-x="${x}" aria-label="${esc(talName(k))} entfernen">×</button></span>`).join(''):'<p class="hint">Noch keine Talente.</p>';
}
function renderPick(i){
 const c=S.chars[i],box=$('beP'+i);
 const D=TA();
 if(!D){box.innerHTML='<p class="hint">Talentliste konnte nicht geladen werden. Talente lassen sich unten per ID hinzufügen.</p>'+idRow(i);return}
 let sel=box.dataset.job||jobId(c);if(!D.jobs.some(j=>j.id===sel))sel=D.jobs.some(j=>j.id===jobId(c))?jobId(c):D.jobs[0].id;
 const job=D.jobs.find(j=>j.id===sel);
 const opts=D.jobs.map(j=>`<option value="${j.id}"${j.id===sel?' selected':''}>${esc(j.n)}${j.id===jobId(c)?' (eigener Beruf)':''}${j.m&&D===TM&&!['captain','engineer','mechanic','securityofficer','medicaldoctor','assistant'].includes(j.id)?' · '+esc(j.m):''}</option>`).join('');
 const trs=job?job.trees:[];const tsel=trs.some(t=>t.id===box.dataset.tree)?box.dataset.tree:'';
 const tops=trs.length>4?`<label class="hint" for="beTr${i}">Baum</label><select id="beTr${i}" data-act="tree" data-i="${i}"><option value="">Alle ${trs.length} Bäume</option>${trs.map(t=>`<option value="${esc(t.id)}"${t.id===tsel?' selected':''}>${esc(t.n)}</option>`).join('')}</select>`:'';
 box.innerHTML=`<div class="tools"><label class="hint" for="beJ${i}">Beruf</label><select id="beJ${i}" data-act="job" data-i="${i}">${opts}</select>${tops}</div>`+
  (job?trs.filter(t=>!tsel||t.id===tsel).map(t=>`<div class="btree${t.type==='primary'?'':' bspec'}"><h5>${esc(t.n)}<small>${t.type==='primary'?'Grundbaum':'Spezialisierung, von links nach rechts'}</small></h5><div class="btiers">${t.tiers.map(ti=>`<div class="btier">${ti.map(k=>{const on=hasT(c,k);const d=tal(k);return `<button class="btn-t" data-act="tog" data-i="${i}" data-k="${esc(k)}" aria-pressed="${on}"><b>${esc(d?d.n:k)}</b>${d&&d.d?`<small>${esc(d.d)}</small>`:''}</button>`}).join('')}</div>`).join('')}</div></div>`).join(''):'<p class="hint">Für diesen Beruf gibt es keine Talentliste, z. B. bei Mod-Berufen. Talente per ID hinzufügen.</p>')+idRow(i);
}
const idRow=i=>`<div class="tools"><input type="text" id="beID${i}" placeholder="Talent-ID, z. B. aus einer Mod" aria-label="Talent-ID" style="flex:1 1 220px"><button class="btn" data-act="addid" data-i="${i}">Per ID hinzufügen</button></div>`;
function setTalents(i,next){
 const c=S.chars[i];
 const before=c.talents.filter(k=>!c.orig.includes(k)).length,after=next.filter(k=>!c.orig.includes(k)).length;
 c.talents=next;
 if($('beAutoPts').checked){const inp=$('beT'+i);inp.value=Math.max(0,(+inp.value||0)+(after-before))}
 $('beTL'+i).innerHTML=chips(c,i);
 const sm=document.querySelector(`.bch[data-i="${i}"]>summary small`);if(sm)sm.textContent=sm.textContent.replace(/\d+ Talente/,c.talents.length+' Talente');
 if(!$('beP'+i).hidden)renderPick(i);
}
$('beCrew').addEventListener('click',e=>{
 const b=e.target.closest('[data-act]');if(!b||!S)return;const i=+b.dataset.i,c=S.chars[i],act=b.dataset.act;
 if(act==='sk100')document.querySelectorAll(`.beSk[data-i="${i}"]`).forEach(x=>{if(+x.value<100)x.value=100});
 else if(act==='pick'){const box=$('beP'+i),on=box.hidden;box.hidden=!on;b.setAttribute('aria-expanded',on);if(on)renderPick(i)}
 else if(act==='rm'){const n=c.talents.slice();n.splice(+b.dataset.x,1);setTalents(i,n)}
 else if(act==='tog'){const k=b.dataset.k;setTalents(i,hasT(c,k)?c.talents.filter(x=>lc(x)!==lc(k)):[...c.talents,k])}
 else if(act==='addid'){const inp=$('beID'+i),k=inp.value.trim();if(k&&!hasT(c,k))setTalents(i,[...c.talents,k]);inp.value=''}
});
$('beCrew').addEventListener('change',e=>{const s=e.target;const i=+s.dataset.i;if(s.dataset.act==='job'){$('beP'+i).dataset.job=s.value;$('beP'+i).dataset.tree='';renderPick(i)}if(s.dataset.act==='tree'){$('beP'+i).dataset.tree=s.value;renderPick(i)}});
$('beMode').addEventListener('change',e=>{mode=e.target.value;if(!S)return;renderCrew()});
$('beCrew').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id&&e.target.id.startsWith('beID')){e.preventDefault();document.querySelector(`[data-act="addid"][data-i="${e.target.id.slice(4)}"]`).click()}});
$('beAllSkills').onclick=()=>document.querySelectorAll('.beSk').forEach(x=>{if(+x.value<100)x.value=100});

/* ---------- Schreiben ---------- */
const clampInt=(v,lo,hi)=>Math.max(lo,Math.min(hi,Math.round(+v||0)));
function apply(){
 const w=kid(S.camp,'Wallet');
 if(w&&$('beMoney').value!=='')w.setAttribute('balance',clampInt($('beMoney').value,0,2147483647));
 document.querySelectorAll('.beRepIn').forEach(inp=>{
  const k=inp.dataset.k,key='reputation.faction.'+k;const m=kid(S.camp,'Metadata');
  const d0=kids(m,'Data').find(x=>x.getAttribute('key')===key);
  if(inp.value==='')return;
  if(d0&&inp.value===String(Math.round(parseFloat(d0.getAttribute('value'))*10)/10))return;
  const v=Math.max(-100,Math.min(100,+inp.value));
  let d=d0;if(!d){d=S.gs.createElement('Data');d.setAttribute('key',key);d.setAttribute('type','System.Single');metaEl().appendChild(d)}
  d.setAttribute('value',String(v));
 });
 const st=kid(S.camp,'campaignsettings');
 document.querySelectorAll('.beSetIn').forEach(inp=>{
  const a=inp.dataset.a,old=st.getAttribute(a);let v;
  if(inp.type==='checkbox'){v=inp.checked?'True':'False';if(/^(true|false)$/.test(old))v=v.toLowerCase()}
  else if(inp.tagName==='SELECT')v=inp.value;
  else{if(inp.value==='')return;const n=Math.max(0,+inp.value);v=/^-?\d+$/.test(old)?String(Math.round(n)):(Math.abs(n-parseFloat(old))<0.005?old:String(n))}
  st.setAttribute(a,v);
  if(a==='RadiationEnabled'){const r=kid(kid(S.camp,'map'),'Radiation');if(r)r.setAttribute('Enabled',inp.checked?'True':'False')}
 });
 S.chars.forEach((c,i)=>{
  const el=c.el,val=f=>{const x=document.querySelector(`[data-i="${i}"][data-f="${f}"]`);return x?x:null};
  const nm=val('name');if(nm&&!nm.disabled){const n=nm.value.trim();if(n&&n!==el.getAttribute('name')){const old=el.getAttribute('name');el.setAttribute('name',n);
   el.querySelectorAll('IdCard').forEach(id=>{if(id.getAttribute('OwnerName')===old)id.setAttribute('OwnerName',n)})}}
  el.setAttribute('experiencepoints',clampInt(val('experiencepoints').value,0,2147483647));
  el.setAttribute('additionaltalentpoints',clampInt(val('additionaltalentpoints').value,0,999));
  const wv=val('wallet');if(wv&&c.wallet)c.wallet.setAttribute('balance',clampInt(wv.value,0,2147483647));
  const rv=val('revive');if(rv&&rv.checked)el.setAttribute('permanentlydead','false');
  const skills=c.job?kids(c.job,'skill'):[];
  document.querySelectorAll(`.beSk[data-i="${i}"]`).forEach(x=>{const s=skills[+x.dataset.s];if(!s)return;const n=clampInt(x.value,0,200);if(n!==Math.round(parseFloat(s.getAttribute('level'))||0))s.setAttribute('level',String(n))});
  // Talente
  if(c.talents.join('|')!==c.orig.join('|')){
   let tl=c.talEl;
   if(!tl){tl=el.ownerDocument.createElement('Talents');tl.setAttribute('version',S.root.getAttribute('version')||'1.0');const inv=kid(el,'inventory');el.insertBefore(tl,inv||null);c.talEl=tl}
   const have=new Map(kids(tl,'Talent').map(t=>[t.getAttribute('identifier'),t]));
   have.forEach((t,k)=>{if(!c.talents.includes(k))t.remove()});
   c.talents.forEach(k=>{if(!have.has(k)){const t=el.ownerDocument.createElement('Talent');t.setAttribute('identifier',k);t.setAttribute('resettable','false');tl.appendChild(t)}});
   c.orig=c.talents.slice();
  }
 });
}
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
function zip(files){
 const parts=[],cds=[];let off=0;
 for(const f of files){const fn=new TextEncoder().encode(f.name),crc=crc32(f.data),n=f.data.length;
  const lh=new DataView(new ArrayBuffer(30));lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(12,0x21,true);lh.setUint32(14,crc,true);lh.setUint32(18,n,true);lh.setUint32(22,n,true);lh.setUint16(26,fn.length,true);
  const cd=new DataView(new ArrayBuffer(46));cd.setUint32(0,0x02014b50,true);cd.setUint16(4,20,true);cd.setUint16(6,20,true);cd.setUint16(8,0x0800,true);cd.setUint16(14,0x21,true);cd.setUint32(16,crc,true);cd.setUint32(20,n,true);cd.setUint32(24,n,true);cd.setUint16(28,fn.length,true);cd.setUint32(42,off,true);
  parts.push(lh,fn,f.data);cds.push(cd,fn);off+=30+fn.length+n}
 const cdSize=cds.reduce((a,b)=>a+b.byteLength,0);
 const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,cdSize,true);end.setUint32(16,off,true);
 return new Blob([...parts,...cds,end]);
}
async function build(){
 apply();
 const files=S.files.map((f,i)=>i===S.gsIdx?{name:f.name,data:writeXML(S.gs)}:f);
 const out=[];
 const name=(($('beName').value||'bearbeitet').trim().replace(/[\\/:*?"<>|]/g,'_'))||'bearbeitet';
 const save=await gzip(pack(files));
 // Prüfung: wieder einlesen
 const chk=unpack(await gunzip(save));parseXML(chk.find(f=>f.name===files[S.gsIdx].name).data);
 out.push({name:name+'.save',data:save});
 if(S.cd)out.push({name:name+'_CharacterData.xml',data:writeXML(S.cd)});
 return {name,out};
}
$('beDownload').onclick=async()=>{
 if(!S)return;const msg=$('beSaveMsg'),btn=$('beDownload');msg.className='msg';msg.textContent='Baue neuen Spielstand …';btn.disabled=true;
 try{
  const {name,out}=await build();
  const list=out.map(f=>'„'+f.name+'“').join(' und ');
  if(dl){
   try{await dl.save({filename:name+'.zip',data:zip(out)});msg.className='msg ok';msg.textContent=`Gespeichert: „${name}.zip“. Entpacken und ${list} in den Save-Ordner legen.`}
   catch(e){const c=e&&e.code;msg.className='msg bad';msg.textContent=c==='declined'?'Download abgebrochen.':c==='rate_limited'?'Kurz warten und nochmal klicken.':'Download hier nicht möglich. Öffne die Seite auf shadiestreaper.github.io/Spielwerkstatt.'}
  }else{
   for(const f of out){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([f.data]));a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);await new Promise(r=>setTimeout(r,400))}
   msg.className='msg ok';msg.textContent=`Gespeichert: ${list}. In den Save-Ordner verschieben und die Kampagne im Spiel laden.`+(out.length>1?' Falls dein Browser nur eine Datei geladen hat: Mehrfach-Downloads für diese Seite erlauben.':'');
  }
 }catch(e){msg.className='msg bad';msg.textContent='Fehler: '+(e&&e.message||e)}
 finally{btn.disabled=false}
};
window.baroEdBuild=build; // für Tests
const drop=$('beDrop');
drop.onclick=()=>$('beFile').click();
drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('beFile').click()}};
$('beFile').onchange=e=>{if(e.target.files.length)load(e.target.files)};
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('hover')}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('hover')}));
drop.addEventListener('drop',e=>{if(e.dataTransfer.files.length)load(e.dataTransfer.files)});
}
