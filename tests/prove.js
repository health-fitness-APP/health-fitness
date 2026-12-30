#!/usr/bin/env node
// PROVE AUTOMATICHE DI HEALTHFIT
// Uso:  node tests/prove.js                (tutte le prove)
//       node tests/prove.js --base main    (controlla anche che versione e cache siano salite rispetto a "main")
// Apre l'app vera (index.html) in un browser senza schermo, con DATI INVENTATI (tests/dati-finti.js), senza rete esterna.
// Ogni prova parte da un telefono "pulito". Esce con codice 1 se una prova fallisce: in quel caso la versione NON va pubblicata.
const {chromium}=require('playwright');
const {execSync}=require('child_process');
const fs=require('fs'), path=require('path');
const {start}=require('./server.js');
const seed=require('./dati-finti.js');
const ROOT=path.resolve(__dirname,'..');

const PROVE=[];
const prova=(nome,fn)=>PROVE.push({nome,fn});
function ok(c,msg){ if(!c) throw new Error(msg); }
function vicino(a,b,tol,msg){ if(!(Math.abs(a-b)<=tol)) throw new Error(`${msg}: ${a} invece di circa ${b}`); }

/* ============ 1. FUNZIONI PRINCIPALI (quello che già va bene non si deve rompere) ============ */
prova('L\'app si apre senza errori e mostra il Diario', async ({T,errori})=>{
  ok(await T('view')==='diario','la pagina iniziale non è il Diario');
  ok(await T('!!state.profile&&state.profile.weight===76'),'il profilo non è stato caricato');
  const txt=await T('document.querySelector("#view-diario").innerText');
  ok(txt.length>100,'il Diario è vuoto');
  ok(!errori.length,'errori al caricamento: '+errori.join(' | '));
});
for(const [v,nome] of [['diario','Diario'],['cibo','Cibo'],['attivita','Attività'],['dieta','Dieta'],['allenamento','Allenamento'],['corpo','Corpo'],['profilo','Profilo']]){
  prova(`La pagina ${nome} si apre senza errori`, async ({T,errori})=>{
    await T(`go(${JSON.stringify(v)})`); await new Promise(r=>setTimeout(r,700));
    ok(await T(`!document.getElementById("view-${v}").hidden`),'la pagina resta nascosta');
    const n=await T(`document.getElementById("view-${v}").innerText.trim().length`);
    ok(n>30,'la pagina è vuota');
    ok(!errori.length,'errori: '+errori.join(' | '));
  });
}
prova('Diario: obiettivo di calorie ragionevole e cibo mangiato contato', async ({T})=>{
  const g=await T('dayTargets().goal'); ok(g>=1800&&g<=3500,`obiettivo di oggi ${g} kcal fuori misura`);
  ok(await T('dayEatenKcal(state.day)')===160,'lo yogurt di oggi (160 kcal) non risulta mangiato');
  const t=await T('targets(state.profile)'); ok(t.prot>60&&t.prot<250,'proteine fuori misura: '+t.prot);
});
prova('Dati salvati: dopo la riapertura non si perde niente', async ({T,pg})=>{
  const prima=await pg.evaluate(()=>{ const o={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k.startsWith('diario:')) o[k]=localStorage.getItem(k); } return o; });
  await pg.reload(); await pg.waitForFunction(()=>window.__T&&window.__T('!!state.profile'),null,{timeout:15000}); await new Promise(r=>setTimeout(r,2500));
  const dopo=await pg.evaluate(()=>{ const o={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k.startsWith('diario:')) o[k]=localStorage.getItem(k); } return o; });
  for(const k of Object.keys(prima)) ok(k in dopo,'dato sparito: '+k);
  const b=JSON.parse(dopo['diario:body']); ok(b.entries.length===8,'pesate: '+b.entries.length+' invece di 8');
  const h=JSON.parse(dopo['diario:workoutHistory']); ok(h.items.some(x=>x.id==='w1')&&h.items.some(x=>x.id==='w2'),'allenamenti spariti dalla cronologia');
  const p=JSON.parse(dopo['diario:profile']); ok(p.weight===76&&p.height===178,'profilo cambiato');
  ok(await T('dayEatenKcal(state.day)')===160,'il pasto di oggi è sparito');
});
prova('Corsa: la corsa vera è nella cronologia con passo e battito giusti', async ({T})=>{
  const w=await T('hist.items.find(x=>x.id==="w1")'); ok(w&&w.distance===10&&w.avgHr===145,'corsa di prova cambiata');
  const s=await T('fitnessSeries(14)'); ok(s.some(x=>x.L>0),'il carico non vede la corsa');
});

/* ============ 2. GLI ERRORI DEL 26/12 NON DEVONO TORNARE ============ */
prova('Pesata anomala (grasso 2%, metabolismo 2330) non cambia le calorie', async ({T})=>{
  const k0=await T('targets(state.profile).kcal');
  await T(`body.entries.push({id:"bx",date:todayISO(),source:"bilancia",weight:76.1,fat:2.1,bmr:2330}); 0`);
  const b=await T('bodyNow()'); vicino(b.fat,18.1,1,'grasso usato'); vicino(b.bmr,1705,30,'metabolismo usato');
  vicino(await T('targets(state.profile).kcal'),k0,30,'calorie cambiate dalla pesata sbagliata');
});
const A3=(w)=>{ const g=Math.round(w*1000), b=new Array(20).fill(0); b[0]=1;b[1]=20;b[2]=0;b[3]=0xa3;b[5]=g>>16&255;b[6]=g>>8&255;b[7]=g&255;
  [5000,5100,4000,4100].forEach((z,i)=>{ b[11+i*2]=z>>8; b[12+i*2]=z&255; }); return '⇢ ffb2: '+b.map(x=>x.toString(16).padStart(2,'0')).join(' '); };
const A3b=()=>{ const b=new Array(20).fill(0); b[0]=2;b[1]=20;b[2]=1;b[3]=0xa3; [4500,4600,3600,3700].forEach((z,i)=>{ b[5+i*2]=z>>8; b[6+i*2]=z&255; }); return '⇢ ffb2: '+b.map(x=>x.toString(16).padStart(2,'0')).join(' '); };
prova('Bilancia che manda solo il primo messaggio: salvo il peso, niente grasso inventato', async ({T})=>{
  const r=await T(`parseScaleLog(${JSON.stringify([A3(75.4)])})`);
  ok(Math.abs(r.weight-75.4)<0.05,'peso letto: '+r.weight); ok(!(r.imp&&r.imp.length===8),'con un solo messaggio non ci sono 8 impedenze');
  ok(await T('biaRaw([500,510,400,410],75.4)')===null,'con 4 impedenze non deve stimare il grasso');
  await T(`scaleSave(parseScaleLog(${JSON.stringify([A3(75.4)])}),true); 0`);
  const e=await T('body.entries.find(x=>x.date===todayISO()&&x.source==="bilancia")');
  ok(e&&e.weight===75.4,'peso non salvato'); ok(e.fat==null&&e.bmr==null,'grasso o metabolismo salvati senza dati completi: '+e.fat);
  const r2=await T(`parseScaleLog(${JSON.stringify([A3(75.4),A3b()])})`); ok(r2.imp&&r2.imp.length===8,'con i due messaggi servono 8 impedenze');
});
prova('Corsa riconosciuta a metà e poi arrivata dall\'orologio: una sola corsa con i dati veri', async ({T})=>{
  const r=await T(`(async()=>{ const d=new Date(); d.setHours(8,0,0,0); const iso=todayISO();
    const auto={id:"auto1",name:"Corsa",minutes:60,intensity:"rilevata dall'orologio",kcal:700,start:"08:00",end:"09:00",auto:true,src:"watch-auto",avgHr:124,steps:9000};
    state.day.workouts=[...(state.day.workouts||[]),auto]; hist.items=[...hist.items,{...auto,date:iso}];
    await saveWatchResult({seconds:3000,startedAt:d.getTime()+2*60000,km:10,avgHr:148,maxHr:172,kcal:750,title:"Corsa"});
    const runs=state.day.workouts.filter(x=>/Corsa/.test(x.name)); return {runs, hist:hist.items.filter(x=>x.date===iso&&/Corsa/.test(x.name))}; })()`);
  ok(r.runs.length===1,`corse nel giorno: ${r.runs.length} invece di 1`); ok(r.hist.length===1,`corse nella cronologia: ${r.hist.length} invece di 1`);
  const w=r.runs[0]; ok(!w.auto,'è rimasta la corsa riconosciuta da sola'); ok(w.avgHr===148,'battito '+w.avgHr+' invece di 148');
  ok(w.pace==='5:00','passo '+w.pace+' invece di 5:00'); vicino(w.kcal,750-Math.round(76*24/1440*50),5,'calorie al netto del riposo');
});
prova('Stessa corsa dal telefono e dall\'orologio: contata una volta', async ({T})=>{
  const r=await T(`(async()=>{ const d=new Date(); d.setHours(8,0,0,0); const iso=todayISO();
    await saveWatchResult({seconds:3000,startedAt:d.getTime(),km:10,avgHr:148,maxHr:172,kcal:750,title:"Corsa"});
    await aaImport([{type:"run",start:d.getTime()+60000,end:d.getTime()+49*60000}]);
    return state.day.workouts.filter(x=>/Corsa/.test(x.name)).length; })()`);
  ok(r===1,`corse nel giorno: ${r} invece di 1`);
  // due righe vere sovrapposte (es. telefono + orologio) nella cronologia: il carico le conta una volta
  const c=await T(`(()=>{ const iso=shiftDate(todayISO(),-5); const a={id:"d1",date:iso,name:"Corsa",minutes:40,distance:8,start:"07:00",avgHr:150,src:"watch"}, b={...a,id:"d2",src:"health"};
    return [histClean([a]).length, histClean([a,b]).length]; })()`);
  ok(c[0]===1&&c[1]===1,'la stessa corsa doppia viene contata due volte nel carico');
});
prova('Giorno dopo un extra: taglio piccolo (100-200 kcal), mai sotto il minimo', async ({T})=>{
  const r=await T(`(()=>{ const y=shiftDate(todayISO(),-1), g=dayGoalRaw(y);
    localStorage.setItem("diario:day-"+y,JSON.stringify({meals:{cena:[{id:"x",name:"Cenone",grams:1000,kcal:g+1500,p:80,c:300,f:120}]},workouts:[]}));
    feastMemo=null; const f=feastCut(todayISO()); return {cut:f.kcal, goal:dayTargets().goal, raw:dayGoalRaw(todayISO()), skip:f.skip||""}; })()`);
  ok(r.skip||(r.cut>=100&&r.cut<=200),'taglio '+r.cut+' kcal (deve stare tra 100 e 200)');
  ok(r.goal>=1500,'obiettivo sotto il minimo: '+r.goal);
  if(!r.skip) vicino(r.goal,r.raw-r.cut,1,'obiettivo di oggi');
});

