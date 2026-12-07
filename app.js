{
const $=id=>document.getElementById(id);
let ac=null,orig=null,instru=null,song='Ma reprise',lines=[],voice=null,nodes=[],t0=0,mode=null,syncIdx=0,mr=null,stream=null,chunks=[],raf=0;
const AC=()=>ac||(ac=new(window.AudioContext||window.webkitAudioContext)());
// iPhone : le mode silencieux coupe le son de l'app (pas celui de YouTube) ; on demande le mode « lecture »
function audioMode(m){try{if(navigator.audioSession)navigator.audioSession.type=m}catch(e){}}
audioMode('playback');
// iPhone : un moteur audio créé avant l'accès au micro reste muet après la prise → on en refait un neuf au moment de réécouter
let acTainted=false;
function freshAC(){if(acTainted&&ac){try{ac.close()}catch(e){}ac=null;acTainted=false}const c=AC();try{c.resume()}catch(e){}return c}
const st=m=>$('st').textContent=m;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fmt=s=>{s=Math.max(0,s);return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')};
const safe=s=>s.replace(/[^\p{L}\p{N} ._-]/gu,'').trim()||'reprise';

async function removeVocals(b){
 if(b.numberOfChannels<2){st('Fichier mono : la voix ne peut pas être retirée par cette méthode.');return b}
 const o=new OfflineAudioContext(2,b.length,b.sampleRate),s=o.createBufferSource();s.buffer=b;
 const sp=o.createChannelSplitter(2),l=o.createGain(),r=o.createGain(),side=o.createGain();r.gain.value=-1;
 s.connect(sp);sp.connect(l,0);sp.connect(r,1);l.connect(side);r.connect(side);
 const hp=o.createBiquadFilter();hp.type='highpass';hp.frequency.value=180;side.connect(hp);
 const mid=o.createGain();mid.gain.value=.5;s.connect(mid);
 const lp=o.createBiquadFilter();lp.type='lowpass';lp.frequency.value=180;mid.connect(lp);
 hp.connect(o.destination);lp.connect(o.destination);s.start();
 return o.startRendering();
}
async function prepare(){
 if(!orig)return;
 instru=$('rm').checked?await removeVocals(orig):orig;
 if(cutB>cutA)instru=slice(instru,cutA,cutB);
 let m='Prêt : '+fmt(instru.duration)+($('rm').checked?', voix atténuée':'');
 if(target&&Math.abs(target-instru.duration)>3)m+='. Attention : durée différente des paroles ('+fmt(target)+') : ce n’est peut-être pas la même version, ajuste via « Caler les paroles à la main » si ça décale.';
 st(m);$('dlI').disabled=false;ytShow();checkTV();render(0);
}
let target=0,picked=false,found=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// ---------- recherche des paroles : titre, artiste ou lien YouTube ; plusieurs essais avant d'abandonner
async function getJ(url,ms=9000){
 let last;
 for(const u of [url]){
  try{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);const r=await fetch(u,{signal:c.signal});clearTimeout(t);if(r.ok)return await r.json();last=new Error('code '+r.status)}
  catch(e){last=e.name==='AbortError'?new Error('délai dépassé'):e}
 }
 throw last;
}
// nettoie un titre de vidéo : « Artiste - Titre (Clip officiel) [4K] ft. X » → artiste, titre
function cleanTitle(t,author=''){
 t=String(t||'').replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu,'')
  .replace(/\s*[\(\[【][^\)\]】]*(official|officiel|clip|video|vidéo|audio|lyrics?|paroles|visuali[sz]er|mv|m\/v|hd|4k|remaster|explicit|live|music)[^\)\]】]*[\)\]】]/gi,'')
  .replace(/\s*\|.*$/,'').replace(/\s+(ft\.?|feat\.?|featuring)\s+.*$/i,'').replace(/["“”]/g,'').replace(/\s{2,}/g,' ').trim();
 const m=t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
 if(m)return{artist:m[1].trim(),title:m[2].trim()};
 return{artist:String(author).replace(/\s*-\s*Topic$/i,'').replace(/VEVO$/i,'').replace(/\s*(official|officiel)$/i,'').trim(),title:t};
}
const ytIdOf=v=>{const m=String(v).match(/(?:youtube\.com\/(?:watch\?.*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/);return m&&m[1]};
async function ytInfo(id){
 const w='https://www.youtube.com/watch?v='+id;
 return await getJ('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent(w));
}
function lyrRank(x,want){
 let sc=x.syncedLyrics?3:0;
 if(want.title&&ikey(x.trackName).includes(ikey(want.title)))sc+=4;
 if(want.artist&&ikey(x.artistName).includes(ikey(want.artist).split(' ')[0]||'~'))sc+=3;
 return sc;
}
let lastQ={artist:'',title:'',q:''};
async function search(q){
 q=q.trim();if(!q)return;$('q').value=q;
 $('res').innerHTML='<p class="s">Recherche…</p>';
 let want={artist:'',title:''};
 const yid=ytIdOf(q);
 if(yid){
  $('res').innerHTML='<p class="s">Lecture du titre de la vidéo…</p>';
  try{const j=await ytInfo(yid);want=cleanTitle(j.title,j.author_name);q=(want.artist+' '+want.title).trim();$('q').value=want.artist?want.artist+' - '+want.title:want.title}
  catch(e){$('res').innerHTML='<p class="s">Impossible de lire ce lien. Tape plutôt le titre et l’artiste.</p>';return}
 }else{const c=cleanTitle(q);if(c.artist)want=c;else want={artist:'',title:c.title};q=(want.artist+' '+want.title).trim()||q}
 lastQ={...want,q};
 const enc=encodeURIComponent,U='https://lrclib.net/api/search?';
 const tries=[U+'q='+enc(q)];
 if(want.artist)tries.push(U+'track_name='+enc(want.title)+'&artist_name='+enc(want.artist));
 if(want.title&&want.title!==q)tries.push(U+'track_name='+enc(want.title));
 const simple=q.replace(/\s*\(.*?\)\s*/g,' ').replace(/[^\p{L}\p{N}' ]+/gu,' ').replace(/\s{2,}/g,' ').trim();
 if(simple&&simple!==q)tries.push(U+'q='+enc(simple));
 const got=await Promise.allSettled(tries.map(u=>getJ(u)));
 const seen=new Set();let all=[];
 for(const g of got)if(g.status==='fulfilled'&&Array.isArray(g.value))for(const x of g.value)if(!seen.has(x.id)){seen.add(x.id);all.push(x)}
 // dernier recours : paroles sans minutage (lyrics.ovh)
 if(!all.some(x=>!x.instrumental&&(x.syncedLyrics||x.plainLyrics))&&want.artist&&want.title){
  try{const j=await getJ('https://api.lyrics.ovh/v1/'+enc(want.artist)+'/'+enc(want.title));if(j.lyrics)all.push({id:'ovh',trackName:want.title,artistName:want.artist,plainLyrics:j.lyrics.replace(/\r/g,'').replace(/\n{3,}/g,'\n\n').trim(),duration:0})}catch(e){}
 }
 if(!got.some(g=>g.status==='fulfilled')&&!all.length){
  const off=location.protocol==='file:'||!/^https?:$/.test(location.protocol);
  $('res').innerHTML='<p class="s">Pas de connexion pour chercher les paroles. '+(off?'Ouvre l’app depuis son adresse web. ':'Vérifie ta connexion, puis réessaie. ')+'</p>'+manualBox(q);return}
 found=all.filter(x=>!x.instrumental&&(x.syncedLyrics||x.plainLyrics)).sort((a,b)=>lyrRank(b,want)-lyrRank(a,want)).slice(0,8);
 $('res').innerHTML=found.length?found.map((x,i)=>'<button class="it" data-i="'+i+'"><span><b>'+esc(x.trackName)+'</b><small>'+esc(x.artistName)+(x.albumName?', '+esc(x.albumName):'')+(x.duration?', '+fmt(x.duration):'')+'</small></span><span class="tag'+(x.syncedLyrics?' y">synchro':'">texte')+'</span>'+((x.duration&&x.duration<150)?'<span class="tag y">version courte</span>':'')+(isJP(x.syncedLyrics||x.plainLyrics)?'<span class="tag">japonais</span>':(isJP(x.trackName+x.artistName)?'<span class="tag y">romaji</span>':''))+'</button>').join('')+'<details class="nf"><summary>Pas le bon titre ?</summary>'+manualBox(q)+'</details>':'<p class="s">Paroles introuvables pour « '+esc(q)+' ».</p>'+manualBox(q);
}
// pas trouvé : on cherche les paroles sur Google, on les colle, et l'app continue comme d'habitude
function manualBox(q){
 return '<div class="mb"><a class="btn wide" target="_blank" rel="noopener" href="https://www.google.com/search?q='+encodeURIComponent(q+' paroles')+'">Chercher les paroles sur Google</a>'
  +'<textarea id="mly" placeholder="Copie les paroles depuis Google et colle-les ici"></textarea>'
  +'<button id="bMly" class="p wide">Utiliser ces paroles</button></div>';
}
document.addEventListener('click',e=>{
 if(!e.target.closest('#bMly'))return;
 const t=$('mly').value.trim();if(!t)return $('mly').focus();
 const w=lastQ.title?lastQ:cleanTitle($('q').value);
 pickSong({trackName:w.title||$('q').value.trim()||'Mon titre',artistName:w.artist||'',plainLyrics:t,duration:0});
});
const isJP=t=>/[぀-ヿ一-鿿]/.test(t||'');
let jpOrig=null;
const loadJS=src=>new Promise((ok,ko)=>{const e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=()=>ko(new Error('script'));document.head.appendChild(e)});
const KT={ア:'a',イ:'i',ウ:'u',エ:'e',オ:'o',カ:'ka',キ:'ki',ク:'ku',ケ:'ke',コ:'ko',サ:'sa',シ:'shi',ス:'su',セ:'se',ソ:'so',タ:'ta',チ:'chi',ツ:'tsu',テ:'te',ト:'to',ナ:'na',ニ:'ni',ヌ:'nu',ネ:'ne',ノ:'no',ハ:'ha',ヒ:'hi',フ:'fu',ヘ:'he',ホ:'ho',マ:'ma',ミ:'mi',ム:'mu',メ:'me',モ:'mo',ヤ:'ya',ユ:'yu',ヨ:'yo',ラ:'ra',リ:'ri',ル:'ru',レ:'re',ロ:'ro',ワ:'wa',ヰ:'i',ヱ:'e',ヲ:'o',ン:'n',ガ:'ga',ギ:'gi',グ:'gu',ゲ:'ge',ゴ:'go',ザ:'za',ジ:'ji',ズ:'zu',ゼ:'ze',ゾ:'zo',ダ:'da',ヂ:'ji',ヅ:'zu',デ:'de',ド:'do',バ:'ba',ビ:'bi',ブ:'bu',ベ:'be',ボ:'bo',パ:'pa',ピ:'pi',プ:'pu',ペ:'pe',ポ:'po',ヴ:'vu',ァ:'a',ィ:'i',ゥ:'u',ェ:'e',ォ:'o',ャ:'ya',ュ:'yu',ョ:'yo',ヮ:'wa',ヵ:'ka',ヶ:'ke'};
const toKata=t=>t.replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+0x60));
function kanaRomaji(k){
 k=toKata(k);let out='',dbl=false;
 for(let i=0;i<k.length;i++){
  const c=k[i],n=k[i+1];
  if(c==='ッ'){dbl=true;continue}
  if(c==='ー'){const v=out.match(/[aeiou](?=[^aeiou]*$)/);if(v)out+=v[0];continue}
  let r=KT[c];if(r==null){out+=c;dbl=false;continue}
  if(n&&'ャュョ'.includes(n)&&r.endsWith('i')&&r.length>1){const st=r.slice(0,-1);r=(/(sh|ch|j)$/.test(st)?st:st+'y')+KT[n][1];i++}
  else if(n&&'ァィゥェォ'.includes(n)&&c!=='ン'){const st=r==='u'?'w':r==='fu'?'f':r==='vu'?'v':r.replace(/[aeiou]$/,'').replace(/^(sh|ch|j)i$/,'$1');r=st+KT[n];i++}
  if(dbl){r=(r.startsWith('ch')?'t':r[0])+r;dbl=false}
  out+=r;
 }
 return out;
}
let tokP=null;
const getTok=()=>tokP||(tokP=(async()=>{
 if(!window.kuromoji)await loadJS('lib/kuromoji.js');
 return new Promise((ok,ko)=>window.kuromoji.builder({dicPath:'dict/'}).build((e,t)=>e?ko(e):ok(t)));
})().catch(e=>{tokP=null;throw e}));
function lineRomaji(tok,txt){
 const parts=[];
 for(const t of tok.tokenize(txt)){
  const sf=t.surface_form;let k=null,lit=null;
  if(t.pos==='助詞'&&sf==='は')lit='wa';else if(t.pos==='助詞'&&sf==='へ')lit='e';else if(sf==='を')lit='o';
  else if(t.reading&&t.reading!=='*')k=t.reading;
  else if(/[぀-ヿ]/.test(sf))k=toKata(sf);else lit=sf;
  if(lit!=null&&!lit.trim())continue;
  const prev=parts[parts.length-1];
  const glue=prev&&prev.k!=null&&k!=null&&(/ッ$/.test(prev.k)||t.pos==='助動詞'||t.pos_detail_1==='接尾'||t.pos_detail_1==='非自立'||(t.pos==='助詞'&&t.pos_detail_1==='接続助詞'));
  if(glue)prev.k+=k;else parts.push({k,lit});
 }
 return parts.map(p=>p.k!=null?kanaRomaji(p.k):p.lit).join(' ').replace(/\s+([,.!?、。！？」』）)])/g,'$1').replace(/[、。]/g,m=>m==='、'?',':'.').replace(/\s+/g,' ').trim();
}
async function toRomaji(){
 const src=lyFull??$('ly').value;if(!isJP(src))return;
 $('bJ').disabled=true;
 try{
  if(!tokP)$('jst').textContent='Chargement du dictionnaire japonais (~18 Mo, une seule fois)…';
  const tok=await getTok();
  $('jst').textContent='Conversion…';
  const out=src.split('\n').map(l=>{const m=l.match(/^((?:\[[^\]]*\]\s*)*)(.*)$/);return m[1]+(isJP(m[2])?lineRomaji(tok,m[2]):m[2])});
  jpOrig=src;$('ly').value=out.join('\n');lyFull=null;parse();if(instru)checkTV();render(pos());
  $('jst').textContent='Paroles en romaji.';
 }catch(e){$('jst').textContent='Conversion impossible : le dictionnaire n’a pas pu être chargé ('+(e&&e.message||e)+').'}
 $('bJ').disabled=false;
}
$('bJ').onclick=toRomaji;
$('bJo').onclick=()=>{if(jpOrig){$('ly').value=jpOrig;jpOrig=null;lyFull=null;parse();if(instru)checkTV();render(pos());$('jst').textContent='Paroles originales.'}};
const lrcTag=t=>{const m=Math.floor(t/60),s=(t%60).toFixed(2).padStart(5,'0');return '['+String(m).padStart(2,'0')+':'+s+']'};
const parseT=v=>{v=(v||'').trim().replace(',','.');if(!v)return NaN;const p=v.split(':');return p.length>1?(+p[0])*60+parseFloat(p[1]):parseFloat(v)};
let cutA=0,cutB=0,lyBeforeCut=null;
function slice(b,a,e){
 const sr=b.sampleRate,s0=Math.floor(a*sr),n=Math.max(1,Math.min(b.length,Math.floor(e*sr))-s0);
 const o=AC().createBuffer(b.numberOfChannels,n,sr),f=Math.min(n,Math.floor(sr*1.5));
 for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c).slice(s0,s0+n);for(let i=0;i<f;i++)d[n-1-i]*=i/f;o.copyToChannel(d,c)}
 return o;
}
$('bC').onclick=()=>{
 const a=parseT($('ca').value)||0,e=parseT($('cb').value);
 if(!orig)return st('Importe d’abord l’instru.');
 if(!(e>a))return st('La fin doit être après le début (ex. 0:00 et 1:30).');
 stopAll();
 if(lyBeforeCut==null)lyBeforeCut=$('ly').value;else $('ly').value=lyBeforeCut;
 parse();cutA=a;cutB=Math.min(e,orig.duration);target=0;
 if(synced()){$('ly').value=lines.filter(l=>l.t>=a-.3&&l.t<cutB).map(l=>lrcTag(Math.max(0,l.t-a))+' '+l.x).join('\n');parse()}
 prepare();
};
$('bCr').onclick=()=>{stopAll();cutA=cutB=0;if(lyBeforeCut!=null){$('ly').value=lyBeforeCut;lyBeforeCut=null;parse()}prepare()};
$('skip').onclick=()=>{if(mode!=='sync'||syncIdx>=lines.length)return;lines[syncIdx].t=null;syncIdx++;if(syncIdx>=lines.length)st('Toutes les lignes sont traitées. Stop pour valider.')};
let lyrShift=0,lyFull=null,refBuf=null,btLat=0;
let lastAlign=null;
function checkTV(){
 const full=lyFull??$('ly').value;
 if(!instru)return;
 if(refBuf&&/\[\d+:\d+/.test(full)){
  const key=[instru,refBuf,full];
  if(lastAlign&&lastAlign.every((v,i)=>v===key[i]))return;
  lastAlign=key;lyFull=full;$('tv').hidden=false;align();return;
 }
 parse();const last=synced()?lines[lines.length-1].t:0;
 if(last>instru.duration+10)$('tst').textContent='Ta musique est plus courte que la chanson : ajoute la vraie chanson pour que les paroles se calent toutes seules.';
}
function keepLines(f,map){
 parse();const out=[];
 for(const l of lines){const t=map?map(l.t):(f(l)?l.t:null);if(t!=null)out.push(lrcTag(Math.max(0,t))+' '+l.x)}
 $('ly').value=out.join('\n');parse();render(pos());
}
function setShift(v){queueSave();lyrShift=Math.max(-30,Math.min(30,Math.round(v*10)/10));const t=(lyrShift>0?'+':lyrShift<0?'−':'')+Math.abs(lyrShift).toFixed(1).replace('.',',')+' s';document.querySelectorAll('.shiftL').forEach(e=>e.textContent=t);onIdx=-2;render(pos())}
document.addEventListener('click',e=>{const b=e.target.closest('[data-sh]');if(b)setShift(lyrShift+ +b.dataset.sh)});
$('bAr').onclick=()=>{if(lyFull!=null){$('ly').value=lyFull;parse();render(pos());$('tst').textContent='Toutes les paroles remises.'}};
$('ref').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;$('tst').textContent='Lecture de la vraie chanson…';
 try{refBuf=await AC().decodeAudioData(await f.arrayBuffer())}catch(err){return $('tst').textContent='Impossible de lire ce fichier.'}
 if(!$('ly').value.trim()){const nm=f.name.replace(/\.[^.]+$/,'');search(nm.replace(/[_-]+/g,' ').replace(/[()\[\]]/g,' '))}
 if(instru)checkTV();else $('tst').textContent='Vraie chanson prête. Ajoute maintenant l’instru.';
};
function fft(re,im){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}}
 for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a),h=len>>1;
  for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<h;k++){const p=i+k,q=p+h,vr=re[q]*cr-im[q]*ci,vi=re[q]*ci+im[q]*cr;re[q]=re[p]-vr;im[q]=im[p]-vi;re[p]+=vr;im[p]+=vi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t}}}
}
async function feats(b){
 const sr=22050,o=new OfflineAudioContext(1,Math.ceil(b.duration*sr),sr),s=o.createBufferSource();s.buffer=b;s.connect(o.destination);s.start();
 const x=(await o.startRendering()).getChannelData(0),N=4096,H=Math.round(sr*.1),F=Math.max(0,Math.floor((x.length-N)/H)+1);
 const win=new Float32Array(N),bin=new Int8Array(N/2).fill(-1),re=new Float64Array(N),im=new Float64Array(N),out=[];
 for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
 for(let k=1;k<N/2;k++){const f=k*sr/N;if(f>55&&f<4000)bin[k]=((Math.round(12*Math.log2(f/440))%12)+12)%12}
 for(let fr=0;fr<F;fr++){
  for(let i=0;i<N;i++){re[i]=x[fr*H+i]*win[i];im[i]=0}fft(re,im);
  const c=new Float32Array(12);for(let k=1;k<N/2;k++)if(bin[k]>=0)c[bin[k]]+=Math.hypot(re[k],im[k]);
  let m=0;for(const v of c)m+=v;m/=12;let n=0;for(let i=0;i<12;i++){c[i]-=m;n+=c[i]*c[i]}n=Math.sqrt(n)||1;for(let i=0;i<12;i++)c[i]/=n;
  out.push(c);if(fr%200===0)await sleep(0);
 }
 return out;
}
async function align(){
 if(!instru||!refBuf)return;
 $('ly').value=lyFull;parse();
 $('tst').textContent='Analyse des deux sons… (quelques secondes)';await sleep(30);
 try{
  const A=await feats(instru),B=await feats(refBuf),W=30,S=10,nA=A.length,nB=B.length;
  const nw=Math.max(1,Math.floor((nA-W)/S)+1),D=nA+nB,dot=(u,v)=>{let s=0;for(let i=0;i<12;i++)s+=u[i]*v[i];return s};
  let prev=new Float32Array(D),bt=[];
  for(let w=0;w<nw;w++){
   const s0=w*S,cur=new Float32Array(D),arg=new Int32Array(D);let bi=0;
   for(let d=1;d<D;d++)if(prev[d]>prev[bi])bi=d;
   for(let d=0;d<D;d++){
    const off=d-nA;let sm=0,c=0;
    for(let j=0;j<W&&s0+j<nA;j+=2){const k=s0+j+off;if(k>=0&&k<nB){sm+=dot(A[s0+j],B[k]);c++}}
    const sim=c>=W/4?sm/c:-1;
    if(w===0){cur[d]=sim;arg[d]=d}else if(prev[d]>=prev[bi]-.6){cur[d]=prev[d]+sim;arg[d]=d}else{cur[d]=prev[bi]-.6+sim;arg[d]=bi}
   }
   bt.push(arg);prev=cur;if(w%5===0)await sleep(0);
  }
  let d=0;for(let k=1;k<D;k++)if(prev[k]>prev[d])d=k;
  const offs=new Int32Array(nw);for(let w=nw-1;w>=0;w--){offs[w]=d-nA;d=bt[w][d]}
  const offAt=t=>offs[Math.min(nw-1,Math.max(0,Math.floor(t/S)))];
  keepLines(null,tf=>{const f=Math.round(tf*10);for(let t=0;t<nA;t++)if(Math.abs(t+offAt(t)-f)<=1)return t/10;return null});
  if(lines.length<3){$('ly').value=lyFull;parse();render(pos());$('tst').textContent='Les deux sons ne semblent pas correspondre : toutes les paroles sont affichées. Vérifie que c’est bien la même chanson.';return}
  const jumps=[...offs].filter((v,i)=>i&&v!==offs[i-1]).length;
  $('tst').textContent='Paroles calées automatiquement ('+lines.length+' lignes gardées'+(jumps?', '+jumps+' coupe'+(jumps>1?'s':'')+' détectée'+(jumps>1?'s':''):'')+'). Ajuste avec « Réglage des paroles » si besoin.';
 }catch(err){$('tst').textContent='Analyse impossible sur cet appareil.'}
}
// ---------- Mode rapide : la musique est jouée depuis YouTube (rien à télécharger)
const ytTried=new Set();
let ytP=null,ytId=null,ytTitle='',ytReady=false,ytWait=null,ytApi=null,ytHintT=0,ytFound=[];
const ytOn=()=>!instru&&ytReady&&!!ytId;
const hasMusic=()=>!!instru||ytOn();
const musicDur=()=>instru?instru.duration:(ytOn()&&ytP.getDuration?ytP.getDuration()||0:0);
const yst=m=>$('yst').textContent=m;
const ytStub={stop(){ytWait=null;clearTimeout(ytHintT);$('ytHint').hidden=true;try{ytP.pauseVideo()}catch(e){}}};
const usingYt=()=>nodes.includes(ytStub)&&!!ytP;
// YouTube ne donne sa position que par à-coups : on la lisse avec l'horloge du téléphone
let ytPlaying=false,ytLast={v:-1,at:0};
function ytEst(){
 if(!ytP)return 0;const v=ytP.getCurrentTime()||0,n=performance.now();
 if(v!==ytLast.v)ytLast={v,at:n};
 return ytPlaying?ytLast.v+Math.min(1,(n-ytLast.at)/1000):v;
}
// décalage mesuré pendant la prise : position de la musique quand ta voix commence
let recAcoustic=false,curAcoustic=false,curYtOff=0,recOffs=[],recAct=0,recSeg=0;
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b.length?b[Math.floor(b.length/2)]:0};
const recElapsed=()=>recAct+(performance.now()-recSeg)/1000;
// réécoute : la voix suit la vidéo en continu et se recale si elle s'écarte
let vSync=null,vBad=0;
function voiceStop(){if(vSync){vSync.src.forEach(x=>{try{x.stop()}catch(e){}});vSync=null}}
function voiceStart(){const g=graph(ac,ac.destination);liveN=g.N;const when=ac.currentTime+.03,from=ytEst()-curYtOff+.03;vSync={from,when,src:g(when,from)};vBad=0}
const voiceStub={stop:voiceStop};
function ytFollow(){
 if(mode==='preview'&&usingYt()&&!paused){
  if(!ytPlaying){voiceStop();return}
  if(!vSync){voiceStart();return}
  const want=ytEst()-curYtOff,have=vSync.from+(ac.currentTime-vSync.when);
  vBad=Math.abs(have-want)>.12?vBad+1:0;
  if(vBad>8){voiceStop();voiceStart()}
 }
 if(mode==='rec'&&usingYt()&&ytPlaying&&mr&&mr.state==='recording'&&ytLast.v>=0)recOffs.push(ytEst()-recElapsed());
}
function ytShow(){$('bPv').hidden=!ytOn();$('ytw').hidden=!ytId||!!instru;document.body.classList.toggle('yt',ytOn())}
function ytPlay(from){
 clearTimeout(ytHintT);
 const p=new Promise(res=>{ytWait=res});
 try{ytP.seekTo(Math.max(0,from),true);ytP.playVideo()}catch(e){}
 ytHintT=setTimeout(()=>{if(ytWait)$('ytHint').hidden=false},1800);
 return p;
}
const ytLoadApi=()=>ytApi||(ytApi=new Promise((ok,ko)=>{
 if(window.YT&&window.YT.Player)return ok();
 window.onYouTubeIframeAPIReady=ok;loadJS('https://www.youtube.com/iframe_api').catch(e=>{ytApi=null;ko(e)});
}));
let pvT=0,pvOn=false,ytAfter=null;
function pvStop(){
 if(!pvOn)return;pvOn=false;clearTimeout(pvT);ytWait=null;$('ytw').classList.remove('pv');$('bPv').textContent='▶ Écouter un extrait';
 try{if(!mode)ytP.pauseVideo()}catch(e){}
}
function pvStart(){
 if(!ytOn()||mode)return;
 if(pvOn)return pvStop();
 pvOn=true;$('ytw').classList.add('pv');$('bPv').textContent='■ Arrêter l’extrait';
 const d=ytP.getDuration?ytP.getDuration()||0:0,from=d>90?Math.round(d*.3):0;
 ytPlay(from).then(()=>{if(pvOn){clearTimeout(pvT);pvT=setTimeout(pvStop,15000)}});
 clearTimeout(pvT);pvT=setTimeout(()=>{if(pvOn&&!ytPlaying)yst('Si le son ne part pas, touche la vidéo.')},2500);
}
$('bPv').onclick=pvStart;
function ytOk(){$('bPv').hidden=false;if(ytAfter){const f=ytAfter;ytAfter=null;setTimeout(f,50)}yst('Version sans voix prête'+(ytTitle?' : '+ytTitle:'')+'. Appuie sur Enregistrer ou Écouter.');st('Musique : YouTube.')}
async function ytLoad(id,title){
 stopAll();if(proj&&!loading&&(!proj.yt||proj.yt.id!==id))detach();
 ytId=id;ytTitle=title||'';ytReady=false;orig=instru=null;instruFile=null;$('dlI').disabled=true;
 ytShow();yst('Chargement de la vidéo…');
 try{await ytLoadApi()}catch(e){ytId=null;ytShow();return yst('YouTube ne se charge pas (connexion ?).')}
 if(ytP){ytP.cueVideoById(id);return}
 ytP=new YT.Player('ytp',{videoId:id,width:'100%',height:'100%',playerVars:{playsinline:1,rel:0,modestbranding:1},events:{
  onReady:()=>{ytReady=true;ytShow();ytOk()},
  onStateChange:e=>{
   const S=YT.PlayerState;
   if(e.data===S.CUED){ytReady=true;ytShow();ytOk()}
   if(e.data===S.PLAYING){ytPlaying=true;ytLast={v:-1,at:0};clearTimeout(ytHintT);$('ytHint').hidden=true;if(!ytTitle){try{ytTitle=ytP.getVideoData().title||''}catch(err){}}if(ytWait){const r=ytWait;ytWait=null;r()}}
   if(e.data!==S.PLAYING)ytPlaying=false;
   if(e.data===S.ENDED&&mode&&usingYt())stopAll();
  },
  onError:e=>{ytReady=false;ytTried.add(ytId);const nx=ytFound.find(x=>!ytTried.has(x.id));if(nx){yst('Cette version ne se lit pas ici : j’essaie la suivante…');ytLoad(nx.id,nx.t);return}ytShow();yst(e.data===101||e.data===150?'Aucune version trouvée ne peut être lue dans l’app. Colle le lien d’une autre vidéo ou importe un fichier audio.':'Vidéo illisible : colle le lien d’une autre vidéo ou importe un fichier audio.')}
 }});
}
async function getJSON(u,ms=8000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(u,{signal:c.signal});if(!r.ok)throw new Error(r.status);return await r.json()}finally{clearTimeout(t)}}
const unent=s=>{const t=document.createElement('textarea');t.innerHTML=s;return t.value};
// Recherche : plusieurs sources lancées en même temps, la première qui répond gagne
const tmo=(pr,ms)=>Promise.race([pr,new Promise((_,ko)=>setTimeout(()=>ko(new Error('délai')),ms))]);
const okList=l=>{if(!l||!l.length)throw new Error('vide');return l};
function ytSources(q){
 // recherche officielle via notre fonction Netlify (clé gardée côté serveur, cache 30 jours)
 const S=[async()=>{const j=await getJSON('/api/yt-search?q='+encodeURIComponent(q),4000);return okList(j.items)}];
 return S.map(f=>tmo(f(),12000));
}
// note chaque résultat : on veut l'instru du bon titre, de la bonne durée
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
function score(x,want){
 const t=norm(x.t);let sc=0;
 if(/instru/.test(t))sc+=6;else if(/karaok|off ?vocal|backing/.test(t))sc+=3;
 if(/beat|type beat/.test(t)&&!/instru/.test(t))sc-=1;
 if(/cover|live|reaction|tuto|lesson|remix|slowed|sped|nightcore|8d|piano|guitar|acoustic|lyrics? video/.test(t))sc-=3;
 if(want.title){const w=norm(want.title).split(/\W+/).filter(v=>v.length>1);const hit=w.filter(v=>t.includes(v)).length;sc+=w.length?4*hit/w.length:0;if(w.length&&!hit)sc-=4}
 if(want.dur&&x.d){const df=Math.abs(x.d-want.dur);sc+=df<5?3:df<15?1.5:df>60?-2:0}
 return sc;
}
async function ytSearch(base,want={}){
 base=base.trim();if(!base)return yst('Cherche d’abord ton titre à l’étape 1.');
 $('ytr').innerHTML='';ytTried.clear();yst('Recherche de la version sans voix…');
 let list;
 try{list=await Promise.any(ytSources(base+' instrumental'))}
 catch(e){
  yst('Version sans voix pas trouvée automatiquement.');$('ytr').innerHTML='<p class="s">La version sans voix ne s’est pas chargée. Deux solutions : <a style="color:var(--acc)" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query='+encodeURIComponent(base+' instrumental')+'">choisis-la sur YouTube</a> (Partager → Copier le lien) et colle le lien ci-dessous, ou importe un fichier audio.</p>';
  $('ylkd').open=true;return}
 const seen=new Set();list=list.filter(x=>x.id&&!seen.has(x.id)&&seen.add(x.id));
 list.forEach(x=>x.sc=score(x,want));list.sort((a,b)=>b.sc-a.sc);
 ytFound=list.slice(0,8);
 const best=ytFound[0];
 $('ytr').innerHTML='<details><summary>Pas la bonne version ? En choisir une autre</summary>'+ytFound.map((x,i)=>'<button class="it'+(i?'':' y')+'" data-y="'+i+'"><span><b>'+esc(x.t)+'</b><small>'+esc(x.a||'')+(x.d?', '+fmt(x.d):'')+'</small></span><span class="tag'+(i?'':' y')+'">'+(i?'Choisir':'Choisie')+'</span></button>').join('')+'</details>';
 ytLoad(best.id,best.t);
}
// l'ancienne version gardait une clé YouTube dans le navigateur : on l'efface
try{localStorage.removeItem('ytKey')}catch(e){}
const wantNow=()=>picked?{title:song.split(' - ').slice(1).join(' - '),dur:target}:{};
$('bYt').onclick=()=>{const b=(picked?song.replace(/ - /,' '):$('q').value).trim();if(!b)return yst('Cherche d’abord ton titre à l’étape 1.');ytSearch(b,wantNow())};
$('ytr').onclick=e=>{const b=e.target.closest('[data-y]');if(!b)return;const x=ytFound[+b.dataset.y];$('ytr').querySelectorAll('[data-y]').forEach((it,i)=>{const on=i===+b.dataset.y,t=it.querySelector('.tag');t.textContent=on?'Choisie':'Choisir';t.classList.toggle('y',on);it.classList.toggle('y',on)});pvStop();if(x.id===ytId&&ytOn())return pvStart();ytAfter=pvStart;ytLoad(x.id,x.t)};
$('bYl').onclick=()=>{const v=$('ylk').value.trim(),m=v.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/)||v.match(/^([\w-]{11})$/);if(!m)return yst('Lien YouTube non reconnu.');ytLoad(m[1],'')};
$('sf').onsubmit=e=>{e.preventDefault();search($('q').value)};
$('res').onclick=e=>{const b=e.target.closest('.it');if(b)pickSong(found[+b.dataset.i])};
function pickSong(x){
 stopAll();picked=true;const nt=x.artistName&&!String(x.trackName||'').toLowerCase().startsWith(String(x.artistName).toLowerCase())?x.artistName+' - '+x.trackName:x.trackName;if(proj&&proj.title!==nt)detach();song=nt;target=x.duration||0;
 $('ly').value=x.syncedLyrics||x.plainLyrics;parse();if(duo.on){duo.map=autoDuo();renderDuo();buildAll()}render(0);
 $('pick').innerHTML=esc(song)+(x.syncedLyrics?'':'<small class="pn">Paroles sans minutage : pour qu’elles défilent en rythme, utilise « Caler les paroles à la main » (tu touches l’écran au début de chaque ligne).</small>');
 $('res').innerHTML='';$('lyd').open=true;lyFull=null;
 jpOrig=null;$('jp').hidden=!isJP($('ly').value);$('jst').textContent='';
 if(!$('jp').hidden)toRomaji();
 const k=ikey(nt);
 if(instru&&(instruLoose||instruKey===k||!instruKey)){if(instruKey!==k)libSave(nt,false);prepare();return}
 libFind(x.artistName,x.trackName).then(async e=>{
  if(song!==nt)return;
  if(e){await libLoad(e);if(e.loose)libSave(nt,false);return}
  if(instru){orig=instru=null;instruFile=null;instruKey=null;$('dlI').disabled=true;ytShow()}
  st('Paroles chargées.');ytSearch(x.artistName+' '+x.trackName,{title:x.trackName,dur:x.duration||0});
 });
};
$('file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 const nm=f.name.replace(/\.[^.]+$/,'');
 cutA=cutB=0;lyBeforeCut=null;if(lyFull!=null){$('ly').value=lyFull;lyFull=null;parse()}
 if(!picked){song=nm;search(nm.replace(/[_-]+/g,' ').replace(/\b(instru(mental)?|karaok[eé]|official|audio|lyrics?)\b/gi,'').replace(/[()\[\]]/g,' '))}
 st('Lecture du fichier…');
 try{orig=await AC().decodeAudioData(await f.arrayBuffer());instruFile=f;instruKey=null;instruLoose=false;if(proj)detach();await prepare();await libSave(picked?song:nm,!picked)}
 catch(err){st('Impossible de lire ce fichier audio.')}
};
$('rm').onchange=()=>{stopAll();prepare()};
$('dlI').onclick=()=>instru&&download(wav(instru),safe(song)+' - instru.wav');

