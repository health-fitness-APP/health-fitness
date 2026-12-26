// DATI INVENTATI per le prove (il repository è pubblico: mai dati veri).
// Questa funzione gira nel browser prima dell'app e riempie localStorage come farebbe l'app.
module.exports=function seed(){
  const iso=d=>{ const z=new Date(d.getTime()-d.getTimezoneOffset()*60000); return z.toISOString().slice(0,10); };
  const day=k=>{ const d=new Date(); d.setDate(d.getDate()+k); return iso(d); };
  const put=(k,v)=>localStorage.setItem('diario:'+k,JSON.stringify(v));
  if(localStorage.getItem('diario:profile')) return;   // già seminato (dopo un ricaricamento restano i dati dell'app)
  put('profile',{name:'Persona di prova',age:40,height:178,weight:76,sex:'m',goal:'salute',activity:1.375,meals:[{id:'colazione',name:'Colazione'},{id:'pranzo',name:'Pranzo'},{id:'cena',name:'Cena'}]});
  // 8 pesate normali (grasso 18%, metabolismo 1700)
  const entries=[]; for(let i=8;i>=1;i--) entries.push({id:'b'+i,date:day(-i*2),source:'manuale',weight:76+(i%3)*0.2,fat:18+(i%2)*0.3,bmr:1700+(i%3)*10});
  put('body',{entries});
  // una corsa vera 3 giorni fa e una palestra 2 giorni fa
  const items=[{id:'w1',date:day(-3),name:'Corsa',minutes:50,sec:3000,distance:10,pace:'5:00',start:'08:00',avgHr:145,kcal:600,src:'watch'},
               {id:'w2',date:day(-2),name:'Palestra',minutes:60,start:'18:00',kcal:300}];
  put('workoutHistory',{items});
  put('day-'+day(-3),{meals:{pranzo:[{id:'f1',name:'Pasta al pomodoro',grams:100,kcal:520,p:15,c:90,f:10}]},workouts:[{...items[0]}]});
  put('day-'+day(-2),{meals:{},workouts:[{...items[1]}]});
  put('day-'+day(0),{meals:{colazione:[{id:'f2',name:'Yogurt greco',grams:170,kcal:160,p:17,c:6,f:7}]},workouts:[],activity:{steps:6000,src:'phone'}});
  localStorage.setItem('hf:seeded','1');
};