/* ============ 3. CONTROLLO GENERALE DEI VALORI (v5.78) ============ */
prova('Calorie impossibili di un allenamento non entrano nei conti', async ({T})=>{
  ok(await T('wkKcal({name:"Corsa",minutes:50,distance:10,kcal:600})')===600,'calorie normali cambiate');
  const k=await T('wkKcal({name:"Corsa",minutes:30,distance:6,kcal:9000})'); ok(k>0&&k<=600,'9000 kcal in 30 min accettate: '+k);
  const g0=await T('dayTargets().goal');
  await T('state.day.workouts.push({id:"z",name:"Palestra",minutes:45,kcal:12000}); 0');
  const g1=await T('dayTargets().goal'); ok(g1-g0<=900,`obiettivo salito di ${g1-g0} kcal per un allenamento sbagliato`);
});
prova('Passi impossibili non danno calorie in più', async ({T})=>{
  ok(await T('walkExtra({activity:{steps:250000},workouts:[]}).kcal')===0,'250.000 passi contati');
  ok(await T('walkExtra({activity:{steps:16000},workouts:[]}).kcal')>0,'16.000 passi veri non contati');
});
prova('Obiettivo di calorie sempre tra il minimo e un massimo possibile', async ({T})=>{
  ok(await T('goalSane(400,targets(state.profile))')===1500,'obiettivo troppo basso accettato');
  const hi=await T('goalSane(50000,targets(state.profile))'); ok(hi<10000,'obiettivo troppo alto accettato: '+hi);
  ok(await T('goalSane(2400,targets(state.profile))')===2400,'obiettivo normale cambiato');
});
prova('Peso sbagliato (es. 7,6 o +10 kg) non cambia le calorie finché non è confermato', async ({T})=>{
  ok(await T('weightOdd(7.6,todayISO())'),'7,6 kg accettato'); ok(!(await T('weightOdd(76.4,todayISO())')),'peso normale scartato');
  await T('body.entries.push({id:"bw1",date:todayISO(),source:"manuale",weight:86.5}); syncProfileFromBody(); 0');
  ok(await T('state.profile.weight')===76,'peso di 86,5 kg usato subito: '+await T('state.profile.weight'));
  await T('body.entries=body.entries.filter(x=>x.id!=="bw1"); body.entries.push({id:"bw0",date:shiftDate(todayISO(),-1),source:"manuale",weight:86.3},{id:"bw2",date:todayISO(),source:"manuale",weight:86.6}); syncProfileFromBody(); 0');
  ok(await T('state.profile.weight')===86.6,'peso confermato da due pesate non accettato');
});
prova('Battito a riposo e battito medio impossibili ignorati', async ({T})=>{
  const f=await T(`(()=>{ const D={}; for(let i=3;i<20;i++) D[shiftDate(todayISO(),-i)]=52; D[todayISO()]=250; localStorage.setItem("hf:rhrDay",JSON.stringify(D)); return fatigueNow(); })()`);
  ok(!f.signs.some(s=>/250/.test(s)),'battito a riposo 250 preso come segnale di fatica');
  const l=await T('wLoad({minutes:50,avgHr:400,kcal:600})'), l2=await T('wLoad({minutes:50,kcal:600})'); vicino(l,l2,0.01,'carico con battito 400');
});
prova('Corsa con km impossibili non entra nei km della settimana', async ({T})=>{
  ok(await T('runKmOk({name:"Corsa",distance:60,minutes:30})')===0,'60 km in 30 minuti accettati');
  ok(await T('runKmOk({name:"Corsa",distance:10,minutes:50})')===10,'corsa normale scartata');
});