function parse(){
 const out=[];
 for(let l of $('ly').value.split('\n')){
  l=l.replace(/<\d+:\d+(?:[.:]\d+)?>/g,'').replace(/\s+/g,' ').trim();if(!l||/^\[[a-z]+:.*\]$/i.test(l))continue;
  const m=l.match(/^((?:\[\d+:\d+(?:[.:]\d+)?\])+)\s*(.*)$/);
  if(m){for(const t of m[1].matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g))out.push({t:+t[1]*60+parseFloat(t[2].replace(':','.')),x:m[2]})}
  else out.push({t:null,x:l});
 }
 if(out.length&&out.every(o=>o.t!=null))out.sort((a,b)=>a.t-b.t);
 lines=out;buildAll();return lines;
}
const synced=()=>lines.length&&lines.every(l=>l.t!=null);
function idxAt(p){p-=lyrShift+btLat;let i=-1;lines.forEach((l,k)=>{if(l.t!=null&&l.t<=p)i=k});return i}
const txt=l=>l?(l.x||'♪'):'';
let paused=false,pausePos=0,player=null,stopAt=0;
const pos=()=>mode&&ac?(paused?pausePos:(usingYt()?ytEst():usingClip()?cEst()+clipOff:ac.currentTime-t0)):0;
function startPlayer(from){const when=ac.currentTime+.05;t0=when-from;nodes=player(from,when)}
function pauseToggle(){
 if(!mode||mode==='video'||!ac||!(nodes.length||paused))return;
 if(!paused){pausePos=pos();paused=true;const n=nodes;nodes=[];n.forEach(s=>{try{s.stop()}catch(e){}});if(mode==='rec'&&mr&&mr.state==='recording'){mr.pause();recAct+=(performance.now()-recSeg)/1000}}
 else{paused=false;ac.resume();if(mode==='rec'&&mr&&mr.state==='paused'&&!ytOn())mr.resume();startPlayer(pausePos)}
 ui();
}

