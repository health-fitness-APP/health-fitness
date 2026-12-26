// Piccolo server per le prove: serve la cartella del repository e aggiunge a index.html un "gancio" (window.__T)
// che permette alle prove di chiamare le funzioni interne dell'app. Il file vero non viene toccato.
const http=require('http'), fs=require('fs'), path=require('path');
const ROOT=path.resolve(__dirname,'..');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
function withHook(html){
  const start=html.indexOf('(() => {\nconst $ = id'); if(start<0) throw new Error('script principale non trovato in index.html');
  const end=html.indexOf('\n})();\n</script>',start); if(end<0) throw new Error('fine dello script principale non trovata');
  return html.slice(0,end)+'\nwindow.__T=(s)=>eval(s);'+html.slice(end);
}
function start(port){ return new Promise(res=>{
  const srv=http.createServer((q,r)=>{ let p=decodeURIComponent(q.url.split('?')[0]); if(p.endsWith('/')) p+='index.html';
    const f=path.join(ROOT,p); if(!f.startsWith(ROOT)){ r.writeHead(403); return r.end(); }
    fs.readFile(f,(e,d)=>{ if(e){ r.writeHead(404); return r.end(); }
      if(p==='/index.html') d=Buffer.from(withHook(d.toString('utf8')),'utf8');
      r.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream'}); r.end(d); }); });
  srv.listen(port||0,'127.0.0.1',()=>res(srv)); }); }
module.exports={start};