/* ============ 5. CALCOLI NUOVI DELLA 5.81 (non devono rompere niente) ============ */
prova('Maratona realistica dai km delle ultime 8 settimane (Tanda)', async ({T})=>{
  ok(await T('tandaPred()')===null,'con una sola corsa non deve stimare la maratona');
  const t=await T(`(()=>{ for(let i=0;i<16;i++){ const d=shiftDate(todayISO(),-(3+i*3)); hist.items.push({id:"t"+i,date:d,name:"Corsa",minutes:55,distance:10,src:"watch"}); } return tandaPred(); })()`);
  ok(t,'con 16 corse da 10 km non stima la maratona'); vicino(t.K,21.25,0.1,'km a settimana (16 corse + quella dei dati finti)'); const P=(16*55*60+3000)/170; vicino(t.pm,17.1+140*Math.exp(-0.0053*21.25)+0.55*P,1,'ritmo maratona (s/km)');
  ok((await T('tandaHTML()')).includes('Maratona con l'),'il testo della maratona realistica non compare');
  await T('go("corsa"); renderCorsa(); 0'); ok((await T('document.getElementById("csPred").innerText')).includes('Maratona con l'),'la stima non è nella pagina Statistiche corsa');
});
prova('Sudore vero: pesata prima e dopo, conti giusti e valori impossibili rifiutati', async ({T})=>{
  const r=await T('sweatSave({id:"w1",date:todayISO(),T:20,sec:3600,pre:70,post:69,drank:300})'); ok(r.mlh===1300,'ml/ora '+r.mlh+' invece di 1300');
  ok((await T('sweatSave({id:"w1",date:todayISO(),T:20,sec:3600,pre:70,post:60,drank:0})')).err,'10 kg persi accettati');
  ok((await T('sweatSave({id:"w1",date:todayISO(),T:20,sec:300,pre:70,post:69.9,drank:0})')).err,'corsa di 5 minuti accettata');
  vicino((await T('sweatRate(20)')).mlh,1300,10,'sudore a 20 °C'); ok((await T('sweatRate(30)')).mlh>1300,'col caldo deve salire');
});
prova('Carboidrati all\'ora: salgono verso la gara solo nei lunghi, il resto uguale', async ({T})=>{
  ok(await T('gutRate(30,120,null)')===30,'senza gara la quota è cambiata');
  await T('race={goal:{date:shiftDate(todayISO(),56),km:21.0975,name:"Mezza"}}; 0');
  ok(await T('gutRate(30,100,{title:"Lungo"})')===50,'a 8 settimane dalla mezza il lungo deve avere 50 g/ora');
  ok(await T('gutRate(30,60,{title:"Corsa facile"})')===30,'corsa di un\'ora cambiata');
  ok(await T('gutRate(60,240,{title:"Lungo"})')>=60,'non deve mai scendere');
  ok(!(await T('gelPlan({title:"Corsa facile",minutes:50}).need')),'una corsa di 50 minuti chiede gel');
});
prova('Battito che sale a parità di ritmo: calcolato solo nelle corse costanti', async ({T})=>{
  const f=await T(`(()=>{ const P=[]; for(let t=0;t<=3600;t+=30) P.push({t,m:t*3,h:t<1800?140:150,a:null,s:3,la:null,lo:null}); return driftOf(P,0); })()`);
  ok(f,'non calcola la deriva'); vicino(f.pct,6.7,0.3,'deriva (%)');
  const g=await T(`(()=>{ const P=[]; let m=0; for(let t=0;t<=3600;t+=30){ m+= t<1800? 90 : 150; P.push({t,m,h:150,a:null,s:3,la:null,lo:null}); } return driftOf(P,0); })()`);
  ok(g===null,'con il ritmo che cambia molto non deve calcolarla');
});
prova('Meteo e salite: rallentamento col caldo e ritmo equivalente in piano', async ({T})=>{
  ok(await T('heatAdj(25,50,5)')===4,'25 °C: rallentamento '+await T('heatAdj(25,50,5)'));
  ok(await T('heatAdj(12,90,5)')===0,'col fresco non deve rallentare');
  const w=await T(`(()=>{ const d=todayISO(); wxFc={k:"x",t:Date.now(),time:[d+"T18:00"],T:[27],hum:[75],wind:[10]}; return wxLine(d,18); })()`); ok(/più piano/.test(w),'col caldo non dice di rallentare: '+w);
  const g=await T(`(()=>{ const P=[]; for(let i=0;i<=100;i++) P.push({t:i*30,m:i*100,h:150,a:200+(i<=50?i*4:(100-i)*4),s:3,la:null,lo:null}); return gapOf(P); })()`);
  ok(g&&g.up===200,'salita '+(g&&g.up)); ok(g.gap<g.pace,'il ritmo equivalente deve essere più veloce di quello vero');
});
prova('Serie per muscolo e record della palestra', async ({T})=>{
  await T(`tlog.sessions.push({id:"g0",date:shiftDate(todayISO(),-20),exercises:[{name:"Panca piana",sets:[{kg:60,reps:8},{kg:60,reps:8}]}]},{id:"g1",date:shiftDate(todayISO(),-1),exercises:[{name:"Panca piana",sets:[{kg:60,reps:8},{kg:60,reps:8},{kg:60,reps:8}]},{name:"Stretching pettorali",sets:[{reps:1}]}]}); 0`);
  const S=await T('muscleSets(7)'); ok(S.petto===3,'serie di petto '+S.petto+' invece di 3'); ok(S.tricipiti===1.5,'tricipiti '+S.tricipiti+' invece di 1,5');
  const pr=await T('gymPRs({id:"g2",exercises:[{name:"Panca piana",sets:[{kg:65,reps:8}]}]})'); ok(pr.length===1,'record non visto');
  ok((await T('gymPRs({id:"g3",exercises:[{name:"Panca piana",sets:[{kg:55,reps:8}]}]})')).length===0,'record falso');
  await T('go("allenamento"); setW("programma"); renderProgram(); 0');
  ok(await T('!document.getElementById("muscCard").hidden&&document.getElementById("gymPRCard").innerText.includes("Panca")'),'le schede muscoli e record non compaiono');
});
prova('Fabbisogno vero: conti giusti e calorie regolate da sole a piccoli passi', async ({T})=>{
  const r=await T(`(()=>{ body.entries=body.entries.filter(x=>x.date<shiftDate(todayISO(),-28)); for(let i=0;i<8;i++) body.entries.push({id:"rw"+i,date:shiftDate(todayISO(),-(i*3+1)),source:"manuale",weight:76,fat:18,bmr:1700}); for(let i=1;i<=20;i++){ const d=shiftDate(todayISO(),-i); const g=dayGoalRaw(d); const old=dayDoc(d)||{}; localStorage.setItem("diario:day-"+d,JSON.stringify({...old,meals:{pranzo:[{id:"m"+i,name:"Pasto",grams:500,kcal:Math.round(g+300),p:120,c:300,f:80}]}})); }
    return realTdee(); })()`);
  ok(r&&r.ok,'non calcola il fabbisogno vero: '+JSON.stringify(r)); ok(await T('tdeeFixOf(state.profile)')===0,'correzione attiva senza averla scelta'); const k0=await T('targets(state.profile).kcal'); const tg=await T('targets(state.profile)'); vicino(r.diff,300+tg.kcal-tg.tdee,40,'differenza dal fabbisogno stimato (mangiato 300 sopra l\'obiettivo, peso fermo)');
  vicino(await T('targets(state.profile).kcal'),k0,1,'le calorie sono cambiate senza scegliere');
  await T('state.profile.tdeeFix={k:300,date:todayISO()}; 0'); vicino(await T('targets(state.profile).kcal')-k0,300*await T('Math.min(1,Math.max(0.9,goalOf(state.profile).mult))'),40,'correzione non applicata');
  await T('state.profile.tdeeFix={k:2000,date:todayISO()}; 0'); ok(await T('targets(state.profile).kcal')-k0<=450,'correzione oltre il limite di 400 kcal');
  const au=await T(`(()=>{ delete state.profile.tdeeFix; localStorage.removeItem("hf:tdeeAt"); const r=realTdee(); tdeeAuto(); const k1=tdeeFixOf(state.profile); tdeeAuto(); return {diff:r.diff,k1,k2:tdeeFixOf(state.profile),auto:(state.profile.tdeeFix||{}).auto}; })()`);
  ok(Math.abs(au.diff)<120? au.k1===0 : (au.auto===1&&au.k1!==0&&au.k1>=-150&&au.k1<=100&&Math.sign(au.k1)===Math.sign(au.diff)),'regolazione automatica delle calorie sbagliata: '+JSON.stringify(au));
  ok(au.k2===au.k1,'regola le calorie due volte di fila: '+JSON.stringify(au));
  const tl=await T('(()=>{ const b=document.createElement("div"); tdeeLine(b); return b.textContent+"|"+b.querySelectorAll("button").length; })()');
  ok(!/stima dell'app|Usa il fabbisogno/.test(tl)&&tl.endsWith("|0")&&/segui solo i pasti/.test(tl),'testo del fabbisogno poco chiaro: '+tl);
});
prova('Proteine divise nei pasti e domande del mattino', async ({T})=>{
  const r=await T('protSplit([{id:"colazione",name:"Colazione",foods:[{name:"Fette",p:6,kcal:200}]},{id:"pranzo",name:"Pranzo",foods:[{name:"Pollo",p:40,kcal:400}]}])');
  ok(r.low.length===1&&r.low[0].name==="Colazione",'colazione con 6 g non segnalata');
  ok((await T('protSplitHTML([{id:"pranzo",name:"Pranzo",foods:[{p:40}]}])'))==='','avviso con proteine giuste');
  const q0=await T('recoveryNow().score'); await T('mornSet("sq",1); mornSet("legs",1); 0');
  const f=await T('fatigueNow()'); ok(f.signs.some(s=>/malissimo/.test(s))&&f.signs.some(s=>/gambe/.test(s)),'le risposte del mattino non arrivano alla fatica');
  ok(await T('recoveryNow().score')<q0,'il sonno pessimo non abbassa il recupero');
  ok((await T('profileSummary()')).includes('STAMATTINA'),'il coach non vede le risposte del mattino');
});
prova('Mezza di Copenaghen: gara impostata una volta, coach informato, niente errori', async ({T})=>{
  const g=await T(`(()=>{ cs={sports:["corsa"],sp:{corsa:{days:[2,4,0],longWd:0}}}; race={}; const p={...state.profile}; delete p.cphSeed1; cphSeed(p); return {goal:race.goal,p}; })()`);
  ok(g.goal&&g.goal.date==="2027-04-11"&&Math.abs(g.goal.km-21.0975)<0.01,'gara non impostata'); ok(g.goal.target==="1:40:13",'obiettivo '+g.goal.target);
  ok(g.p.marGoal==="2027-06"&&g.p.cphSeed1===1,'maratona non spostata a giugno');
  const g2=await T('(()=>{ race.goal.name="X"; cphSeed({...state.profile,cphSeed1:1}); return race.goal.name; })()'); ok(g2==="X",'la gara viene reimpostata a ogni apertura');
  await T('state.profile={...state.profile,marGoal:"2027-06",halfGoal:{date:"2027-04-11"}}; 0'); ok((await T('marText()')).includes('Copenaghen'),'il coach non sa della mezza');
  ok(!(await T('marText()')).includes('MARATONA ad aprile'),'il coach crede ancora alla maratona di aprile');
});
prova('Riepilogo corsa con le schede nuove senza errori', async ({T,errori})=>{
  await T('openRunSummary("w1")'); await new Promise(r=>setTimeout(r,800));
  ok((await T('document.getElementById("rdBody").innerText')).length>50,'riepilogo vuoto'); ok(!errori.length,'errori: '+errori.join(' | '));
});

/* ============ 6. MIGLIORIE DELLA 5.82 ============ */
prova('Montagna: giorni senza scheda una volta sola, poi 2 giorni leggeri', async ({T})=>{
  const r=await T(`(()=>{ const f=shiftDate(todayISO(),1), t=shiftDate(todayISO(),3); dayOvr={}; const p={...state.profile,away:{from:f,to:t,ski:1}}; delete p.awaySeed1; awaySeed(p);
    const wd=x=>new Date(x+"T12:00:00").getDay(); const d=dayPlanFor(wd(f),f); dayOvr[f].label="X"; awaySeed(p); state.profile=p; return {d,again:dayOvr[f].label,flag:p.awaySeed1,b1:backFromAway(shiftDate(t,1)),b3:backFromAway(shiftDate(t,3)),n:Object.keys(dayOvr).length}; })()`);
  ok(r.n===3,'giorni segnati: '+r.n); ok(r.d.kind==="rest"&&/montagna/.test(r.d.label),'il giorno in montagna non è senza scheda: '+r.d.label);
  ok(r.again==="X","rifatto a ogni apertura"); ok(r.b1===1&&r.b3===0,'giorni di ripresa sbagliati');
});
prova('Km a ritmo gara contati dai punti della corsa', async ({T})=>{
  const m=await T(`(()=>{ const P=[]; let m=0; for(let t=0;t<=3600;t+=10){ const v= t<1200? 1000/330 : t<2400? 1000/285 : 1000/360; m+=v*10; P.push({t,m,h:150,a:null,s:v,la:null,lo:null}); } return rpMeters(P,285); })()`);
  vicino(m,4210,250,'metri a ritmo gara');
  await T('race={goal:{date:shiftDate(todayISO(),30),km:21.0975,target:"1:40:13",name:"Mezza"}}; runEvals={list:[{d:todayISO(),rp:4.2},{d:shiftDate(todayISO(),-100),rp:9}]}; 0');
  vicino(await T('rpWeek(mondayOf(todayISO()))'),4.2,0.01,'km della settimana'); ok((await T('rpHTML()')).includes('4:45'),'ritmo obiettivo non mostrato');
});
prova('Piano di gara: passaggi che tornano con il tempo obiettivo', async ({T})=>{
  const S=await T('raceSplits({km:21.0975,target:"1:40:13"})'); vicino(S.t,6013,1,'tempo finale'); vicino(S.marks[S.marks.length-1][1],6013,1,'passaggio all\'arrivo');
  ok(S.pFirst>S.pMid&&S.pLate<S.pMid,'partenza non più lenta o finale non più veloce'); vicino(S.marks[1][1],10*S.pMid+3*5,40,'passaggio ai 10 km');
  ok((await T('splitsLines({km:21.0975,target:"1:40:13"})')).length===3,'righe del piano mancanti');
  ok(S.marks[S.marks.length-1][0]==='Arrivo (21,1 km)','arrivo della mezza scritto male: '+S.marks[S.marks.length-1][0]);
});
prova('Esercizi fermi, muscolo verso l\'obiettivo, esami del sangue', async ({T,errori})=>{
  await T(`(()=>{ [28,21,14,7].forEach((k,i)=>tlog.sessions.push({id:"s"+k,date:shiftDate(todayISO(),-k),exercises:[{name:"Military press",sets:[{kg:40,reps:8}]},{name:"Rematore",sets:[{kg:30+i*2,reps:10}]}]})); })(); 0`);
  const st=await T('gymStalls().map(x=>x.name)'); ok(st.includes('Military press')&&!st.includes('Rematore'),'esercizi fermi sbagliati: '+st.join(','));
  ok((await T('profileSummary()')).includes('ESERCIZI FERMI'),'il coach non sa degli esercizi fermi');
  const M=await T(`(()=>{ body.entries.push(...[0,5,10,30,35,40,45,50].map((k,i)=>({id:"mu"+i,date:shiftDate(todayISO(),-(50-k)),source:"bilancia",weight:76,muscle:33+i*0.1}))); return muscleProgress(); })()`);
  ok(M&&M.gain>0,'muscolo guadagnato non calcolato'); await T('go("corpo"); renderBody(); 0'); await new Promise(r=>setTimeout(r,400));
  ok(await T('!document.getElementById("muscGainCard").hidden'),'la scheda del muscolo non compare');
  ok(!errori.length,'errori: '+errori.join(' | '));
});
prova('Muscolo: mezzo chilo in meno è oscillazione, non perdita (caso 27/12)', async ({T,errori})=>{
  const r=await T(`(()=>{ body.entries=body.entries.filter(e=>!(+e.muscle>0)); [[1,33.5],[3,33.2],[6,33.4],[9,33.0],[12,33.1],[15,32.9],[18,33.0]].forEach(([k,m],i)=>body.entries.push({id:"mq"+i,date:shiftDate(MUSC_GOAL.from,k),source:"bilancia",weight:70,muscle:m}));
    const M=muscleProgress(); return {M, line:muscLine(M)}; })()`);
  ok(r.M&&r.M.stable,'mezzo chilo segnato come perdita: '+JSON.stringify(r.M));
  ok(/stabile/.test(r.line)&&!/al mese/.test(r.line),'riga sbagliata: '+r.line);
  const q=await T(`(()=>{ body.entries=body.entries.filter(e=>!(+e.muscle>0)); for(let k=0;k<=35;k+=3) body.entries.push({id:"mr"+k,date:shiftDate(MUSC_GOAL.from,k),source:"bilancia",weight:70,muscle:33-k*0.04}); return muscleProgress(); })()`);
  ok(q&&!q.stable&&q.gain<0&&q.perM!=null&&q.perM<0,'variazione e ritmo al mese non vanno d\'accordo: '+JSON.stringify(q));
  ok(!errori.length,'errori: '+errori.join(' | '));
});
prova('Orologio: il giorno della gara riceve km e tempo obiettivo', async ({T})=>{
  const r=await T(`(async()=>{ race={goal:{date:todayISO(),km:21.0975,target:"1:40:13",name:"Mezza"}}; let got=null; const C0=window.Capacitor; window.Capacitor={isNativePlatform:()=>true,Plugins:{WatchBridge:{sendRun:async o=>{ got=JSON.parse(o.plan); return {watch:"prova"}; }}}};
    try{ await watchSend({title:"Gara",runType:"Gara",km:21.1,pace:"4:45"}); } finally{ window.Capacitor=C0; } return got; })()`);
  ok(r&&r.race&&Math.abs(r.race.km-21.0975)<0.01&&r.race.t===6013,'dati della gara non mandati: '+JSON.stringify(r&&r.race));
  const r2=await T(`(async()=>{ let got=null; const C0=window.Capacitor; window.Capacitor={isNativePlatform:()=>true,Plugins:{WatchBridge:{sendRun:async o=>{ got=JSON.parse(o.plan); return {}; }}}}; try{ await watchSend({title:"Corsa facile",runType:"Corsa facile",km:8,pace:"5:40"}); } finally{ window.Capacitor=C0; } return got; })()`);
  ok(r2&&!r2.race,'una corsa normale riceve i dati della gara');
});

prova('Riquadro «Verso il tuo obiettivo»: gare e fisico in un posto solo, senza errori', async ({T,errori})=>{
  await T(`(()=>{ race={goal:{date:shiftDate(todayISO(),100),km:21.0975,target:"1:40:13",name:"Mezza di prova"}}; for(let i=0;i<4;i++) hist.items.push({id:"q"+i,date:shiftDate(todayISO(),-(5+i*4)),name:"Corsa",minutes:50,distance:10,src:"watch"}); return 0; })()`);
  const box=await T(`(()=>{ const b=document.createElement("div"); const line=(ic,t)=>{ const d=document.createElement("div"); d.textContent=ic+" "+t; b.appendChild(d); }; goalBoard(b,line); return b.innerText; })()`);
  ok(/Mezza di prova tra 100 giorni/.test(box),'la gara non compare: '+box); ok(/obiettivo 1:40:13/.test(box),'obiettivo mancante');
  await T('go("diario"); renderAll(); 0'); await new Promise(r=>setTimeout(r,600)); ok(!errori.length,'errori: '+errori.join(' | '));
});

/* ============ 7. APERTURA VELOCE (5.84) ============ */
prova('Apertura veloce: alla riapertura le calorie compaiono subito e poi restano quelle vere', async ({T,pg})=>{
  await new Promise(r=>setTimeout(r,1600));   // la «fotografia» della home si salva poco dopo il disegno
  const snap=await pg.evaluate(()=>JSON.parse(localStorage.getItem('hf:homeSnap')||'null'));
  ok(snap&&snap.x&&snap.x.dFoodE==='160','fotografia della home non salvata: '+JSON.stringify(snap&&snap.x&&snap.x.dFoodE));
  const vero=await T('$("dFoodG").textContent');
  // alla riapertura il numero c'è già prima che l'app finisca di caricare (lo legge lo script piccolo in cima)
  await pg.addInitScript(()=>{ new MutationObserver((m,o)=>{ const n=document.getElementById('dFoodE'); if(n&&window.__early==null&&document.getElementById('summary')){ window.__early=n.textContent; o.disconnect(); } }).observe(document,{childList:true,subtree:true}); });
  await pg.reload(); await pg.waitForFunction(()=>window.__T&&window.__T('!!state.profile'),null,{timeout:15000}); await new Promise(r=>setTimeout(r,800));
  ok(await pg.evaluate(()=>window.__early)==='160','prima del caricamento il Cibo non mostrava subito 160: '+await pg.evaluate(()=>window.__early));
  ok(await T('$("dFoodE").textContent')==='160'&&await T('$("dFoodG").textContent')===vero,'dopo il caricamento i numeri non sono quelli veri');
  // un altro giorno: la fotografia non si usa
  await pg.evaluate(()=>{ const o=JSON.parse(localStorage.getItem('hf:homeSnap')); o.d='2000-01-01'; o.x.dFoodE='999'; localStorage.setItem('hf:homeSnap',JSON.stringify(o)); });
  await pg.reload(); await pg.waitForFunction(()=>window.__T&&window.__T('!!state.profile'),null,{timeout:15000}); await new Promise(r=>setTimeout(r,500));
  ok(await pg.evaluate(()=>window.__early)!=='999','usata la fotografia di un altro giorno');
});
prova('Apertura veloce: le misure del corpo nuove si vedono subito (niente valori vecchi in memoria)', async ({T})=>{
  const a=await T('latestBody().weight.v');
  const b=await T('(()=>{ latestBody(); body.entries.push({id:"bz",date:todayISO(),source:"manuale",weight:80.4}); return latestBody().weight.v; })()');
  ok(b===80.4,'peso nuovo non visto nello stesso momento: '+b+' (prima '+a+')');
  const c=await T('(()=>{ body.entries.find(x=>x.id==="bz").weight=79.9; return 0; })()'); const d=await T('latestBody().weight.v');
  ok(d===79.9,'peso modificato non visto: '+d);
  ok(await T('todayISO()')===await T('isoOf(new Date())'),'data di oggi sbagliata');
});

/* ============ 4. VERSIONE (il telefono vede l'aggiornamento solo se salgono) ============ */
/* ============ v5.85: grafica nuova con «Adesso» (si torna a quella di prima da Profilo → Aspetto) ============ */
prova('Grafica nuova: «Adesso» sotto Composizione corporea, «Mangiato così» segna il pasto, «Di prima» lo toglie', async ({T})=>{
  await T(`(()=>{ const wd=new Date(todayISO()+"T12:00:00").getDay(); state.diet={plan:{calibrated:true,fixV:9,days:[{weekday:wd,meals:[{id:"cena",name:"Cena",foods:[{name:"Riso basmati",grams:80,kcal:285,p:6,c:62,f:1},{name:"Petto di pollo",grams:150,kcal:165,p:35,c:0,f:2}]}]}]}}; go("diario"); renderProgress(); return 1; })()`);
  ok(await T('!$("nowCard").hidden'),'il riquadro Adesso non si vede');
  ok(await T('$("dBody").nextElementSibling===$("nowCard")'),'Adesso non è subito sotto Composizione corporea');
  const t=await T('$("nowCard").innerText'); ok(/Cena/.test(t)&&/Riso basmati 80 g/.test(t),'la cena di oggi non è nel riquadro: '+t.slice(0,200));
  const ev=await T('nowEvents().find(e=>e.meal==="cena")'); ok(ev&&!ev.done,'cena non trovata tra le cose di oggi');
  await T('nowEvents().find(e=>e.meal==="cena").act[0][1](); 1');
  ok(await T('(state.day.meals.cena||[]).length')===2,'«Mangiato così» non ha segnato la cena nel diario');
  ok(await T('nowEvents().find(e=>e.meal==="cena").done'),'dopo «Mangiato così» la cena risulta ancora da fare');
  await T('localStorage.setItem("hf:look","old"); lookApply(); renderNowCard(); 1');
  ok(await T('$("nowCard").hidden'),'con la grafica di prima il riquadro Adesso resta');
  ok(await T('!document.body.classList.contains("hf-new")'),'con la grafica di prima resta lo stile nuovo');
});
prova('Grafica nuova: «In breve» in cima a Corpo, Allenamento e Dieta e testi lunghi dietro «Perché?»', async ({T})=>{
  for(const v of ["corpo","allenamento","dieta"]){ await T(`go("${v}")`); await new Promise(r=>setTimeout(r,700));
    ok(await T(`!!$("brief-${v}")&&!$("brief-${v}").hidden&&$("brief-${v}").innerText.length>20`),'«In breve» manca in '+v);
    ok(await T(`$("view-${v}").querySelector("header.top").nextElementSibling===$("brief-${v}")`),'«In breve» non è in cima a '+v); }
  ok(/76,2 kg/.test(await T('$("brief-corpo").innerText')),'In breve di Corpo senza il peso giusto');
  await T('go("cibo")'); await new Promise(r=>setTimeout(r,900));
  ok(await T('document.querySelectorAll("#view-cibo .why-b").length')>=1,'la spiegazione lunga di Cibo non è dietro «Perché?»');
  await T('localStorage.setItem("hf:look","old"); lookApply(); renderBrief("corpo"); 1');
  ok(await T('$("brief-corpo").hidden'),'con la grafica di prima «In breve» resta');
});
prova('Riquadro sul quadrante: l\'allenamento di oggi da mandare all\'orologio è chiaro', async ({T})=>{
  const o=await T('tileToday()'); ok(o&&o.d===await T('todayISO()'),'data sbagliata'); ok(["run","gym","rest"].includes(o.k),'tipo sconosciuto: '+o.k);
  ok(typeof o.t==="string"&&o.t.length>2&&o.t.length<60,'titolo strano: '+o.t); ok(!/undefined|NaN/.test(JSON.stringify(o)),'testo rotto: '+JSON.stringify(o));
});
prova('Adesso: ogni riga con la freccia apre qualcosa (Daniele 27/12: «A letto entro le…» non andava da nessuna parte)', async ({T})=>{
  ok(await T('nowEvents().every(e=>e.act&&e.act.length&&e.act.every(a=>typeof a[1]==="function"))'),'c\'è una cosa di oggi senza azione');
  await T('go("diario"); renderNowCard(); 1');
  ok(await T('[...document.querySelectorAll("#nowCard .now-row")].every(r=>!r.querySelector(".chev")||r.tagName==="BUTTON"&&typeof r.onclick==="function")'),'una riga ha la freccia ma non fa niente');
  await T('nowEvents().find(e=>/A letto/.test(e.t)).act[0][1](); 1'); await new Promise(r=>setTimeout(r,300));
  ok(await T('!$("nightCard").hidden'),'toccando «A letto entro le…» non si apre «Stasera»');
});
prova('Sveglia del telefono: l\'ora del risveglio si prende dalla sveglia impostata (Daniele 27/12)', async ({T})=>{
  const r=await T(`(()=>{ const nx=shiftDate(todayISO(),1); let at=0; for(let h=-3;h<=1;h++){ const x=Date.parse(nx+"T05:40:00Z")+h*3600e3, a=alarmRomeHM(x); if(a.iso===nx&&a.hm==="05:40"){ at=x; break; } }
    localStorage.setItem("hf:alarmNext",JSON.stringify({at,read:Date.now()})); const n=nightPlan(); const ok1=at>Date.now()? n.alarm==="05:40"&&(n.wake==="05:40"||!!n.why) : true;
    localStorage.setItem("hf:alarmNext",JSON.stringify({at:at+9*3600e3,read:Date.now()})); const n2=nightPlan();
    localStorage.removeItem("hf:alarmNext"); const n3=nightPlan(); return {ok1,a2:n2.alarm,a3:n3.alarm,w3:n3.wake,txt:JSON.stringify([n,n2,n3])}; })()`);
  ok(r.ok1,'la sveglia delle 05:40 non viene usata: '+r.txt); ok(r.a2==null,'una sveglia del pomeriggio viene presa come risveglio'); ok(r.a3==null&&/^\d\d:\d\d$/.test(r.w3),'senza sveglia l\'ora solita non funziona: '+r.w3);
  ok(!/undefined|NaN/.test(r.txt),'testo rotto');
});
/* ============ 7. CALCOLI PIÙ PRECISI (5.91, Daniele 27/12: «super precisa per raggiungere i miei obiettivi») ============ */
prova('Calorie previste: palestra dalla media delle sole palestre, corsa senza bonus di intensità, niente carico prima della palestra', async ({T})=>{
  const r=await T(`(()=>{ const rb=realBurnRate("gym"), all=realBurnRate(); return {gym:rb.n, all:all.n, kpm:gymKpm({n:0},76), kpk:runKpk()}; })()`);
  ok(r.gym===1&&r.all===2,'la media della palestra contiene le corse: '+JSON.stringify(r));
  vicino(r.kpm,4*76/60,0.01,'palestra senza dati'); ok(r.kpk>=0.8&&r.kpk<=1.15,'costo al km fuori misura: '+r.kpk);
  const k=await T(`(()=>{ const d1={kind:"run",runType:"Ripetute",intensity:5,distanceKm:10}, d2={kind:"run",runType:"Facile",intensity:1,distanceKm:10};
    const a=dayPlanFor1(1,false,d1).kcal, b=dayPlanFor1(1,false,d2).kcal, g=dayPlanFor1(1,false,{kind:"strength",title:"Spinta",minutes:60,exercises:[]}).kcal; return {a,b,g}; })()`);
  vicino(k.a,k.b,1,'10 km veloci e 10 km facili devono costare uguale'); ok(k.g>=200&&k.g<=420,'palestra di 60 minuti prevista '+Math.round(k.g)+' kcal');
  const pl=await T(`(()=>{ const o=dayPlanFor; try{ dayPlanFor=()=>({kind:"strength",kcal:500,label:"Forza – Spinta (60 min)"}); const a=preloadFor0(todayISO()).kcal; dayPlanFor=()=>({kind:"run",kcal:900,label:"Corsa – Lungo 16 km",key:true}); return {a,b:preloadFor0(todayISO()).kcal}; }finally{ dayPlanFor=o; } })()`);
  ok(pl.a===0&&pl.b>0,'carico di carboidrati sbagliato (prima della palestra deve essere 0, prima del lungo no): '+JSON.stringify(pl));
});
prova('Regolatore unico delle calorie: le correzioni vecchie passano nel regolatore e il taglio del controllo grasso si rimette', async ({T})=>{
  const r=await T(`(()=>{ const p=state.profile; p.kcalAdjust=-300; delete p.regMig1; delete p.tdeeFix; localStorage.setItem("hf:fatCut",shiftDate(todayISO(),-30)); const k0=targets(p).kcal; regMigrate();
    const a={ka:p.kcalAdjust,fx:tdeeFixOf(p),fk:p.tdeeFix.fatK,k1:targets(p).kcal,k0}; regMigrate(); a.fx2=tdeeFixOf(p); fatRestore(); a.fx3=tdeeFixOf(p); a.fk3=p.tdeeFix.fatK; fatRestore(); a.fx4=tdeeFixOf(p); return a; })()`);
  ok(r.ka===0&&r.fx===-300&&r.fk===-300,'correzione vecchia non spostata: '+JSON.stringify(r)); vicino(r.k1,r.k0,40,'le calorie cambiano spostando la correzione');
  ok(r.fx2===-300,'spostata due volte'); ok(r.fx3===-225&&r.fk3===-225,'il taglio non si rimette: '+JSON.stringify(r)); ok(r.fx4===-225,'rimette due volte di fila');
});
prova('Fabbisogno vero: un giorno segnato tutto conta anche se hai mangiato poco', async ({T})=>{
  const n=await T(`(()=>{ body.entries=body.entries.filter(x=>x.date<shiftDate(todayISO(),-28)); for(let i=0;i<8;i++) body.entries.push({id:"rv"+i,date:shiftDate(todayISO(),-(i*3+1)),source:"manuale",weight:76,fat:18,bmr:1700});
    for(let i=1;i<=20;i++){ const d=shiftDate(todayISO(),-i), g=dayGoalRaw(d), f=k=>[{id:"x"+i+k,name:"Pasto",grams:300,kcal:Math.round(g*0.7/3),p:40,c:80,f:20}];
      localStorage.setItem("diario:day-"+d,JSON.stringify({...(dayDoc(d)||{}),meals:{colazione:f("a"),pranzo:f("b"),cena:f("c")}})); } return realTdee(); })()`);
  ok(n&&n.ok&&n.n>=19,'i giorni segnati tutti ma con meno cibo vengono scartati: '+JSON.stringify(n)); ok(n.real<n.M,'con il peso fermo e meno cibo il consumo deve uscire più basso');
});
prova('Battito: riposo misurato dall\'orologio, picco falso ignorato, zone dal test di soglia', async ({T})=>{
  const r=await T(`(()=>{ const D={}; for(let i=0;i<10;i++) D[shiftDate(todayISO(),-i)]=48+(i%3); localStorage.setItem("hf:rhrDay",JSON.stringify(D)); delete state.profile.hrRest; delete state.profile.hrMax;
    hist.items.push({id:"pk",date:shiftDate(todayISO(),-5),name:"Corsa",minutes:40,distance:8,avgHr:150,maxHr:212},{id:"pk2",date:shiftDate(todayISO(),-6),name:"Corsa",minutes:40,distance:8,avgHr:150,maxHr:186},{id:"pk3",date:shiftDate(todayISO(),-7),name:"Corsa",minutes:40,distance:8,avgHr:150,maxHr:185});
    const a={rest:hrRestOf(), max:hrMaxOf(), z0:zoneOf(150)}; state.profile.thr={date:todayISO(),lthr:170,pace:270,vdot:45}; a.z1=zoneOf(150); a.z2=zoneOf(171); return a; })()`);
  ok(r.rest===49,'battito a riposo '+r.rest+' invece di 49 (orologio)'); ok(r.max===186,'FC massima '+r.max+' (il picco falso 212 non va usato)'); ok(r.z1===1&&r.z2===4,'zone dal test di soglia sbagliate: '+JSON.stringify(r));
});
prova('Forma di corsa: se a parità di ritmo il battito sale, i ritmi del piano rallentano (e non due volte di fila)', async ({T})=>{
  const r=await T(`(()=>{ delete state.profile.hrRest; state.profile.hrMax=190; state.profile.hrRest=50; hist.items=hist.items.filter(x=>x.id!=="w1");
    for(let i=0;i<6;i++){ hist.items.push({id:"o"+i,date:shiftDate(todayISO(),-(40+i*5)),name:"Corsa",minutes:50,sec:3000,distance:10,avgHr:145,src:"watch"}); hist.items.push({id:"n"+i,date:shiftDate(todayISO(),-(2+i*4)),name:"Corsa",minutes:50,sec:3000,distance:10,avgHr:156,src:"watch"}); }
    race={goal:{date:shiftDate(todayISO(),90),km:21.0975,target:"1:40:13",vdot:46,name:"Mezza"},plan:{start:mondayOf(todayISO()),weeks:[{runs:[{wd:2,runType:"Facile",km:8,pace:"5:40"}]},{runs:[{wd:2,runType:"Facile",km:8,pace:"5:40"}]}]},adapt:"auto",feed:[]};
    const F=fitTrend(); raceFitDown(); const v1=race.goal.vdot; raceFitDown(); return {ratio:F&&F.ratio, v1, v2:race.goal.vdot}; })()`);
  ok(r.ratio<0.97,'il calo di forma non si vede: '+JSON.stringify(r)); ok(r.v1<46&&r.v1>=45,'livello non abbassato (o troppo): '+r.v1); ok(r.v2===r.v1,'abbassato due volte di fila');
});
prova('Già asciutto e senza ingrassare: niente deficit di base', async ({T})=>{
  const r=await T(`(()=>{ const p={...state.profile,recomp:1,goal:"definito"}; body.entries.push({id:"ln",date:todayISO(),source:"manuale",weight:76,fat:13,bmr:1700}); const a=targets(p); return {kcal:a.kcal,tdee:a.tdee}; })()`);
  vicino(r.kcal,r.tdee,5,'chi è asciutto finisce in deficit');
});
prova('Pesata del pomeriggio non sostituisce quella del mattino; esercizi fermi contati dopo lo scarico', async ({T})=>{
  const r=await T(`(()=>{ const t=todayISO(); body.entries=body.entries.filter(e=>!(e.date===t&&e.source==="bilancia")); body.entries.push({id:"mo",date:t,source:"bilancia",weight:75.4,h:7}); const R=Date.prototype.getHours; Date.prototype.getHours=function(){ return 19; };
    try{ scaleSave({weight:76.6,date:t,final:true},true); }finally{ Date.prototype.getHours=R; } return body.entries.filter(e=>e.date===t&&e.source==="bilancia").map(e=>e.weight); })()`);
  ok(r.length===1&&r[0]===75.4,'la pesata della sera ha preso il posto di quella del mattino: '+JSON.stringify(r));
  await T(`(()=>{ tlog.sessions=tlog.sessions||[]; [35,28,21,14,7].forEach((k,i)=>tlog.sessions.push({id:"dl"+k,date:shiftDate(todayISO(),-k),exercises:[{name:"Panca stretta",sets:[{kg:i===3?54:60,reps:8}]}]})); })(); 0`);
  ok(!(await T('gymStalls().map(x=>x.name)')).includes('Panca stretta'),'lo scarico viene contato come esercizio fermo');
});
prova('Grafica: calcolo delle calorie in una riga ed etichette di quanto è sicuro un numero', async ({T,errori})=>{
  await T('go("diario"); renderAll(); 1'); await new Promise(r=>setTimeout(r,500));
  const s=await T('(document.querySelector(".kh-calc")||{}).textContent||""'); ok(!s||/^= .*base/.test(s),'riga del calcolo strana: '+s);
  const b=await T(`(()=>{ race={goal:{date:shiftDate(todayISO(),60),km:21.0975,target:"1:40:13",vdot:45,name:"Mezza"}}; const box=document.createElement("div"); goalBoard(box,(ic,t)=>{ const d=el("div","pline"); d.append(el("span","ic",ic),el("span",null,t)); box.appendChild(d); }); return box.querySelectorAll(".sure").length+"|"+box.textContent; })()`);
  ok(+b.split("|")[0]>=1&&/stima|sicuro/.test(b),'manca l\'etichetta di quanto è sicura la previsione: '+b.slice(0,200)); ok(!errori.length,'errori: '+errori.join(' | '));
});
prova('Come stai stamattina: il pulsante toccato si colora e la risposta resta salvata', async ({T,pg})=>{
  await T('go("diario"); state.day.morn=null; renderMornCard(); 1');
  if(await T('$("mornCard").hidden')) return; // fuori dall'orario 4-14 la scheda non c'è
  await pg.locator('#mornCard .chip',{hasText:'Bene'}).first().click(); await new Promise(r=>setTimeout(r,300));
  ok(await T('state.day.morn&&state.day.morn.sq')===4,'la risposta sul sonno non è stata salvata');
  const bg=await pg.evaluate(()=>{ const b=document.querySelector('#mornCard .chip.on'); return b? getComputedStyle(b).backgroundColor : ''; });
  const bg0=await pg.evaluate(()=>{ const b=document.querySelector('#mornCard .chip:not(.on)'); return b? getComputedStyle(b).backgroundColor : ''; });
  ok(bg&&bg!==bg0,'il pulsante toccato non cambia colore: sembra che non funzioni');
});
prova('Corda comprata: nel riscaldamento della palestra si salta la corda al posto del cardio leggero, senza minuti in più', async ({T})=>{
  const r=await T(`(()=>{ const e=state.profile.equipment=state.profile.equipment||{}; e.items=Array.isArray(e.items)?e.items:[]; const out={};
    ["riscaldamento","riscaldamentoS"].forEach(k=>{ e.items=e.items.filter(x=>x!=="Corda per saltare"); const m0=stretchMin(k), n0=strEx(k).map(x=>x[0]);
      e.items.push("Corda per saltare"); const L=strEx(k), n=L.map(x=>x[0]); startStretch(k); const st=STR.steps.map(x=>x.n); STR.run=false; clearInterval(strDraw.t); $("strOv").hidden=true;
      out[k]={senza:n0.includes("Cardio leggero"), corda:n.includes("Salto della corda"), cardio:n.includes("Cardio leggero"), avvio:st.includes("Salto della corda"), m0, m1:stretchMin(k), fig:!!STR_FIG["Salto della corda"]}; });
    return out; })()`);
  for(const k in r){ const x=r[k]; ok(x.senza,k+': senza corda deve restare il cardio leggero'); ok(x.corda&&!x.cardio&&x.avvio,k+': con la corda il riscaldamento resta quello solito '+JSON.stringify(x)); ok(x.m1<=x.m0,k+': la corda allunga il riscaldamento ('+x.m0+' → '+x.m1+' min)'); ok(x.fig,'manca la figura della corda'); }
});
prova('Step: le tre altezze 10,5, 15 e 20 cm restano scritte intere tra gli attrezzi (caso 30/12, la virgola spezzava la voce)', async ({T,pg})=>{
  await T(`(()=>{ const p=state.profile; p.equipment={items:["Manubri","Step"],other:"Minibands, Step regolabile 10, 5-15-20 cm, Foam roller"}; delete p.eqSeed11; p.eqSeed10=1; save("profile",p); return 1; })()`);
  await pg.reload(); await pg.waitForFunction(()=>window.__T&&window.__T('!!state.profile'),null,{timeout:15000}); await new Promise(r=>setTimeout(r,2500));
  const r=await T(`(()=>{ const L=String(state.profile.equipment.other||"").split(/,\\s*/).filter(Boolean); return {L, mine:hfMine(state.profile)}; })()`);
  ok(r.mine,'profilo di prova non trattato come il telefono di Daniele');
  const st=r.L.filter(x=>/step/i.test(x)); ok(st.length===1,'voci dello step: '+JSON.stringify(r.L));
  ok(/10½/.test(st[0])&&/15/.test(st[0])&&/20 cm/.test(st[0]),'altezze mancanti: '+st[0]);
  ok(!r.L.some(x=>/^5-15-20/.test(x)),'pezzo rotto rimasto: '+JSON.stringify(r.L));
  ok(r.L.includes('Minibands')&&r.L.includes('Foam roller'),'altri attrezzi persi: '+JSON.stringify(r.L));
});
prova('Attrezzi comprati: kettlebell e cinghie entrano nella scheda salvata al posto di un esercizio, senza serie in più', async ({T})=>{
  const r=await T(`(()=>{ const e=state.profile.equipment=state.profile.equipment||{}; e.items=["Manubri","Panca regolabile"]; e.other="";
    const mk=()=>({name:"Prova",days:[{title:"Lunedì – Gambe",exercises:[{name:"Squat con bilanciere",sets:4,reps:"6-8",rest:"120 s"},{name:"Leg curl con manubrio",sets:3,reps:"10-12",rest:"60 s"},{name:"Affondi con manubri",sets:3,reps:"10",rest:"60 s"}]},{title:"Giovedì – Tirata",exercises:[{name:"Trazioni alla sbarra",sets:4,reps:"6-8",rest:"120 s"},{name:"Rematore con manubrio",sets:3,reps:"10",rest:"90 s"}]},{title:"Sabato – Corsa",kind:"run",exercises:[]}],weekMap:{0:null,1:0,2:null,3:null,4:1,5:null,6:2},startDate:mondayOf(todayISO()),fromCoach:true});
    state.program=mk(); const senza=eqProgFix({quiet:true}).length;
    e.items.push("Kettlebell","TRX / anelli"); e.other="Kettlebell regolabile 12-24 kg, Cinghie da sospensione, Tavoletta propriocettiva";
    const sets0=state.program.days.flatMap(d=>d.exercises).reduce((a,x)=>a+x.sets,0), n0=state.program.days.flatMap(d=>d.exercises).length;
    const fatti=eqProgFix({quiet:true}); const ex=state.program.days.flatMap(d=>d.exercises), nomi=ex.map(x=>x.name);
    const ancora=eqProgFix({quiet:true}).length, manca=eqProgMissing();
    state.program=mk(); state.program.eqNo={kb:1,trx:1}; const no=eqProgFix({quiet:true}).length;
    return {senza,fatti:fatti.map(o=>o.to),nomi,sets:ex.reduce((a,x)=>a+x.sets,0),sets0,n:ex.length,n0,ancora,manca,no,affondi:nomi.includes("Affondi con manubri")}; })()`);
  ok(r.senza===0,'senza attrezzi nuovi la scheda non va toccata');
  ok(r.nomi.includes('Swing con il kettlebell')&&!r.nomi.includes('Leg curl con manubrio'),'il kettlebell non è entrato al posto del leg curl: '+r.nomi.join(', '));
  ok(r.nomi.includes('Rematore inverso alle cinghie')&&!r.nomi.includes('Rematore con manubrio'),'le cinghie non sono entrate al posto del rematore: '+r.nomi.join(', '));
  ok(r.sets===r.sets0&&r.n===r.n0,'serie o esercizi in più: '+r.sets0+' → '+r.sets);
  ok(r.ancora===0&&!r.manca.length,'rifà il cambio o dice che manca ancora qualcosa: '+r.manca.join(','));
  ok(r.no===0,'dopo «Annulla» non deve rifarlo da solo'); ok(r.affondi,'lo step non è arrivato: gli affondi non vanno cambiati');
});
prova('Attrezzi comprati: tavoletta e kettlebell dentro le routine guidate, stesso tempo', async ({T})=>{
  const r=await T(`(()=>{ const e=state.profile.equipment=state.profile.equipment||{}; e.items=["Manubri"]; e.other=""; const out={};
    const n0g=strEx("ginocchia").map(x=>x[0]), m0g=stretchMin("ginocchia"), n0s=strEx("schienaforte").map(x=>x[0]), m0s=stretchMin("schienaforte");
    e.other="Tavoletta propriocettiva, Kettlebell regolabile 12-24 kg"; e.items.push("Kettlebell");
    const ng=strEx("ginocchia").map(x=>x[0]), ns=strEx("schienaforte").map(x=>x[0]), nsc=strEx("sciprep").map(x=>x[0]);
    startStretch("ginocchia"); const st=STR.steps.map(x=>x.n); STR.run=false; clearInterval(strDraw.t); $("strOv").hidden=true;
    return {prima:n0g.includes("Equilibrio su una gamba")&&n0s.includes("Camminata con un manubrio"), ng:ng.includes("Equilibrio sulla tavoletta")&&!ng.includes("Equilibrio su una gamba"), nsc:nsc.includes("Equilibrio sulla tavoletta"),
      ns:ns.includes("Camminata con il kettlebell"), inch:/kettlebell/.test(strEx("schienaforte").find(x=>x[0]==="Inchino dall'anca")[1]), avvio:st.includes("Equilibrio sulla tavoletta"),
      tempo:stretchMin("ginocchia")===m0g&&stretchMin("schienaforte")===m0s, fig:!!STR_FIG["Equilibrio sulla tavoletta"]&&!!STR_FIG["Camminata con il kettlebell"]&&figSVG("Equilibrio sulla tavoletta").length>50}; })()`);
  ok(r.prima,'senza attrezzi le routine devono restare quelle di prima'); ok(r.ng&&r.avvio,'la tavoletta non è nella routine Ginocchia forti'); ok(r.nsc,'la tavoletta non è nella preparazione allo sci');
  ok(r.ns&&r.inch,'il kettlebell non è in Schiena forte'); ok(r.tempo,'la routine si è allungata'); ok(r.fig,'mancano le figure delle versioni con attrezzo');
});
prova('Rifai la scheda: la richiesta al coach chiede per forza gli attrezzi comprati', async ({T})=>{
  const r=await T(`(()=>{ const e=state.profile.equipment=state.profile.equipment||{}; e.items=["Manubri","Kettlebell","TRX / anelli"]; e.other="Cinghie da sospensione"; csGet(); const g=cs.sports.includes("palestra")? cs.sp.palestra : {days:[1],place:"casa"}; let t=""; try{ t=csPrompt(g,null,false,false); }catch(err){ t="ERR "+err.message; } return t; })()`);
  ok(/ATTREZZI COMPRATI DA USARE PER FORZA/.test(r)&&/Kettlebell/.test(r)&&/Cinghie da sospensione/.test(r),'la richiesta al coach non obbliga a usare gli attrezzi comprati: '+r.slice(0,200));
});
prova('Cena segnata: all\'apertura non sparisce (copia vecchia, sincronizzazione e passi del telefono, caso 28/12)', async ({T,pg})=>{
  // 1) un'altra parte dell'app (sincronizzazione o un'altra finestra) scrive sul telefono il giorno con la cena; poi arrivano i passi del telefono
  await T(`(()=>{ const d=JSON.parse(localStorage.getItem("diario:day-"+state.date)); d.meals.cena=[{id:"cola1",name:"Caramelle gommose alla cola",grams:100,kcal:348,p:3.5,c:82,f:0.5}]; localStorage.setItem("diario:day-"+state.date,JSON.stringify(d)); return 0; })()`);
  await T(`aaDayDo(state.date,d=>{ d.activity={...(d.activity||{}),steps:1375,src:"phone",via:"Telefono"}; return true; })`); await new Promise(r=>setTimeout(r,300));
  const st=await pg.evaluate(()=>JSON.parse(localStorage.getItem('diario:day-'+window.__T('state.date'))));
  ok(st.meals.cena&&st.meals.cena.length===1,'i passi del telefono hanno risalvato il giorno senza la cena');
  ok(st.activity&&st.activity.steps===1375,'passi non salvati');
  ok(await T('dayEatenKcal(state.day)')===160+348,'la cena non si vede nel Diario: '+await T('dayEatenKcal(state.day)'));
  // 2) prima che il giorno sia caricato nessuno può salvarlo (prima si salvava un giorno vuoto o quello vecchio)
  await T(`(()=>{ dayLoadedFor=null; state.day={meals:{},workouts:[]}; saveDay(); dayLoadedFor=state.date; return 0; })()`); await new Promise(r=>setTimeout(r,300));
  const st2=await pg.evaluate(()=>JSON.parse(localStorage.getItem('diario:day-'+window.__T('state.date'))));
  ok(st2.meals.cena&&st2.meals.colazione,'un giorno non ancora caricato ha cancellato i pasti');
  await T('loadDay()'); await new Promise(r=>setTimeout(r,200));
  ok(await T('dayEatenKcal(state.day)')===160+348,'dopo la ricarica la cena manca');
  // 3) sincronizzazione: un pasto segnato mentre si scaricano i dati dal cloud non perde la sua ora e non viene coperto dalla copia del cloud
  const r=await T(`(async()=>{ const k="day-"+state.date, old=new Date(Date.now()-3600e3).toISOString(); const m=jget("mtimes",{}); m[k]=old; jset("mtimes",m); jset("dirty",[]);
    const remote={...JSON.parse(localStorage.getItem("diario:"+k))}; remote.meals={...remote.meals}; delete remote.meals.cena;
    const up=[]; SY.user={id:"u"}; SY.client={from:()=>({select:()=>({order:()=>({range:async()=>{ state.day.meals.cena=[...(state.day.meals.cena||[]),{id:"x2",name:"Acqua",grams:200,kcal:0,p:0,c:0,f:0}]; saveDay(); await new Promise(z=>setTimeout(z,50));
        return {data:[{key:k,value:remote,updated_at:new Date(Date.now()-60e3).toISOString()}],error:null}; }})}), upsert:async rows=>{ up.push(...rows); return {error:null}; }})};
    await pull(); const loc=JSON.parse(localStorage.getItem("diario:"+k)); SY.user=null; SY.client=null;
    return {cena:(loc.meals.cena||[]).length, mt:jget("mtimes",{})[k], old, sent:up.filter(x=>x.key===k).map(x=>(x.value.meals.cena||[]).length)}; })()`);
  ok(r.cena===2,'la copia del cloud ha coperto la cena segnata durante lo scaricamento: '+JSON.stringify(r));
  ok(r.mt!==r.old,'l\'ora del salvataggio è stata riscritta con quella vecchia');
  ok(r.sent.length&&r.sent.every(n=>n===2),'al cloud è andata una copia senza la cena: '+JSON.stringify(r.sent));
});
prova('Dieta: il giorno dopo si vede il piano di oggi e il ＋ segna l\'alimento come mangiato (caso 29/12)', async ({T,pg})=>{
  await T(`(()=>{ const meals=[{id:"colazione",name:"Colazione",foods:[{name:"Latte",grams:400,kcal:197,p:20,c:20,f:4},{name:"Pane in cassetta",grams:90,kcal:253,p:7.5,c:48,f:3},{name:"Marmellata",grams:40,kcal:100,p:0,c:24,f:0}]},{id:"pranzo",name:"Pranzo",foods:[{name:"Riso",grams:80,kcal:280,p:6,c:60,f:1}]},{id:"cena",name:"Cena",foods:[{name:"Pollo",grams:150,kcal:170,p:35,c:0,f:2}]}];
    state.diet={plan:{days:[1,2,3,4,5,6,0].map(w=>({weekday:w,label:WD_NAME[w],meals:JSON.parse(JSON.stringify(meals))}))}}; delete state.day.meals.colazione; saveDay();
    const ieri=new Date(shiftDate(todayISO(),-1)+"T12:00:00").getDay(); dietDayIdx=planDays(state.diet.plan).findIndex(d=>d.weekday===ieri); dietDayFor=shiftDate(todayISO(),-1); go("dieta"); return 0; })()`);
  await new Promise(r=>setTimeout(r,800));
  ok(await T('planDays(state.diet.plan)[dietDayIdx].weekday')===await T('new Date(todayISO()+"T12:00:00").getDay()'),'la Dieta mostra ancora il giorno di ieri');
  await pg.evaluate(()=>document.querySelectorAll('details.pm').forEach(d=>d.open=true));
  const b=await pg.$('button.pm-one[aria-label*="Pane in cassetta"]'); ok(b,'manca il ＋ del pane'); await b.click(); await new Promise(r=>setTimeout(r,800));
  ok((await T('(state.day.meals.colazione||[]).length'))===1,'il pane non è finito nel diario');
  ok(!(await pg.$('button.pm-one[aria-label*="Pane in cassetta"]')),'dopo il ＋ il pane si può aggiungere di nuovo');
});
prova('Dieta: gli altri giorni della settimana restano vicini al loro obiettivo (caso 30/12: giovedì 3596 su 2620)', async ({T})=>{
  const r=await T(`(()=>{ const big=k=>[{id:"colazione",name:"Colazione",foods:[{name:"Latte",grams:400,kcal:197,p:20,c:20,f:4},{name:"Muesli",grams:115*k,kcal:512*k,p:11.5*k,c:74.8*k,f:17.3*k},{name:"Pane in cassetta",grams:54,kcal:151,p:4.5,c:28.8,f:1.8},{name:"Marmellata",grams:20,kcal:50,p:0,c:12,f:0}]},
      {id:"pranzo",name:"Pranzo",foods:[{name:"Pasta",grams:190*k,kcal:670*k,p:26.4*k,c:134*k,f:3.2*k},{name:"Petto di pollo",grams:180,kcal:198,p:40.8,c:0,f:2.4},{name:"Zucchine",grams:190,kcal:32,p:2.5,c:5,f:0},{name:"Olio extravergine d'oliva",grams:15,kcal:135,p:0,c:0,f:15}]},
      {id:"cena",name:"Cena",foods:[{name:"Riso Basmati",grams:150*k,kcal:525*k,p:12*k,c:117*k,f:1.5*k},{name:"Uova",grams:200,kcal:280,p:24,c:2,f:20},{name:"Insalata",grams:240,kcal:48,p:2.4,c:7,f:0},{name:"Olio extravergine d'oliva",grams:25,kcal:225,p:0,c:0,f:25},{name:"Pane",grams:150*k,kcal:405*k,p:12*k,c:75*k,f:3*k},{name:"Mela",grams:300,kcal:150,p:0,c:40,f:0}]}];
    const oggi=new Date(todayISO()+"T12:00:00").getDay(), sett=shiftDate(todayISO(),-6);
    state.diet={plan:{calibrated:true,fixV:7,spreadOk:true,days:[1,2,3,4,5,6,0].map(w=>({weekday:w,label:WD_NAME[w],meals:big(w===oggi?0.6:1),...(w===oggi?{}:{syncedFor:"c2|"+sett+"|3834|colazione,pranzo|172"})}))}};
    save("diet",state.diet); go("dieta"); renderDietAI();
    const wt=weekTargets(), out=[]; planDays(state.diet.plan).forEach(d=>{ if(d.weekday===oggi) return; const t=wt.find(x=>x.wd===d.weekday), k=sumMeals(d.meals).kcal; if(Math.abs(k-t.kcal)/t.kcal>0.05) out.push(WD_NAME[d.weekday]+" "+Math.round(k)+" su "+Math.round(t.kcal)); });
    return out.join("; "); })()`);
  ok(!r,'giorni lontani dall\'obiettivo: '+r);
});
prova('Foto esercizi: camminata con il kettlebell da un lato e ponte con miniband non mostrano la foto sbagliata (casi 30/12)', async ({T})=>{
  const r=await T(`(()=>{ const k="Camminata con il kettlebell da un lato (Suitcase carry)", b="Ponte per i glutei con miniband";
    const fk=exFig(k,{name:k,equip:"Kettlebell"}), fb=exFig(b,{name:b,equip:"Minibands"}), fp=exFig("Ponte per i glutei",{name:"Ponte per i glutei"});
    const dk=exdbDemo(k,{name:k,equip:"Kettlebell"}).innerHTML, db=exdbDemo(b,{name:b,equip:"Minibands"}).innerHTML;
    return {fk, fb, fp, dk:/str-fig/.test(dk)&&!/Farmers/.test(dk), db:/str-fig/.test(db)&&!/Butt_Lift/.test(db)&&/class="band"/.test(db), rule:exdbRule(k,{name:k})}; })()`);
  ok(r.fk==='Camminata con il kettlebell'&&r.dk,'la camminata con il kettlebell mostra ancora la foto del Farmers Walk ('+r.fk+')');
  ok(r.rule===null,'la regola della foto porta ancora al Farmers Walk');
  ok(r.fb==='Ponte con miniband'&&r.db,'il ponte con miniband mostra ancora il ponte senza elastico ('+r.fb+')');
  ok(r.fp==='Ponte per i glutei','il ponte senza elastico deve restare quello di prima');
  const c=await T(`[exdbRule("Rematore inverso alle cinghie da sospensione",{equip:"Cinghie da sospensione"}), exdbRule("Rematore inverso alla sbarra",{}), EXLOCAL.has("Inverted_Row_with_Straps")]`);
  ok(c[0]==='Inverted_Row_with_Straps'&&c[2],'il rematore alle cinghie mostra ancora la foto col bilanciere ('+c[0]+')');
  ok(c[1]==='Inverted_Row','il rematore inverso senza cinghie deve restare quello di prima');
});
prova('Esercizi: ognuno ha la frase «A cosa ti serve» giusta (richiesta 30/12)', async ({T})=>{
  const L=["Panca piana con bilanciere","Squat con bilanciere","Stacco rumeno con manubri","Hip thrust","Lat machine","Rematore con manubrio","Plank","Plank laterale","Calf raise in piedi","Nordic curl","Affondi in camminata","Alzate laterali con manubri","Curl con manubri","French press","Face pull al cavo","Pallof press al cavo","Flessioni laterali del busto con manubrio","Passi laterali con miniband","Camminata con il kettlebell da un lato (Suitcase carry)","Leg press","Military press","Trazioni alla sbarra","Piegamenti sulle braccia","Crunch","Stretching","Riscaldamento","Skip alto","Corsa sul tapis roulant","Circuito (Bridge, Calf Raise, Squat isometrico al muro)","Leg curl sdraiato","Pec deck"];
  const r=await T(`(${JSON.stringify(L)}).map(n=>[n,exWhy(n,{name:n})])`);
  const vuoti=r.filter(z=>!z[1]); ok(!vuoti.length,'esercizi senza spiegazione: '+vuoti.map(z=>z[0]).join(', '));
  const W=Object.fromEntries(r);
  ok(/addome/.test(W["Flessioni laterali del busto con manubrio"]),'le flessioni laterali del busto non parlano dell\'addome: '+W["Flessioni laterali del busto con manubrio"]);
  ok(/Polpacci/.test(W["Calf raise in piedi"]),'calf raise: '+W["Calf raise in piedi"]);
  ok(/addome/i.test(W["Pallof press al cavo"]),'pallof: '+W["Pallof press al cavo"]);
  ok(/Presa/.test(W["Camminata con il kettlebell da un lato (Suitcase carry)"]),'camminata kettlebell: '+W["Camminata con il kettlebell da un lato (Suitcase carry)"]);
  ok(/Più esercizi/.test(W["Circuito (Bridge, Calf Raise, Squat isometrico al muro)"]),'circuito: '+W["Circuito (Bridge, Calf Raise, Squat isometrico al muro)"]);
  ok(/Scioglie/.test(W["Stretching"])&&/Prepara/.test(W["Riscaldamento"]),'stretching/riscaldamento sbagliati');
});
function verOf(html){ const m=/id="verLine">HealthFit · versione (\d+)\.(\d+)/.exec(html); return m? +m[1]*1000+ +m[2] : null; }
function cacheOf(sw){ const m=/const CACHE="hf-v(\d+)"/.exec(sw); return m? +m[1] : null; }
function provaVersione(base){
  const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'), sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  const v=verOf(html), c=cacheOf(sw); const out=[];
  if(v==null) out.push('numero di versione non trovato in index.html'); if(c==null) out.push('cache hf-vNNN non trovata in sw.js');
  if(base){ let h0='',s0=''; try{ h0=execSync(`git show ${base}:index.html`,{cwd:ROOT,maxBuffer:64e6}).toString(); s0=execSync(`git show ${base}:sw.js`,{cwd:ROOT}).toString(); }catch{ return out; }
    if(h0!==html){ if(!(v>verOf(h0))) out.push('index.html è cambiato ma il numero di versione non è salito'); if(!(c>cacheOf(s0))) out.push('index.html è cambiato ma la cache in sw.js non è salita (hf-v'+c+')'); } }
  return out;
}

(async()=>{
  const ai=process.argv.indexOf('--base'), base= ai>0? process.argv[ai+1] : null;
  const solo=(process.argv.find(a=>a.startsWith('--solo='))||'').slice(7);
  const srv=await start(0), port=srv.address().port, url=`http://127.0.0.1:${port}/`;
  const browser=await chromium.launch();
  let falliti=0, n=0;
  for(const p of PROVE){ if(solo&&!p.nome.toLowerCase().includes(solo.toLowerCase())) continue; n++;
    const ctx=await browser.newContext({serviceWorkers:'block',timezoneId:'Europe/Rome',locale:'it-IT',viewport:{width:412,height:900}});
    await ctx.addInitScript(seed);
    await ctx.route('**/*',r=>{ const u=r.request().url(); if(u.startsWith(url)) return r.continue(); return r.fulfill({status:200,body:'',contentType:'text/plain'}); });
    const pg=await ctx.newPage(), errori=[]; pg.on('pageerror',e=>errori.push(e.message));
    const T=expr=>pg.evaluate(s=>window.__T(s),expr);
    try{ await pg.goto(url); await pg.waitForFunction(()=>window.__T&&window.__T('!!state.profile'),null,{timeout:15000}); await new Promise(r=>setTimeout(r,2500));
      await Promise.race([p.fn({T,pg,errori}), new Promise((_,rj)=>setTimeout(()=>rj(new Error('tempo scaduto (30 s)')),30000))]);
      if(errori.length) throw new Error('errori nella pagina: '+errori.join(' | '));
      console.log('  ✓ '+p.nome); }
    catch(e){ falliti++; console.log('  ✗ '+p.nome+'\n      → '+String(e.message||e).split('\n')[0]); }
    await ctx.close(); }
  if(!solo){ n++; const v=provaVersione(base); if(v.length){ falliti++; console.log('  ✗ Versione e cache\n      → '+v.join('; ')); } else console.log('  ✓ Versione e cache'+(base?' salite rispetto a '+base:'')); }
  await browser.close(); srv.close();
  console.log(`\n${n-falliti} prove su ${n} superate.`+(falliti? ` ${falliti} FALLITE: questa versione NON va pubblicata.` : ' Si può pubblicare.'));
  process.exit(falliti?1:0);
})().catch(e=>{ console.error(e); process.exit(2); });