// ---------- parties de la chanson (paroles regroupées en blocs), utilisées par le duo et le montage
function parts(){
 const L=lines.map((l,i)=>({t:l.t,x:l.x,i})).filter(l=>l.t!=null);if(!L.length)return[];
 const P=[];let cur=null;
 L.forEach((l,k)=>{
  const prev=L[k-1],gap=prev?l.t-prev.t:0;
  if(!cur||(prev&&!prev.x&&l.x)||gap>5||(cur.n>=4&&gap>1.2)||cur.n>=8){cur={a:l.t,i0:l.i,i1:l.i,n:0,label:''};P.push(cur)}
  cur.i1=l.i;if(l.x){cur.n++;if(!cur.label)cur.label=l.x}
 });
 P.forEach((q,k)=>q.b=P[k+1]?P[k+1].a:Infinity);
 return P.filter(q=>q.n>0);
}
let duo={on:false,map:[],n:['Voix 1','Voix 2']};
// répartition automatique : le refrain (partie qui revient) se chante ensemble, les couplets alternent
function autoDuo(){
 const P=parts(),key=q=>lines.slice(q.i0,q.i1+1).map(l=>ikey(l.x)).filter(Boolean).slice(0,2).join('|');
 const K=P.map(key),cnt={};K.forEach(k=>cnt[k]=(cnt[k]||0)+1);
 let v=0;return P.map((q,k)=>cnt[K[k]]>1?2:(v++)%2);
}
const DUO_LBL=k=>k===2?'Ensemble':duo.n[k];
function singerOf(i){if(!duo.on)return -1;const P=parts();for(let k=0;k<P.length;k++)if(i>=P[k].i0&&i<=P[k].i1)return duo.map[k]??k%2;return -1}
function renderDuo(){
 document.body.classList.toggle('duo',duo.on);$('duob').hidden=!duo.on;$('duo').checked=duo.on;
 if(!duo.on)return;
 const P=parts();
 $('duol').innerHTML=P.length?P.map((q,k)=>{const v=duo.map[k]??k%2;return '<button class="dp s'+v+'" data-dp="'+k+'"><span>'+esc(q.label)+'</span><em>'+esc(DUO_LBL(v))+'</em></button>'}).join(''):'<p class="s">Il faut des paroles synchronisées pour le mode duo.</p>';
}
$('duo').onchange=()=>{duo.on=$('duo').checked;if(duo.on&&!duo.map.length)duo.map=autoDuo();renderDuo();buildAll();queueSave()};
$('bDa').onclick=()=>{duo.map=autoDuo();renderDuo();buildAll();queueSave()};
$('duol').onclick=e=>{const b=e.target.closest('[data-dp]');if(!b)return;const k=+b.dataset.dp;duo.map[k]=((duo.map[k]??k%2)+1)%3;renderDuo();buildAll();queueSave()};
['dn0','dn1'].forEach((id,k)=>$(id).oninput=()=>{duo.n[k]=$(id).value.trim()||('Voix '+(k+1));renderDuo();queueSave()});

let onIdx=-2;
function buildAll(){
 const el=$('all');if(!el)return;onIdx=-2;
 const sg=duo.on?lines.map((l,i)=>singerOf(i)):[];
 el.innerHTML=lines.length?lines.map((l,i)=>l.x?'<p class="l'+(duo.on?' s'+sg[i]:'')+'" data-i="'+i+'">'+esc(l.x)+'</p>':'<p class="l gap" data-i="'+i+'"></p>').join(''):'<p class="l">Pas de paroles : cherche un titre ou colle-les dans « Voir / modifier les paroles ».</p>';
 if(duo.on&&$('duol'))renderDuo();
}
function markAll(i){
 if(i===onIdx)return;const el=$('all'),o=el.querySelector('.on');if(o)o.classList.remove('on');onIdx=i;
 const v=duo.on&&mode?singerOf(i):-1;$('who').hidden=v<0;if(v>=0){$('who').className='s'+v;$('who').textContent=DUO_LBL(v)}
 const n=el.querySelector('[data-i="'+i+'"]');if(!n)return;n.classList.add('on');
 if(mode)el.scrollTo({top:Math.max(0,n.offsetTop-el.offsetTop-el.clientHeight/2+n.offsetHeight/2),behavior:'smooth'});
}
function render(p){
 markAll(mode==='sync'?syncIdx-1:idxAt(p));
 const i=mode==='sync'?syncIdx-1:idxAt(p),c=lines[i];
 $('pv').textContent=txt(lines[i-1]);
 $('cur').textContent=c?txt(c):(mode==='sync'?'Tape quand la 1re ligne commence':'♪');
 $('nx').textContent=txt(lines[i+1]);$('nx2').textContent=txt(lines[i+2]);
 let pct=0;
 if(c&&c.t!=null&&mode!=='sync'){const end=lines[i+1]?.t??(musicDur()||c.t+4);pct=Math.min(1,(p-lyrShift-btLat-c.t)/Math.max(.5,(end-c.t)*.9))}
 {const v=(c&&mode==='sync'?100:pct*100)+'%';$('cur').style.setProperty('--p',v);$('all').style.setProperty('--p',v)}
 $('time').textContent=fmt(p)+' / '+fmt(musicDur());
}
function loop(){ytFollow();clipFollow();pgTick();if(stopAt&&mode==='preview'&&pos()>=stopAt)stopAll();render(pos());raf=requestAnimationFrame(loop)}

function ui(){
 const busy=!!mode;
 ['bL','bS','bR','bP','bO','bW','bV'].forEach(id=>$(id).disabled=busy);
 $('bX').disabled=!busy;$('tap').hidden=$('skip').hidden=mode!=='sync';
 const live=!!mode&&mode!=='video';document.body.classList.toggle('live',live);document.body.classList.toggle('rec',mode==='rec');
 document.body.classList.toggle('ytlive',live&&ytOn()&&(['rec','listen','sync'].includes(mode)||(mode==='preview'&&!curAcoustic&&usingYt())));
 $('stitle').textContent=song;$('smode').textContent=paused?'⏸ Pause':({listen:'Écoute',sync:'Calage',rec:'● REC',preview:'Ta prise',clip:'Clip'}[mode]||'');document.body.classList.toggle('clipm',mode==='clip');if(mode!=='clip')document.body.classList.remove('ctl');
 document.body.classList.toggle('rec',mode==='rec'&&!paused);
 $('bPa').textContent=paused?'▶ Reprendre':'⏸ Pause';$('bPa').disabled=!(nodes.length||paused);
 $('bX').textContent=mode==='rec'?'■ Terminer':'■ Fermer';
 if(live&&mode!=='rec')$('cd').hidden=true;if(live){onIdx=-2;$('all').scrollTop=0}
}
function stopAll(){
 pvStop();
 const n=nodes;nodes=[];paused=false;n.forEach(s=>{try{s.stop()}catch(e){}});
 cancelAnimationFrame(raf);pgStop();stopAt=0;
 if(mode==='rec'&&mr&&mr.state!=='inactive')mr.stop();
 else if(mode==='rec'&&stream){stream.getTracks().forEach(t=>t.stop());audioMode('playback')} // arrêté avant que la musique démarre
 if(mode==='sync')writeLRC();
 mode=null;ui();
}
function writeLRC(){
 const keep=lines.some(l=>l.t!=null)?lines.filter(l=>l.t!=null):lines;
 $('ly').value=keep.map(l=>l.t!=null?lrcTag(l.t)+' '+l.x:l.x).join('\n');
 parse();st(synced()?'Paroles synchronisées.':'Synchro incomplète : relance « Caler les paroles à la main » pour finir.');
}

async function go(kind){
 if(!hasMusic())return st('Choisis d’abord la musique (YouTube ou fichier).');
 const yt=ytOn();
 stopAll();AC().resume();parse();
 if(kind==='sync'){if(!lines.length)return st('Colle les paroles d’abord.');lines.forEach(l=>l.t=null);syncIdx=0}
 else if(lines.length&&!synced())st('Paroles pas encore synchronisées : utilise « Caler les paroles à la main ».');
 if(kind==='rec'){
  const hp=$('hp').checked;recAcoustic=yt&&!hp;
  audioMode('play-and-record');if(ac)acTainted=true;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:(hp||recAcoustic)?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})}
  catch(e){return st(/iPhone|iPad|iPod/.test(navigator.userAgent)?'Micro bloqué. Touche « aA » à gauche de l’adresse → Réglages du site → Micro → Autoriser, puis réessaie.':'Micro bloqué. Touche l’icône à gauche de l’adresse → Micro → Autoriser, puis réessaie.')}
  mode='rec';ui();
  if(!yt){
   // iPhone : un contexte audio créé avant l'accès au micro devient muet → on en recrée un
   try{ac.close()}catch(e){}ac=new(window.AudioContext||window.webkitAudioContext)();acTainted=false;
   if(!await ensureRunning()){stream.getTracks().forEach(t=>t.stop());return}
  }
  for(let n=3;n>0;n--){$('cd').hidden=false;$('cd').textContent=n;await sleep(800);if(mode!=='rec'){$('cd').hidden=true;return stream.getTracks().forEach(t=>t.stop())}}
  $('cd').hidden=true;
  pgStart(stream);
  chunks=[];mr=new MediaRecorder(stream);mr.ondataavailable=e=>e.data.size&&chunks.push(e.data);mr.onstop=recDone;
  if(!yt)mr.start();
 }
 if(yt){
  // la prise démarre au moment exact où la vidéo se lance, pour rester calée
  const rec=mr;let started=false;
  player=from=>{ytPlay(from).then(()=>{if(mode!=='rec'||mr!==rec)return;if(!started){started=true;recOffs=[];recAct=0;recSeg=performance.now();rec.start()}else if(rec.state==='paused'){recSeg=performance.now();rec.resume()}});return[ytStub]};
  paused=false;mode=kind;startPlayer(0);ui();loop();return;
 }
 player=(from,when)=>{const s=ac.createBufferSource();s.buffer=instru;s.connect(ac.destination);s.start(when,Math.min(from,instru.duration));s.onended=()=>{if(nodes[0]===s)stopAll()};return[s]};
 paused=false;startPlayer(0);mode=kind;ui();loop();
}
async function ensureRunning(){
 try{await ac.resume()}catch(e){}
 if(ac.state==='running')return true;
 $('go').hidden=false;
 const ok=await new Promise(res=>{
  $('go').onclick=async()=>{try{await ac.resume()}catch(e){}if(ac.state!=='running'){try{ac.close()}catch(e){}ac=new(window.AudioContext||window.webkitAudioContext)();try{await ac.resume()}catch(e){}}res(ac.state==='running')};
  const w=setInterval(()=>{if(mode!=='rec'){clearInterval(w);res(false)}},300);
 });
 $('go').hidden=true;
 if(!ok&&mode==='rec'){st('Impossible de lancer le son. Vérifie que le mode silencieux est coupé.');stopAll()}
 return ok;
}
// ---------- Mes chansons : seulement les prises, gardées dans l'app (IndexedDB)
const DB=(()=>{let p;
 const open=()=>p||(p=new Promise((ok,ko)=>{const r=indexedDB.open('karaoke-studio',2);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('songs'))d.createObjectStore('songs',{keyPath:'id'});if(!d.objectStoreNames.contains('instrus'))d.createObjectStore('instrus',{keyPath:'key'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error)}));
 const tx=async(st,m,fn)=>{const db=await open();return new Promise((ok,ko)=>{const t=db.transaction(st,m),q=fn(t.objectStore(st));t.oncomplete=()=>ok(q&&q.result);t.onerror=()=>ko(t.error)})};
 const api=st=>({all:()=>tx(st,'readonly',s=>s.getAll()),get:id=>tx(st,'readonly',s=>s.get(id)),put:o=>tx(st,'readwrite',s=>s.put(o)),del:id=>tx(st,'readwrite',s=>s.delete(id))});
 return Object.assign(api('songs'),{instrus:api('instrus')});
})();
// ---------- Mes instrus : chaque instru importée est gardée et rattachée à son titre
const ikey=t=>norm(t).replace(/[^a-z0-9]+/g,' ').trim();
let instruKey=null,instruLoose=false,iDel=null; // instruLoose : importée avant d'avoir choisi le titre
async function libSave(title,loose){
 if(!instruFile)return;
 try{
  if(instruKey&&instruLoose)await DB.instrus.del(instruKey);
  const key=ikey(title)||('instru '+Date.now());
  await DB.instrus.put({key,title,loose:!!loose,blob:instruFile,name:instruFile.name||title,dur:orig?orig.duration:0,date:Date.now()});
  instruKey=key;instruLoose=!!loose;renderInstrus();
 }catch(e){st('Musique chargée, mais l’app n’a pas pu la garder : le téléphone manque peut-être de place.')}
}
async function libFind(artist,track){
 try{
  const e=await DB.instrus.get(ikey(artist+' - '+track));if(e)return e;
  const all=await DB.instrus.all(),t=ikey(track),a=ikey(artist);
  return all.find(x=>x.key.includes(t)&&x.key.includes(a))||all.find(x=>x.loose&&t.length>2&&x.key.includes(t))||null;
 }catch(e){return null}
}
async function libLoad(e){
 stopAll();st('Chargement de ta musique…');
 cutA=cutB=0;lyBeforeCut=null;if(lyFull!=null){$('ly').value=lyFull;lyFull=null;parse()}
 try{orig=await AC().decodeAudioData(await e.blob.arrayBuffer());instruFile=e.blob;instruKey=e.key;instruLoose=!!e.loose;await prepare();st('Musique retrouvée dans « Mes musiques » ('+fmt(instru.duration)+'). Export complet possible.')}
 catch(err){st('Cette musique n’a pas pu être relue.')}
}
async function renderInstrus(){
 let all=[];try{all=await DB.instrus.all()}catch(e){return}
 all.sort((a,b)=>b.date-a.date);$('icount').textContent=all.length;
 $('ilib').innerHTML=all.length?all.map(o=>'<div class="song"><button class="it'+(o.key===instruKey&&instru?' cur':'')+'" data-iload="'+esc(o.key)+'"><span><b>'+esc(o.title)+'</b><small>'+(o.dur?fmt(o.dur)+', ':'')+when(o.date)+'</small></span><span class="tag y">Charger</span></button><button class="del'+(iDel===o.key?' sure':'')+'" data-idel="'+esc(o.key)+'" aria-label="Supprimer">'+(iDel===o.key?'Supprimer ?':'<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>')+'</button></div>').join(''):'<p class="s">Aucune musique gardée pour l’instant.</p>';
}
$('ilib').onclick=async e=>{
 const d=e.target.closest('[data-idel]'),l=e.target.closest('[data-iload]');
 if(d){const k=d.dataset.idel;if(iDel===k){await DB.instrus.del(k);if(instruKey===k)instruKey=null;iDel=null}else{iDel=k;setTimeout(()=>{if(iDel===k){iDel=null;renderInstrus()}},4000)}renderInstrus();return}
 if(l){const o=await DB.instrus.get(l.dataset.iload);if(!o)return renderInstrus();
  if(proj)detach();await libLoad(o);renderInstrus();
  if(!picked||ikey(song)!==o.key){song=o.title;picked=false;search(o.title.replace(/ - /g,' ').replace(/[_-]+/g,' '))}}
};
let proj=null,loading=false,saveT=0,curTake=null,delArm=null,instruFile=null;
function detach(){proj=null;curTake=null;renderTakes();renderLib()}
async function saveProj(patch){
 if(!proj)proj={id:Date.now(),created:Date.now(),takes:[]};
 Object.assign(proj,patch,{updated:Date.now()});
 try{await DB.put(proj)}catch(e){st('L’app n’a pas pu garder ta prise (le téléphone manque peut-être de place). Télécharge-la pour ne pas la perdre.')}
 renderLib();
}
function queueSave(){
 if(loading||!proj)return;
 clearTimeout(saveT);saveT=setTimeout(()=>saveProj({duo:{...duo},shift:lyrShift,mix:Object.assign(Object.fromEntries(MIXIDS.map(k=>[k,$(k).value])),{mdip:$('mdip').checked})}),800);
}
const when=t=>{const d=new Date(t),n=new Date(),hm=d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
 if(d.toDateString()===n.toDateString())return 'aujourd’hui '+hm;const y=new Date(n);y.setDate(n.getDate()-1);
 if(d.toDateString()===y.toDateString())return 'hier '+hm;return d.toLocaleDateString('fr-FR',{day:'numeric',month:'short'})+' '+hm};
async function renderLib(){
 let all=[];try{all=await DB.all()}catch(e){$('lib').innerHTML='<p class="s">Stockage indisponible dans ce navigateur.</p>';return}
 all=all.filter(o=>o.takes&&o.takes.length).sort((a,b)=>b.updated-a.updated);
 $('lib').innerHTML=all.length?all.map(o=>'<div class="song"><button class="pl p" data-play="'+o.id+'" aria-label="Écouter">▶</button><button class="it'+(proj&&proj.id===o.id?' cur':'')+'" data-open="'+o.id+'"><span><b>'+esc(o.title||'Sans titre')+'</b><small>'+when(o.updated)+', '+o.takes.length+' prise'+(o.takes.length>1?'s':'')+'</small></span><span class="tag y">Ouvrir</span></button><button class="del'+(delArm===o.id?' sure':'')+'" data-del="'+o.id+'" aria-label="Supprimer">'+(delArm===o.id?'Supprimer ?':'<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>')+'</button></div>').join(''):'<p class="s">Tes prises apparaîtront ici après ton premier enregistrement.</p>';
}
$('lib').onclick=async e=>{
 const d=e.target.closest('[data-del]'),o=e.target.closest('[data-open]'),pl=e.target.closest('[data-play]');
 if(d){const id=+d.dataset.del;if(delArm===id){await DB.del(id);if(proj&&proj.id===id){proj=null;$('mix').hidden=true;voice=null}delArm=null}else{delArm=id;setTimeout(()=>{if(delArm===id){delArm=null;renderLib()}},4000)}renderLib();return}
 if(pl){freshAC();await openProj(+pl.dataset.play,false);if(voice&&(instru||curAcoustic||ytOn()))playTake();else if(voice&&ytId)st('La musique YouTube se charge : appuie sur ▶ Écouter dans « Ta prise ».');return}
 if(o)openProj(+o.dataset.open,true);
};
function resetAll(){
 stopAll();proj=null;curTake=null;picked=false;song='Ma reprise';orig=instru=refBuf=voice=null;instruFile=null;lyFull=null;lastAlign=null;target=0;cutA=cutB=0;jpOrig=null;
 loading=true;$('ly').value='';parse();setShift(0);loading=false;
 $('pick').textContent='';$('res').innerHTML='';$('q').value='';$('mix').hidden=true;$('tv').hidden=true;$('jp').hidden=true;
 cId=null;cReady=false;cTitle='';try{cP&&cP.stopVideo()}catch(e){}$('clipw').hidden=true;$('bClip').disabled=true;$('cr').innerHTML='';$('cq').value='';cstt('');clipOff=0;$('coffL').textContent='0,0 s';duo={on:false,map:[],n:['Voix 1','Voix 2']};$('dn0').value='Voix 1';$('dn1').value='Voix 2';renderDuo();buildAll();instruKey=null;instruLoose=false;ytId=null;ytTitle='';ytReady=false;try{ytP&&ytP.stopVideo()}catch(e){}ytShow();$('ytr').innerHTML='';yst('');
 st('Aucune musique chargée.');$('tst').textContent='';$('vp').textContent='';$('out').innerHTML='';$('dlI').disabled=true;renderTakes();render(0);renderLib();
}
$('bNew').onclick=()=>{resetAll();window.scrollTo({top:0,behavior:'smooth'})};
async function openProj(id,scroll){
 const o=await DB.get(id);if(!o)return renderLib();
 resetAll();loading=true;proj=o;picked=true;song=o.title||'Ma reprise';
 $('pick').textContent=song;$('ly').value=o.lyrics||'';parse();
 setShift(o.shift||0);
 if(o.clip){setCoff(o.clip.off||0);cLoad(o.clip.id,o.clip.title)}
 if(o.duo){duo={on:!!o.duo.on,map:o.duo.map||[],n:o.duo.n||['Voix 1','Voix 2']};$('dn0').value=duo.n[0];$('dn1').value=duo.n[1];renderDuo();buildAll()}
 if(o.mix){MIXIDS.forEach(k=>{if(o.mix[k]!=null){$(k).value=o.mix[k];mixLabel(k)}});if(o.mix.mdip!=null)$('mdip').checked=o.mix.mdip}
 try{
  if(o.instru){st('Chargement…');instruFile=o.instru.blob;orig=await AC().decodeAudioData(await o.instru.blob.arrayBuffer());await prepare()}
  else if(o.yt)await ytLoad(o.yt.id,o.yt.title);
  await loadTake(o.takes[o.takes.length-1].id);
  st('Prise rouverte. Écoute-la ou télécharge-la dans « Ta prise ».');
 }catch(e){st('Cette prise n’a pas pu être relue.')}
 loading=false;renderTakes();renderLib();render(0);
 if(scroll)$('mix').scrollIntoView({behavior:'smooth'});
}
async function loadTake(id){
 const t=proj&&proj.takes.find(x=>x.id===id);if(!t)return;
 voice=await AC().decodeAudioData(await t.blob.arrayBuffer());curTake=id;curYtOff=t.ytOff||0;curAcoustic=!!t.acoustic;$('mix').hidden=false;renderTakes();showScore();renderComp();
}
const takeName=t=>t.comp?'Prise finale':'Prise '+(proj.takes.filter(x=>!x.comp).indexOf(t)+1);
function renderTakes(){
 const ts=proj?proj.takes||[]:[];$('tkw').hidden=ts.length<2;
 $('tk').innerHTML=ts.map((t,i)=>'<option value="'+t.id+'"'+(t.id===curTake?' selected':'')+'>'+takeName(t,i)+', '+when(t.date)+'</option>').join('');
}
$('tk').onchange=()=>{stopAll();loadTake(+$('tk').value).catch(()=>st('Prise illisible.'))};
renderLib();renderInstrus();
async function recDone(){
 audioMode('playback');
 stream.getTracks().forEach(t=>t.stop());
 const blob=new Blob(chunks,{type:mr.mimeType||'audio/webm'});
 try{voice=await AC().decodeAudioData(await blob.arrayBuffer());const tk={id:Date.now(),date:Date.now(),blob,acoustic:recAcoustic};curAcoustic=recAcoustic;if(recOffs.length>10){tk.ytOff=median(recOffs);curYtOff=tk.ytOff}else curYtOff=0;recOffs=[];await saveProj({duo:{...duo},title:song,lyrics:lyFull??$('ly').value,instru:ytOn()?null:(proj?.instru||(instruFile&&{blob:instruFile,name:instruFile.name})),yt:ytOn()?{id:ytId,title:ytTitle}:null,takes:[...(proj?.takes||[]),tk].slice(-10)});curTake=tk.id;renderTakes();$('mix').hidden=false;showScore();renderComp();st('Prise enregistrée ('+fmt(voice.duration)+').');$('mix').scrollIntoView({behavior:'smooth'})}
 catch(e){st('Impossible de lire l’enregistrement ('+(mr.mimeType||'format inconnu')+').')}
}
function tap(){if(mode!=='sync'||syncIdx>=lines.length)return;lines[syncIdx].t=pos();syncIdx++;if(syncIdx>=lines.length)st('Toutes les lignes sont calées. Stop pour valider.')}

const MIX=[
 {g:'Volumes'},
 {id:'vv',l:'Volume voix',min:0,max:300,d:100,u:' %',h:'Mix auto le règle pour toi. Ta voix doit être un peu au-dessus de l’instru.'},
 {id:'vi',l:'Volume musique',min:0,max:150,d:80,u:' %',h:'conseillé : 70 à 85 %'},
 {g:'Voix'},
 {id:'mhp',l:'Coupe-bas',min:20,max:250,d:100,u:' Hz',h:'conseillé : 100 Hz. Enlève les bruits graves du téléphone (souffle, manipulations).'},
 {id:'mlo',l:'Graves',min:-12,max:12,d:-1,u:' dB',h:'conseillé : -2 à 0. Monte si ta voix sonne trop fine.'},
 {id:'mpr',l:'Présence',min:-6,max:12,d:3,u:' dB',h:'conseillé : +3. Rend la voix plus claire et plus en avant.'},
 {id:'mair',l:'Brillance',min:-6,max:12,d:2,u:' dB',h:'conseillé : +2. Ajoute de l’air dans les aigus.'},
 {id:'mss',l:'Adoucir les « s »',min:0,max:12,d:3,u:' dB',h:'conseillé : 3. Réduit les « s » et « ch » qui sifflent.'},
 {id:'mcp',l:'Compression',min:0,max:100,d:50,u:' %',h:'conseillé : 40 à 60 %. Rend le volume de la voix plus régulier.'},
 {g:'Effets'},
 {id:'mrv',l:'Réverb (salle)',min:0,max:100,d:18,u:' %',h:'conseillé : 15 à 25 %. Donne de l’espace, trop rend la voix lointaine.'},
 {id:'ve',l:'Écho',min:0,max:100,d:8,u:' %',h:'conseillé : 0 à 15 %.'},
 {g:'Calage'},
 {id:'vo',l:'Décalage voix',min:-500,max:300,step:10,d:-80,u:' ms',h:'Si ta voix arrive en retard sur l’instru, va vers le négatif.'}
];
const MIXIDS=MIX.filter(x=>x.id).map(x=>x.id);
const PRESETS={
 'Naturel':{mhp:90,mlo:0,mpr:2,mair:1,mss:2,mcp:35,mrv:12,ve:0},
 'Pop / Rap':{mhp:110,mlo:-2,mpr:4,mair:3,mss:4,mcp:65,mrv:14,ve:6},
 'Anime / Rock':{mhp:120,mlo:-2,mpr:5,mair:3,mss:4,mcp:70,mrv:20,ve:10},
 'Ballade':{mhp:90,mlo:1,mpr:2,mair:3,mss:3,mcp:45,mrv:35,ve:15},
 'Sans effet':{mhp:20,mlo:0,mpr:0,mair:0,mss:0,mcp:0,mrv:0,ve:0}
};
$('mixs').innerHTML=MIX.map(x=>x.g?'<div class="grp">'+x.g+'</div>':'<label class="sl"><div class="row"><span>'+x.l+'</span><span id="'+x.id+'L"></span></div><input type="range" id="'+x.id+'" min="'+x.min+'" max="'+x.max+'" step="'+(x.step||1)+'" value="'+x.d+'"><small>'+x.h+'</small></label>').join('');
$('pres').innerHTML=Object.keys(PRESETS).map(k=>'<button data-pre="'+k+'">'+k+'</button>').join('');
const mixLabel=id=>{const x=MIX.find(m=>m.id===id),v=+$(id).value;$(id+'L').textContent=(x.u===' dB'&&v>0?'+':'')+v+x.u};
let liveN=null,irBuf=null;
function readMix(){const v=id=>+$(id).value;return{vv:v('vv')/100,vi:v('vi')/100,ve:v('ve')/100,vo:v('vo')/1000,hp:v('mhp'),lo:v('mlo'),pr:v('mpr'),air:v('mair'),ss:v('mss'),cp:v('mcp')/100,rv:v('mrv')/100,dip:$('mdip').checked}}
function makeIR(ctx){
 const sr=ctx.sampleRate,len=Math.floor(sr*2.4),b=ctx.createBuffer(2,len,sr);
 for(let c=0;c<2;c++){const d=b.getChannelData(c);for(let i=0;i<len;i++){const t=i/sr;d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.2)*Math.exp(-t*1.6)*(t<.012?t/.012:1)}}
 return b;
}
function graph(ctx,dest){
 const M=readMix(),N={};
 const lim=ctx.createDynamicsCompressor();lim.threshold.value=-2;lim.knee.value=0;lim.ratio.value=20;lim.attack.value=.002;lim.release.value=.12;lim.connect(dest);
 // sans fichier d'instru (mode YouTube), seule la voix passe par le mix
 const si=instru?ctx.createBufferSource():null;const sv=ctx.createBufferSource();sv.buffer=voice;
 N.dip=ctx.createBiquadFilter();N.dip.type='peaking';N.dip.frequency.value=2200;N.dip.Q.value=.8;
 N.gi=ctx.createGain();if(si){si.buffer=instru;si.connect(N.dip)}N.dip.connect(N.gi);N.gi.connect(lim);
 N.hp=ctx.createBiquadFilter();N.hp.type='highpass';N.hp.Q.value=.7;
 N.lo=ctx.createBiquadFilter();N.lo.type='lowshelf';N.lo.frequency.value=220;
 N.pr=ctx.createBiquadFilter();N.pr.type='peaking';N.pr.frequency.value=3200;N.pr.Q.value=.9;
 N.air=ctx.createBiquadFilter();N.air.type='highshelf';N.air.frequency.value=10000;
 N.ss=ctx.createBiquadFilter();N.ss.type='peaking';N.ss.frequency.value=6800;N.ss.Q.value=2.5;
 N.cp=ctx.createDynamicsCompressor();N.cp.knee.value=8;N.cp.attack.value=.006;N.cp.release.value=.16;
 N.mk=ctx.createGain();N.gv=ctx.createGain();
 sv.connect(N.hp);N.hp.connect(N.lo);N.lo.connect(N.pr);N.pr.connect(N.air);N.air.connect(N.ss);N.ss.connect(N.cp);N.cp.connect(N.mk);N.mk.connect(N.gv);N.gv.connect(lim);
 const d=ctx.createDelay(1);d.delayTime.value=.21;const fb=ctx.createGain();fb.gain.value=.28;N.ec=ctx.createGain();
 const dl=ctx.createBiquadFilter();dl.type='lowpass';dl.frequency.value=4500;
 N.gv.connect(d);d.connect(dl);dl.connect(fb);fb.connect(d);dl.connect(N.ec);N.ec.connect(lim);
 const cv=ctx.createConvolver();cv.buffer=(ctx===ac&&irBuf)?irBuf:makeIR(ctx);if(ctx===ac)irBuf=cv.buffer;
 const pre=ctx.createDelay(.1);pre.delayTime.value=.02;N.rv=ctx.createGain();N.gv.connect(pre);pre.connect(cv);cv.connect(N.rv);N.rv.connect(lim);
 N.set=M=>{
  N.gi.gain.value=M.vi;N.gv.gain.value=M.vv;N.dip.gain.value=M.dip?-3:0;
  N.hp.frequency.value=M.hp;N.lo.gain.value=M.lo;N.pr.gain.value=M.pr;N.air.gain.value=M.air;N.ss.gain.value=-M.ss;
  N.cp.threshold.value=-8-28*M.cp;N.cp.ratio.value=1+6*M.cp;N.mk.gain.value=1+M.cp*1.1;
  N.ec.gain.value=M.ve*.5;N.rv.gain.value=M.rv*.9;
 };
 N.set(M);
 const off=M.vo;
 const start=(when,from=0)=>{if(si)si.start(when,Math.min(from,instru.duration));const bo=from-off;if(bo>=0)sv.start(when,Math.min(bo,voice.duration));else sv.start(when-bo);return si?[si,sv]:[sv]};
 start.N=N;return start;
}
function mixChanged(id){if(id)mixLabel(id);$('pres').querySelectorAll('.on').forEach(b=>b.classList.remove('on'));if(liveN&&mode==='preview')liveN.set(readMix());queueSave()}
$('mixs').addEventListener('input',e=>{if(e.target.id)mixChanged(e.target.id)});
$('mdip').onchange=()=>mixChanged();
$('pres').onclick=e=>{const b=e.target.closest('[data-pre]');if(!b)return;const P=PRESETS[b.dataset.pre];for(const k in P){$(k).value=P[k];mixLabel(k)}mixChanged();b.classList.add('on');$('vp').textContent='Style « '+b.dataset.pre+' » appliqué.'};
function rmsActive(buf,gate){
 const d=buf.getChannelData(0),sr=buf.sampleRate,W=Math.floor(sr*.05),v=[];
 for(let i=0;i+W<d.length;i+=W){let s=0;for(let j=i;j<i+W;j+=4)s+=d[j]*d[j];v.push(Math.sqrt(s/(W/4)))}
 const a=v.filter(x=>x>gate).sort((x,y)=>x-y);return a.length?a[Math.floor(a.length*.7)]:0;
}
$('bAuto').onclick=()=>{
 if(!voice)return;
 const P=PRESETS['Anime / Rock'];for(const k in P){$(k).value=P[k];mixLabel(k)}
 const rv=rmsActive(voice,.01),ri=instru?rmsActive(instru,.01):0;
 let msg='Mix auto appliqué : style Anime / Rock';
 if(!instru&&rv>0){$('vv').value=100;mixLabel('vv')}
 else if(rv>0&&ri>0){$('vi').value=80;const want=ri*.8*1.25/(rv*(1+.7*1.1));$('vv').value=Math.round(Math.max(40,Math.min(300,want*100)));mixLabel('vi');mixLabel('vv');msg+=', volume de la voix équilibré ('+$('vv').value+' %)'}
 else msg+='. Ta prise semble très faible ou vide : vérifie le micro.';
 $('mdip').checked=true;mixChanged();$('pres').querySelector('[data-pre="Anime / Rock"]').classList.add('on');$('vp').textContent=msg+'. Écoute, puis ajuste si besoin.';
};

// ---------- guide de justesse : détection de la note chantée (NSDF, signal ramené à ~16 kHz)
const NOTES=['Do','Do#','Ré','Ré#','Mi','Fa','Fa#','Sol','Sol#','La','La#','Si'];
function pitchOf(x,off,sr){
 const D=Math.max(1,Math.round(sr/16000)),fs=sr/D,N=384,minL=Math.floor(fs/1000),maxL=Math.floor(fs/75),need=(N+maxL+1)*D;
 if(off+need>x.length)return 0;
 const y=new Float32Array(N+maxL+1);let rms=0;
 for(let k=0;k<y.length;k++){let a=0;const b=off+k*D;for(let j=0;j<D;j++)a+=x[b+j];y[k]=a/D;if(k<N)rms+=y[k]*y[k]}
 if(Math.sqrt(rms/N)<.012)return 0;
 const ns=new Float32Array(maxL+2);let mx=0;
 for(let L=minL;L<=maxL+1;L++){let r=0,m=0;for(let i=0;i<N;i++){const a=y[i],b=y[i+L]||0;r+=a*b;m+=a*a+b*b}ns[L]=m?2*r/m:0;if(L<=maxL&&ns[L]>mx)mx=ns[L]}
 if(mx<.65)return 0;
 let neg=false;
 for(let L=minL+1;L<=maxL;L++){
  if(ns[L]<0)neg=true;
  if(neg&&ns[L]>=.88*mx&&ns[L]>=ns[L-1]&&ns[L]>=ns[L+1]){const a=ns[L-1],b=ns[L],c=ns[L+1],d=a-2*b+c;return fs/(L+(d?.5*(a-c)/d:0))}
 }
 return 0;
}
const midiOf=f=>69+12*Math.log2(f/440);
const noteName=m=>{const r=Math.round(m);return NOTES[((r%12)+12)%12]+(Math.floor(r/12)-1)};
let pg=null; // guide en direct
try{$('pg').checked=localStorage.getItem('pg')!=='0'}catch(e){}
$('pg').onchange=()=>{try{localStorage.setItem('pg',$('pg').checked?'1':'0')}catch(e){}};
function pgStart(stream){
 pgStop();if(!$('pg').checked||!ac)return;
 try{const src=ac.createMediaStreamSource(stream),an=ac.createAnalyser();an.fftSize=4096;src.connect(an);
  pg={src,an,buf:new Float32Array(4096),hist:[],k:0};$('pgw').hidden=false;$('pgnote').textContent='';$('pgc2').textContent='Chante…'}catch(e){pg=null}
}
function pgStop(){if(pg){try{pg.src.disconnect()}catch(e){}pg=null}$('pgw').hidden=true}
function pgTick(){
 if(!pg||mode!=='rec')return;
 if(++pg.k%2)return; // une mesure sur deux images suffit
 const now=performance.now()/1000;
 if(!paused){pg.an.getFloatTimeDomainData(pg.buf);const f=pitchOf(pg.buf,0,ac.sampleRate);
  if(f>0){const m=midiOf(f),c=Math.round((m-Math.round(m))*100);pg.hist.push({t:now,m,c});
   $('pgnote').textContent=noteName(m);$('pgnote').style.color=Math.abs(c)<20?'#3ddc84':'#ffb347';$('pgc2').textContent=(c>0?'+':'')+c+' centièmes'+(Math.abs(c)<20?', juste':c>0?', un peu haut':', un peu bas')}
 }
 while(pg.hist.length&&pg.hist[0].t<now-6)pg.hist.shift();
 const cv=$('pgc'),g=cv.getContext('2d'),W=cv.width,H=cv.height;g.clearRect(0,0,W,H);
 if(!pg.hist.length)return;
 const ms=pg.hist.map(h=>h.m).sort((a,b)=>a-b),mid=ms[Math.floor(ms.length/2)],span=9,yOf=m=>H/2-(m-mid)/span*(H/2-8);
 g.strokeStyle='rgba(255,255,255,.07)';g.lineWidth=1;
 for(let n=Math.ceil(mid-span);n<=mid+span;n++){const y=yOf(n);g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke()}
 for(const h of pg.hist){const x=W-(now-h.t)/6*W;g.fillStyle=Math.abs(h.c)<20?'#3ddc84':'#ffb347';g.beginPath();g.arc(x,yOf(h.m),4,0,7);g.fill()}
}
// suivi de justesse d'une prise entière (toutes les 0,1 s), gardé en mémoire
const trackCache=new Map();
async function pitchTrack(id,buf){
 if(trackCache.has(id))return trackCache.get(id);
 const x=buf.getChannelData(0),sr=buf.sampleRate,hop=Math.floor(sr*.1),out=[];
 for(let i=0,k=0;i<x.length;i+=hop,k++){const f=pitchOf(x,i,sr);if(f>0){const m=midiOf(f);out.push({t:i/sr,c:(m-Math.round(m))*100})}if(k%150===149)await sleep(0)}
 trackCache.set(id,out);return out;
}
function scoreOf(tr,a=0,b=Infinity){const v=tr.filter(p=>p.t>=a&&p.t<b);return v.length<8?null:Math.round(100*v.filter(p=>Math.abs(p.c)<25).length/v.length)}
// prise « tout en un » (voix + musique captées ensemble) : on cache ce qui n'a pas d'effet
function mixMode(){
 const one=!instru&&curAcoustic;$('acn').hidden=!one;
 $('vi').closest('label').hidden=one;$('mdip').closest('label').hidden=one;
 $('vv').closest('label').querySelector('.row span').textContent=one?'Volume de la prise':'Volume voix';
}
async function showScore(){mixMode();
 const t=proj&&proj.takes.find(x=>x.id===curTake);if(!t||!voice){$('psc').textContent='';return}
 $('psc').textContent='Analyse de ta prise…';
 const sc=scoreOf(await pitchTrack(t.id,voice));
 if(curTake!==t.id)return;
 $('psc').innerHTML=sc==null?'Pas assez de chant détecté pour mesurer.':'Notes tenues : <b>'+sc+' %</b> <span class="s">(part des notes stables ; ne vérifie pas si c’est la bonne mélodie)</span>'+(t.acoustic?' <span class="s">(la musique captée par le micro rend la mesure moins précise)</span>':'');
}

// ---------- garder la meilleure partie : une prise choisie par partie, puis montage
let compSel={};const takeBuf=new Map();
async function bufOf(t){if(t.id===curTake&&voice)return voice;if(!takeBuf.has(t.id))takeBuf.set(t.id,await AC().decodeAudioData(await t.blob.arrayBuffer()));return takeBuf.get(t.id)}
function compParts(){
 const P=parts().map(q=>({a:q.a+lyrShift,b:q.b+lyrShift,label:q.label}));
 if(P.length){P[0].a=0;return P}
 const D=voice?voice.duration:0,out=[];for(let a=0;a<D;a+=15)out.push({a,b:a+15>=D?Infinity:a+15,label:'De '+fmt(a)+' à '+fmt(Math.min(D,a+15))});return out;
}
let compBusy=false;
async function renderComp(){
 const ts=proj?proj.takes.filter(t=>!t.comp):[];$('compd').hidden=ts.length<2;if(ts.length<2||compBusy)return;
 const P=compParts();
 P.forEach((q,k)=>{if(!ts.some(t=>t.id===compSel[k]))compSel[k]=ts[ts.length-1].id});
 const draw=(tr)=>{
  $('comp').innerHTML=P.map((q,k)=>'<div class="cp"><div class="row"><b>'+esc(q.label)+'</b><span>'+fmt(q.a)+'</span></div><div class="chips">'+ts.map((t,i)=>{const sc=tr&&tr[t.id]?scoreOf(tr[t.id],q.a-(t.ytOff||0),q.b-(t.ytOff||0)):null;return '<button data-cp="'+k+'" data-t="'+t.id+'" class="'+(compSel[k]===t.id?'on':'')+'">Prise '+(i+1)+(sc!=null?' '+sc+' %':'')+'</button>'}).join('')+'</div></div>').join('');
 };
 draw(null);
 // pourcentages de justesse par partie, calculés en arrière-plan
 compBusy=true;const tr={};
 try{for(const t of ts)tr[t.id]=await pitchTrack(t.id,await bufOf(t))}catch(e){}
 compBusy=false;compTr=tr;draw(tr);
}
let compTr={};
$('comp').onclick=async e=>{
 const b=e.target.closest('[data-cp]');if(!b)return;const k=+b.dataset.cp,id=+b.dataset.t;
 compSel[k]=id;b.parentNode.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));
 const q=compParts()[k];stopAll();if(curTake!==id){await loadTake(id)}
 playTake(Math.max(0,q.a-.3),q.b===Infinity?0:q.b+.3);
};
$('bCa').onclick=()=>{
 const ts=proj.takes.filter(t=>!t.comp),P=compParts();
 P.forEach((q,k)=>{let best=null,bs=-1;for(const t of ts){const tr=compTr[t.id];const sc=tr?scoreOf(tr,q.a-(t.ytOff||0),q.b-(t.ytOff||0)):null;if(sc!=null&&sc>bs){bs=sc;best=t.id}}if(best)compSel[k]=best});
 compBusy=false;renderComp();$('cst').textContent='Les prises les plus justes sont choisies. Touche une partie pour l’écouter.';
};
$('bComp').onclick=async()=>{
 stopAll();$('cst').textContent='Montage…';
 try{
  const ts=proj.takes.filter(t=>!t.comp),P=compParts(),sr=AC().sampleRate,X=.03;
  const used=[...new Set(P.map((q,k)=>compSel[k]))].map(id=>ts.find(t=>t.id===id));
  const B={};for(const t of used)B[t.id]=await bufOf(t);
  const end=Math.max(...used.map(t=>B[t.id].duration+(t.ytOff||0))),len=Math.ceil(end*sr);
  const ch=Math.max(...used.map(t=>B[t.id].numberOfChannels)),out=AC().createBuffer(ch,len,sr);
  P.forEach((q,k)=>{
   const t=ts.find(x=>x.id===compSel[k]),src=B[t.id],off=t.ytOff||0,ratio=src.sampleRate/sr,a=k?q.a:0,b=k<P.length-1?q.b:end;
   const n0=Math.max(0,Math.floor((a-X)*sr)),n1=Math.min(len,Math.ceil((b+X)*sr));
   for(let c=0;c<ch;c++){const o=out.getChannelData(c),x=src.getChannelData(Math.min(c,src.numberOfChannels-1));
    for(let n=n0;n<n1;n++){const tm=n/sr,fi=k?Math.min(1,Math.max(0,(tm-(a-X))/(2*X))):1,fo=k<P.length-1?Math.min(1,Math.max(0,((b+X)-tm)/(2*X))):1,j=Math.round((tm-off)*sr*ratio);if(j>=0&&j<x.length)o[n]+=x[j]*Math.min(fi,fo)}}
  });
  const tk={id:Date.now(),date:Date.now(),blob:wav(out),comp:true,ytOff:0,acoustic:used.every(t=>t.acoustic)};
  const others=proj.takes.filter(t=>!t.comp);
  await saveProj({takes:[...others.slice(-9),tk]});
  await loadTake(tk.id);$('cst').textContent='Prise finale créée. Elle est sélectionnée : écoute-la ou exporte-la.';
 }catch(e){$('cst').textContent='Montage impossible ('+(e&&e.message||e)+').'}
};

// ---------- clip : une vidéo YouTube muette (opening…) avec ta prise par-dessus, juste pour regarder
let cP=null,cId=null,cTitle='',cReady=false,cPlaying=false,cLast={v:-1,at:0},cWait=null,cSync=null,cBad=0,clipOff=0,cFound=[];
const cstt=m=>$('cstt').textContent=m;
function cEst(){if(!cP)return 0;const v=cP.getCurrentTime()||0,n=performance.now();if(v!==cLast.v)cLast={v,at:n};return cPlaying?cLast.v+Math.min(1,(n-cLast.at)/1000):v}
const clipStub={stop(){cWait=null;try{cP.pauseVideo()}catch(e){}}};
function cAudioStop(){if(cSync){cSync.src.forEach(x=>{try{x.stop()}catch(e){}});cSync=null}}
const cAudioStub={stop:cAudioStop};
const usingClip=()=>nodes.includes(clipStub)&&!!cP;
const takeEnd=()=>instru?instru.duration:(voice?voice.duration+curYtOff:0);
// position de la vidéo ramenée au temps de la prise
const cWant=()=>cEst()+clipOff-(instru?0:curYtOff);
function cAudioStart(){const g=graph(ac,ac.destination);liveN=g.N;const when=ac.currentTime+.03,from=cWant()+.03;cSync={from,when,src:g(when,from)};cBad=0}
function clipFollow(){
 if(mode!=='clip'||paused||!usingClip())return;
 if(cEst()+clipOff>=takeEnd()+.2)return stopAll();
 if(!cPlaying){cAudioStop();return}
 if(!cSync)return cAudioStart();
 const have=cSync.from+(ac.currentTime-cSync.when);
 cBad=Math.abs(have-cWant())>.12?cBad+1:0;if(cBad>8){cAudioStop();cAudioStart()}
}
function cPlay(t){try{cP.mute();cP.seekTo(Math.max(0,t),true);cP.playVideo()}catch(e){}}
function setCoff(v){clipOff=Math.round(v*100)/100;$('coffL').textContent=(clipOff>0?'+':clipOff<0?'−':'')+Math.abs(clipOff).toFixed(2).replace('.',',').replace(/0$/,'')+' s';if(proj&&cId&&!loading)saveProj({clip:{id:cId,title:cTitle,off:clipOff}})}
document.addEventListener('click',e=>{const b=e.target.closest('[data-csh]');if(b)setCoff(clipOff+ +b.dataset.csh)});
async function cLoad(id,title){
 cId=id;cTitle=title||'';cReady=false;$('bClip').disabled=true;$('clipw').hidden=false;cstt('Chargement de la vidéo…');
 try{await ytLoadApi()}catch(e){return cstt('YouTube ne se charge pas (connexion ?).')}
 const ok=()=>{cReady=true;try{cP.mute()}catch(e){}$('bClip').disabled=false;cstt('Vidéo prête'+(cTitle?' : '+cTitle:'')+'.');if(proj&&!loading)saveProj({clip:{id:cId,title:cTitle,off:clipOff}})};
 if(cP){cP.cueVideoById(id);return}
 cP=new YT.Player('clipp',{videoId:id,width:'100%',height:'100%',playerVars:{playsinline:1,rel:0,modestbranding:1,mute:1,controls:0},events:{
  onReady:ok,
  onStateChange:e=>{const S=YT.PlayerState;
   if(e.data===S.CUED)ok();
   cPlaying=e.data===S.PLAYING;
   if(cPlaying){cLast={v:-1,at:0};if(!cTitle){try{cTitle=cP.getVideoData().title||''}catch(err){}}if(cWait){const r=cWait;cWait=null;r()}}
   if(e.data===S.ENDED&&mode==='clip')stopAll();
  },
  onError:e=>{cReady=false;$('bClip').disabled=true;cstt(e.data===101||e.data===150?'Cette vidéo ne peut pas être lue dans une app : choisis-en une autre.':'Vidéo illisible : choisis-en une autre.')}
 }});
}
$('clipd').ontoggle=()=>{if($('clipd').open&&!$('cq').value)$('cq').value=(picked?song.split(' - ').slice(1).join(' - ')||song:song)+' opening'};
$('cf').onsubmit=async e=>{
 e.preventDefault();const q=$('cq').value.trim();if(!q)return;
 const m=q.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/);if(m){$('cr').innerHTML='';return cLoad(m[1],'')}
 $('cr').innerHTML='<p class="s">Recherche…</p>';
 let list;try{list=await Promise.any(ytSources(q))}catch(err){$('cr').innerHTML='<p class="s">La vidéo ne s’est pas trouvée automatiquement. Colle son lien YouTube dans le champ.</p>';return}
 const seen=new Set();cFound=list.filter(x=>x.id&&!seen.has(x.id)&&seen.add(x.id)).slice(0,6);
 $('cr').innerHTML=cFound.map((x,i)=>'<button class="it" data-c="'+i+'"><span><b>'+esc(x.t)+'</b><small>'+esc(x.a||'')+(x.d?', '+fmt(x.d):'')+'</small></span><span class="tag">Choisir</span></button>').join('');
};
$('cr').onclick=e=>{const b=e.target.closest('[data-c]');if(!b)return;const x=cFound[+b.dataset.c];$('cr').querySelectorAll('[data-c]').forEach(it=>{const on=it===b;it.classList.toggle('y',on);const t=it.querySelector('.tag');t.textContent=on?'Choisie':'Choisir';t.classList.toggle('y',on)});cLoad(x.id,x.t)};
let ctlT=0;
function ctlShow(){document.body.classList.add('ctl');clearTimeout(ctlT);ctlT=setTimeout(()=>document.body.classList.remove('ctl'),3000)}
$('stage').addEventListener('click',e=>{
 if(mode!=='clip')return;
 if(e.target.closest('#sctl')){ctlShow();return}
 if(document.body.classList.contains('ctl')){clearTimeout(ctlT);document.body.classList.remove('ctl')}else ctlShow();
});
$('bClip').onclick=()=>{
 freshAC();
 if(!cReady||!voice)return;
 stopAll();AC().resume();parse();
 player=from=>{cPlay(from-clipOff);return[clipStub,cAudioStub]};
 paused=false;mode='clip';startPlayer(instru?0:curYtOff);ui();loop();ctlShow();
 if(!instru&&!curAcoustic)cstt('Prise faite au casque : seule ta voix est jouée sous la vidéo.');
};
$('bO').onclick=()=>{stopAll();AC().resume();player=(from,when)=>{const s=ac.createBufferSource();s.buffer=voice;s.connect(ac.destination);s.start(when,Math.min(from,voice.duration));s.onended=()=>{if(nodes[0]===s)stopAll()};return[s]};startPlayer(0);mode='preview';ui();loop()};
$('bP').onclick=()=>playTake();
// réécoute de la prise courante, en entier ou d'un moment à un autre (temps de la musique)
function playTake(from,until){
 freshAC();
 if(!instru&&!curAcoustic&&!ytOn())return st(ytId?'La musique YouTube se charge, réessaie dans une seconde.':'Choisis d’abord la musique.');
 stopAll();AC().resume();parse();player=(from,when)=>{
 if(!instru&&curAcoustic){ // la prise contient déjà la musique : on réécoute juste l'enregistrement
  const g=graph(ac,ac.destination);liveN=g.N;const n=g(when,from-curYtOff);n[0].onended=()=>{if(nodes===n)stopAll()};return n}
 if(!instru){ // prise faite au casque : YouTube rejoue l'instru et ta voix la suit (voir ytFollow)
  ytPlay(from);return[ytStub,voiceStub]}
 const g=graph(ac,ac.destination);liveN=g.N;const n=g(when,from);n[0].onended=()=>{if(nodes===n)stopAll()};return n};startPlayer(from??(!instru&&curAcoustic?curYtOff:0));stopAt=until||0;mode='preview';ui();loop()}

function wav(b){
 const n=b.length,buf=new ArrayBuffer(44+n*4),v=new DataView(buf),w=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
 w(0,'RIFF');v.setUint32(4,36+n*4,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);
 v.setUint32(24,b.sampleRate,true);v.setUint32(28,b.sampleRate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*4,true);
 const L=b.getChannelData(0),R=b.numberOfChannels>1?b.getChannelData(1):L;let p=44;
 for(let i=0;i<n;i++){for(const c of[L,R]){const s=Math.max(-1,Math.min(1,c[i]));v.setInt16(p,s<0?s*32768:s*32767,true);p+=2}}
 return new Blob([buf],{type:'audio/wav'});
}
function download(blob,name){
 const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.textContent='⬇ '+name;
 $('out').prepend(a);a.click();
}
$('bW').onclick=async()=>{
 stopAll();$('vp').textContent='Mixage…';
 const base=instru||voice,sr=base.sampleRate,o=new OfflineAudioContext(2,Math.ceil(base.duration*sr),sr);
 graph(o,o.destination)(0);const b=await o.startRendering();
 let pk=0;for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<d.length;i++){const a=Math.abs(d[i]);if(a>pk)pk=a}}
 if(pk>0){const g=.89/pk;for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<d.length;i++)d[i]*=g}}
 download(wav(b),safe(song)+' - ma reprise.wav');$('vp').textContent=instru||curAcoustic?'Audio prêt.':'Audio prêt (ta voix seule : prise faite au casque).';
};

function wrap(g,t,w){const out=[];let cur='';for(const word of t.split(' ')){const tr=cur?cur+' '+word:word;if(g.measureText(tr).width>w&&cur){out.push(cur);cur=word}else cur=tr}out.push(cur);return out}
function frame(g,p){
 const W=720,H=1280,i=idxAt(p);
 const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#1c0f22');bg.addColorStop(1,'#07060a');g.fillStyle=bg;g.fillRect(0,0,W,H);const gl=g.createRadialGradient(W/2,H*1.05,0,W/2,H*1.05,W*.9);gl.addColorStop(0,'rgba(255,77,141,.35)');gl.addColorStop(1,'rgba(255,77,141,0)');g.fillStyle=gl;g.fillRect(0,0,W,H);const gr=g.createLinearGradient(40,0,W-40,0);gr.addColorStop(0,'#ff4d8d');gr.addColorStop(1,'#ffb347');
 g.textAlign='center';g.fillStyle='#9b94a9';g.font='600 30px system-ui,sans-serif';g.fillText(song.slice(0,40),W/2,110);
 const draw=(l,y,size,col)=>{if(!l)return y;g.font='800 '+size+'px system-ui,sans-serif';g.fillStyle=col;for(const r of wrap(g,txt(l),640)){g.fillText(r,W/2,y);y+=size*1.2}return y+24};
 let y=470;y=draw(lines[i-1],y,34,'rgba(255,255,255,.28)');{const v=singerOf(i);y=draw(lines[i]||{x:'♪'},y+10,58,v===0?'#ff5c93':v===1?'#4cc9f0':gr);if(v>=0){g.font='700 28px system-ui,sans-serif';g.fillStyle=v===0?'#ff5c93':v===1?'#4cc9f0':'#ffb347';g.fillText(DUO_LBL(v),W/2,420)}}y=draw(lines[i+1],y+10,38,'rgba(255,255,255,.8)');draw(lines[i+2],y,34,'rgba(255,255,255,.32)');
 g.fillStyle='rgba(255,255,255,.12)';g.fillRect(60,H-120,W-120,8);g.fillStyle=gr;g.fillRect(60,H-120,(W-120)*Math.min(1,p/(instru||voice).duration),8);
}
$('bV').onclick=async()=>{$('cv').classList.add('on');
 stopAll();AC().resume();parse();
 const cv=$('cv'),g=cv.getContext('2d'),msd=ac.createMediaStreamDestination(),start=graph(ac,msd);
 const vs=cv.captureStream(30);vs.addTrack(msd.stream.getAudioTracks()[0]);
 const type=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm'].find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t))||'';
 let rec;try{rec=new MediaRecorder(vs,type?{mimeType:type,videoBitsPerSecond:4e6}:{})}catch(e){return $('vp').textContent='Export vidéo non pris en charge par ce navigateur.'}
 const ch=[];rec.ondataavailable=e=>e.data.size&&ch.push(e.data);
 rec.onstop=()=>{const mt=rec.mimeType||type||'video/webm',ext=mt.includes('mp4')?'mp4':'webm';download(new Blob(ch,{type:mt}),safe(song)+' - karaoke.'+ext);$('vp').textContent='Vidéo prête ('+ext.toUpperCase()+')'+(instru||curAcoustic?'.':' : ta voix seule (prise faite au casque).');if(mode==='video')stopAll()};
 frame(g,0);rec.start(250);const T=ac.currentTime+.1;nodes=start(T);t0=T;mode='video';ui();
 const D=(instru||voice).duration;
 const tick=()=>{const p=ac.currentTime-T;frame(g,Math.max(0,p)+(instru?0:curYtOff));$('vp').textContent='Export vidéo… '+Math.min(100,Math.round(p/D*100))+' % (en temps réel, garde la page ouverte)';
  if(p<D+.3&&mode==='video')requestAnimationFrame(tick);else if(rec.state!=='inactive')rec.stop()};
 tick();
};

MIXIDS.forEach(mixLabel);
// ---------- installation sur l'écran d'accueil
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
{
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
 let seen=false;try{seen=localStorage.getItem('instX')==='1'}catch(e){}
 const ios=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 let defer=null;
 if(!standalone&&!seen){
  if(ios){$('instTxt').innerHTML='Dans Safari, touche <svg class="i shareI" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M5 11v9h14v-9"/></svg> Partager, puis «&nbsp;Sur l’écran d’accueil&nbsp;».';$('inst').hidden=false}
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();defer=e;$('bInst').hidden=false;$('inst').hidden=false});
 }
 $('bInst').onclick=async()=>{if(!defer)return;defer.prompt();try{await defer.userChoice}catch(e){}defer=null;$('inst').hidden=true};
 $('bInstX').onclick=()=>{$('inst').hidden=true;try{localStorage.setItem('instX','1')}catch(e){}};
 addEventListener('appinstalled',()=>{$('inst').hidden=true});
}
window.kState=()=>({song,music:hasMusic(),yt:ytOn(),nLines:lines.length,synced:lines.length>0&&lines.every(l=>l.t!=null),live:!!mode});
window.kSetBtLat=v=>{btLat=v};
window.kAC=AC;
$('bL').onclick=()=>go('listen');$('bS').onclick=()=>go('sync');$('bR').onclick=()=>go('rec');$('bX').onclick=stopAll;$('bPa').onclick=pauseToggle;$('tap').onclick=tap;
document.addEventListener('keydown',e=>{if(e.code==='Space'&&mode==='sync'){e.preventDefault();tap()}});
$('ly').oninput=()=>{if(!mode){parse();render(0)}};
}

// ---------- un seul message à la fois, en bas de l'écran (près des boutons), lu par VoiceOver / TalkBack
// Les anciennes zones de message restent dans le code mais sont masquées : tout ce qui s'y écrit s'affiche ici.
{
 const T=document.getElementById('toast');let hideT=0;
 const BAD=/impossible|bloqué|refus|introuvable|pas trouvé|pas pu|ne s’est pas|manque|échec|erreur|vide/i;
 const show=m=>{
  m=String(m||'').trim();if(!m)return;
  T.textContent=m;T.classList.toggle('bad',BAD.test(m));T.classList.toggle('wait',!BAD.test(m)&&/…$/.test(m));T.classList.add('on');
  clearTimeout(hideT);hideT=setTimeout(()=>T.classList.remove('on'),/…$/.test(m)?15000:BAD.test(m)?8000:4000);
 };
 T.onclick=()=>T.classList.remove('on');
 const obs=new MutationObserver(ms=>{for(const r of ms){const el=r.target.nodeType===1?r.target:r.target.parentElement;if(el)show(el.textContent)}});
 for(const id of ['st','yst','tst','jst','vp','cst','cstt']){const el=document.getElementById(id);if(el)obs.observe(el,{childList:true,characterData:true,subtree:true})}
}

// ---------- écran allumé pendant le chant (Wake Lock), relâché à la sortie de la scène
{
 let lock=null;
 const want=()=>document.body.classList.contains('live')&&document.visibilityState==='visible';
 const sync=async()=>{
  try{
   if(want()&&!lock&&navigator.wakeLock){lock=await navigator.wakeLock.request('screen');lock.addEventListener('release',()=>{lock=null})}
   else if(!want()&&lock){await lock.release();lock=null}
  }catch(e){lock=null}
 };
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',sync);
}

// ---------- avant la première demande de micro : on explique pourquoi (une seule fois)
{
 const b=document.getElementById('bR'),orig=b.onclick;let seen=false;
 try{seen=localStorage.getItem('micIntro')==='1'}catch(e){}
 b.onclick=e=>{
  if(seen)return orig&&orig.call(b,e);
  const d=document.createElement('div');d.className='sheet';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-labelledby','micT');
  d.innerHTML='<div class="sheetb"><div class="sheeti" aria-hidden="true">🎤</div><h3 id="micT">On va te demander ton micro</h3><p>C’est pour t’enregistrer pendant que tu chantes. Ta voix reste sur ce téléphone : rien n’est envoyé.</p><button class="p wide" id="micGo">Autoriser le micro</button><button class="wide" id="micNo">Pas maintenant</button></div>';
  document.body.appendChild(d);d.querySelector('#micGo').focus();
  const close=()=>d.remove();
  d.querySelector('#micNo').onclick=close;d.onclick=ev=>{if(ev.target===d)close()};
  d.querySelector('#micGo').onclick=ev=>{seen=true;try{localStorage.setItem('micIntro','1')}catch(x){}close();orig&&orig.call(b,ev)};
 };
}

// ---------- fiche « Prêt à chanter » : état des paroles, de la musique, des écouteurs et du micro
{
 const $=id=>document.getElementById(id);
 const LS={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
 const card=n=>document.querySelectorAll('main > section.card')[n];
 document.getElementById('ready').addEventListener('click',e=>{const g=e.target.closest('[data-go]');if(!g)return;const c=[...document.querySelectorAll('main > section.card h2')].find(x=>x.querySelector('i')&&x.querySelector('i').textContent===g.dataset.go);if(c)c.scrollIntoView({behavior:'smooth',block:'start'})});
 // écouteurs : 0 aucun, 1 filaires, 2 sans fil
 const HP=['Sans écouteurs, le micro capte aussi la musique','Ta voix est enregistrée seule','Les écouteurs sans fil ajoutent un léger retard : règle-le une fois'];
 const setHp=v=>{
  LS.set('ecouteurs',v);$('hp').checked=v!=='0';
  document.querySelectorAll('[data-hpc]').forEach(b=>{const on=b.dataset.hpc===v;b.classList.toggle('on',on);b.setAttribute('aria-checked',on)});
  $('rHp').textContent=HP[+v];$('calw').hidden=v!=='2';
  const lat=v==='2'?+(LS.get('btLat')||0):0;window.kSetBtLat&&window.kSetBtLat(lat);
  $('calR').textContent=v==='2'&&lat?'Décalage réglé : '+Math.round(lat*1000)+' ms. Tu peux le refaire si les paroles semblent en avance.':'';
 };
 document.querySelector('.seg').addEventListener('click',e=>{const b=e.target.closest('[data-hpc]');if(b)setHp(b.dataset.hpc)});
 setHp(LS.get('ecouteurs')||($('hp').checked?'1':'0'));
 // réglage du décalage : 8 clics réguliers, on tape à chaque clic entendu
 $('bCal').onclick=async()=>{
  const ac=window.kAC();try{await ac.resume()}catch(e){}
  const N=10,gap=.6,t0=ac.currentTime+.8,p0=performance.now()+800,taps=[];
  for(let i=0;i<N;i++){const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=i%4?880:1320;g.gain.setValueAtTime(.0001,t0+i*gap);g.gain.exponentialRampToValueAtTime(.6,t0+i*gap+.005);g.gain.exponentialRampToValueAtTime(.0001,t0+i*gap+.08);o.connect(g).connect(ac.destination);o.start(t0+i*gap);o.stop(t0+i*gap+.1)}
  const d=document.createElement('div');d.className='sheet';d.innerHTML='<div class="sheetb"><h3>Tape quand tu entends le clic</h3><p>Écoute dans tes écouteurs sans fil et touche le grand bouton à chaque clic, en rythme.</p><button class="p wide tapbig" id="calTap">Tape ici</button><button class="wide" id="calX">Annuler</button></div>';
  document.body.appendChild(d);
  const tap=()=>{taps.push(performance.now())};
  d.querySelector('#calTap').addEventListener('pointerdown',tap);d.querySelector('#calX').onclick=()=>{d.remove()};
  setTimeout(()=>{
   if(!d.isConnected)return;d.remove();
   // chaque tape est rapprochée du clic le plus proche ; on ignore les 2 premiers clics (le temps de prendre le rythme)
   const diffs=taps.map(t=>{const k=Math.round((t-p0)/(gap*1000));return k>=2&&k<N?(t-p0-k*gap*1000):null}).filter(v=>v!=null&&v>-150&&v<500).sort((a,b)=>a-b);
   if(diffs.length<4){$('calR').textContent='Pas assez de tapes pour mesurer. Réessaie en tapant à chaque clic.';return}
   const med=diffs[diffs.length>>1],lat=Math.max(0,Math.min(.5,med/1000));
   LS.set('btLat',String(lat));setHp('2');
  },800+N*gap*1000+500);
 };
 // mise à jour régulière de la fiche
 const tick=()=>{
  const s=window.kState?window.kState():null;if(!s)return;
  const ly=s.nLines>0;$('rLyI').textContent=ly?'✓':'○';$('rLyI').classList.toggle('ok',ly);
  $('rLy').textContent=ly?(s.song+' — '+(s.synced?'paroles qui défilent':'paroles fixes')):'Choisis une chanson';
  $('rMuI').textContent=s.music?'✓':'○';$('rMuI').classList.toggle('ok',s.music);
  $('rMu').textContent=s.music?(s.yt?'Trouvée sur YouTube':'Ton fichier audio'):'Pas encore trouvée';
 };
 setInterval(tick,800);tick();
 if(LS.get('micIntro')==='1')$('rMi').textContent='Déjà expliqué : ton téléphone te le demandera si besoin';
 if(navigator.permissions&&navigator.permissions.query)navigator.permissions.query({name:'microphone'}).then(p=>{const f=()=>{$('rMi').textContent=p.state==='granted'?'Autorisé':p.state==='denied'?'Bloqué : autorise-le dans les réglages du site':$('rMi').textContent;$('rMiI').classList.toggle('ok',p.state==='granted')};f();p.onchange=f}).catch(()=>{});
}

// ---------- après une prise : écran de résultat (réécouter, partager une image, rechanter)
{
 const $=id=>document.getElementById(id);
 const title=()=>{const s=window.kState?window.kState().song:'';return s&&s!=='Ma reprise'?s:'une chanson'};
 const link=()=>location.origin+location.pathname+'?chanson='+encodeURIComponent(title()==='une chanson'?'':title());
 // image 1080×1920 : aucun son, aucune parole, aucune image YouTube — juste le titre
 const card=()=>new Promise(ok=>{
  const c=document.createElement('canvas');c.width=1080;c.height=1920;const g=c.getContext('2d');
  const bg=g.createLinearGradient(0,0,1080,1920);bg.addColorStop(0,'#1a0b12');bg.addColorStop(.55,'#0b0a10');bg.addColorStop(1,'#2a0f1e');g.fillStyle=bg;g.fillRect(0,0,1080,1920);
  const glow=g.createRadialGradient(540,1500,50,540,1500,900);glow.addColorStop(0,'rgba(255,77,141,.45)');glow.addColorStop(1,'rgba(255,77,141,0)');g.fillStyle=glow;g.fillRect(0,0,1080,1920);
  const F='-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';g.textAlign='center';
  g.fillStyle='#ffb347';g.font='800 64px '+F;g.fillText('🎤 J’ai chanté',540,640);
  const t=title(),gr=g.createLinearGradient(140,0,940,0);gr.addColorStop(0,'#ff4d8d');gr.addColorStop(1,'#ffb347');g.fillStyle=gr;g.font='900 96px '+F;
  const words=t.split(' '),rows=[];let row='';for(const w of words){const tr=row?row+' '+w:w;if(g.measureText(tr).width>900&&row){rows.push(row);row=w}else row=tr}rows.push(row);
  rows.slice(0,4).forEach((r,i)=>g.fillText(r,540,800+i*118));
  g.fillStyle='#f4f1f8';g.font='600 56px '+F;g.fillText('Et toi, tu chantes quoi ?',540,1320);
  g.fillStyle='#9b94a9';g.font='500 40px '+F;g.fillText(new Date().toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}),540,1400);
  g.fillStyle='#f4f1f8';g.font='700 44px '+F;g.fillText(location.host,540,1780);
  c.toBlob(b=>ok(b),'image/jpeg',.9);
 });
 const share=async()=>{
  const blob=await card(),file=new File([blob],'karaoke.jpg',{type:'image/jpeg'}),url=link(),text='J’ai chanté '+title()+'. Et toi, tu chantes quoi ?';
  try{
   if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],text,url});return}
   if(navigator.share){await navigator.share({text,url});return}
  }catch(e){if(e&&e.name==='AbortError')return}
  try{await navigator.clipboard.writeText(url);$('st').textContent='Lien copié.'}catch(e){}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='karaoke.jpg';a.click();
 };
 const show=()=>{
  if(document.querySelector('.sheet'))return;
  const d=document.createElement('div');d.className='sheet';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-labelledby','resT');
  d.innerHTML='<div class="sheetb"><div class="sheeti" aria-hidden="true">🎉</div><h3 id="resT">Bravo !</h3><p>Ta prise sur <b></b> est enregistrée sur ce téléphone.</p><p id="resS" class="s"></p><button class="p wide" id="resP">▶ Réécouter</button><button class="wide" id="resSh">Partager une image</button><button class="wide" id="resA">Rechanter</button><button class="wide ghost" id="resX">Fermer</button></div>';
  d.querySelector('b').textContent=title();document.body.appendChild(d);
  const close=()=>d.remove(),upd=()=>{$('resS')&&($('resS').innerHTML=$('psc').innerHTML)};upd();const iv=setInterval(()=>{if(!d.isConnected)return clearInterval(iv);upd()},600);
  d.querySelector('#resP').onclick=()=>{close();$('bP').click()};
  d.querySelector('#resSh').onclick=share;
  d.querySelector('#resA').onclick=()=>{close();$('bR').click()};
  d.querySelector('#resX').onclick=close;d.onclick=e=>{if(e.target===d)close()};
  d.querySelector('#resP').focus();
 };
 new MutationObserver(()=>{if(/^Prise enregistrée/.test($('st').textContent))setTimeout(show,400)}).observe($('st'),{childList:true,characterData:true,subtree:true});
 // arrivée par un lien partagé : la chanson est cherchée directement
 const q=new URLSearchParams(location.search).get('chanson');
 if(q){$('q').value=q;setTimeout(()=>{const f=$('sf');f.requestSubmit?f.requestSubmit():f.dispatchEvent(new Event('submit',{cancelable:true}));$('st').textContent='On t’a lancé un défi : '+q+'. À toi !'},600)}
}
