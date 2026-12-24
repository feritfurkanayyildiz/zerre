// Spike 3: can a plain negotiated-congestion router in JS wire a 15k-cell chip with zero shorts?
let seed=7;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296},ri=n=>Math.floor(rnd()*n)
const gauss=s=>s*Math.sqrt(-2*Math.log(rnd()+1e-12))*Math.cos(6.283185*rnd())
const N=+(process.argv[4]||8000),util=+(process.argv[2]||0.6),L=+(process.argv[3]||4),CW=6,CH=9
const side=Math.ceil(Math.sqrt(N*CW*CH/util)/CH),G=side*CH,cols=Math.floor(G/(CW/util))
const W=G,H=G,A=W*H,cells=[];for(let i=0;i<N;i++){const r=Math.floor(i/cols),c=i%cols;cells.push([Math.floor(c*CW/util),Math.min(r,side-1)*CH])}
const rows=Math.ceil(N/cols),pinUsed=new Map(),taken=new Set()
const pin=c=>{const k=pinUsed.get(c)||0;pinUsed.set(c,k+1);for(let t=k;t<60;t++){const p=(cells[c][1]+1+(t*3+Math.floor(t/7))%7)*W+cells[c][0]+(t*2+Math.floor(t/3))%CW;if(!taken.has(p)){taken.add(p);return p}}return -1}
const nets=Array.from({length:N},()=>[]),pitch=1
for(let c=0;c<N;c++){const k=2+ri(2),r=Math.floor(c/cols),q=c%cols;for(let j=0;j<k;j++){const u=rnd(),s=u<.88?2:u<.985?7:0;let rr,qq
  if(s){rr=Math.round(r+gauss(s));qq=Math.round(q+gauss(s))}else{rr=ri(rows);qq=ri(cols)}
  const d=rr*cols+qq;if(rr<0||qq<0||qq>=cols||d>=N||d===c||nets[d].length>12){j-=rnd()<.9?1:0;continue}nets[d].push(c)}}
const work=[];let conns=0,hp=0;for(let d=0;d<N;d++){if(!nets[d].length)continue;const p=[pin(d),...nets[d].map(pin)].filter(v=>v>=0);if(p.length<2)continue;conns+=p.length-1
  let x0=1e9,x1=0,y0=1e9,y1=0;for(const v of p){const x=v%W,y=(v/W)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}hp+=x1-x0+y1-y0;work.push({p,x0,x1,y0,y1,path:null,hp:x1-x0+y1-y0})}
console.log(`grid ${W}x${H}x${L}, nets ${work.length}, connections ${conns}, avg half-perimeter ${(hp/work.length).toFixed(0)} tracks`)
const occ=new Uint8Array(A*L),hist=new Float32Array(A*L),g=new Float32Array(A*L),stamp=new Int32Array(A*L),from=new Int32Array(A*L);let st=0
let hk=new Float64Array(1<<20),hv=new Int32Array(1<<20),hn=0
const push=(k,v)=>{let i=hn++;while(i){const p=(i-1)>>1;if(hk[p]<=k)break;hk[i]=hk[p];hv[i]=hv[p];i=p}hk[i]=k;hv[i]=v}
const pop=()=>{const r=hv[0],k=hk[--hn],v=hv[hn];let i=0;for(;;){let c=2*i+1;if(c>=hn)break;if(c+1<hn&&hk[c+1]<hk[c])c++;if(hk[c]>=k)break;hk[i]=hk[c];hv[i]=hv[c];i=c}hk[i]=k;hv[i]=v;return r}
// pins of other nets block layer 0 at that spot
const owner=new Int32Array(A).fill(-1);work.forEach((n,i)=>n.p.forEach(p=>owner[p]=i))
let exp=0
function route(ni,pf,margin){const n=work[ni],x0=Math.max(0,n.x0-margin),x1=Math.min(W-1,n.x1+margin),y0=Math.max(0,n.y0-margin),y1=Math.min(H-1,n.y1+margin)
  const tree=[n.p[0]],inTree=new Set(tree),left=n.p.slice(1);const sx=n.p[0]%W,sy=(n.p[0]/W)|0
  left.sort((a,b)=>Math.abs(a%W-sx)+Math.abs(((a/W)|0)-sy)-Math.abs(b%W-sx)-Math.abs(((b/W)|0)-sy))
  for(const t of left){if(inTree.has(t))continue;const tx=t%W,ty=(t/W)|0;st++;hn=0;for(const v of tree){g[v]=0;stamp[v]=st;from[v]=-1;const a=v%A;push(Math.abs(a%W-tx)+Math.abs(((a/W)|0)-ty),v)}
    let ok=false;while(hn){const v=pop();if(v===t){ok=true;break}const gv=g[v];if(gv<0)continue;exp++;const l=(v/A)|0,a=v-l*A,x=a%W,y=(a/W)|0;g[v]=-gv-1e-9
      const go=(u,ux,uy,c)=>{if(ux<x0||ux>x1||uy<y0||uy>y1)return;if(u<A&&owner[u]>=0&&owner[u]!==ni)return;const cost=gv+c*(1+hist[u])*(1+occ[u]*pf);if(stamp[u]===st&&(g[u]<0||g[u]<=cost))return;stamp[u]=st;g[u]=cost;from[u]=v;push(cost+1.001*(Math.abs(ux-tx)+Math.abs(uy-ty)),u)}
      if(l&1){go(v+W,x,y+1,1);go(v-W,x,y-1,1)}else{go(v+1,x+1,y,1);go(v-1,x-1,y,1)}
      if(l<L-1)go(v+A,x,y,2);if(l>0)go(v-A,x,y,2)}
    if(!ok)return false
    for(let v=t;v!==-1&&!inTree.has(v);v=from[v]){inTree.add(v);tree.push(v)}}
  n.path=tree;return true}
const order=work.map((_,i)=>i).sort((a,b)=>work[a].hp-work[b].hp);const T=performance.now()
for(let it=1,pf=0.6;it<=60;it++,pf*=1.5){let fail=0,rr=0;const t=performance.now();for(const i of order){const n=work[i];if(n.path){let bad=false;for(const v of n.path)if(occ[v]>1){bad=true;break}if(!bad)continue;for(const v of n.path)occ[v]--}
    rr++;const old=n.path;if(!route(i,Math.min(pf,1e4),12+it*3)){fail++;n.path=old||[]}for(const v of n.path)occ[v]++}
  let over=0;for(let i=0;i<occ.length;i++)if(occ[i]>1){over++;hist[i]+=0.5}
  if(it<4||it%5===0||(!over&&!fail))console.log(`iter ${it}: rerouted ${rr}, shorts ${over}, failed ${fail}, ${((performance.now()-t)/1000).toFixed(1)} s`)
  if(!over&&!fail){let wl=0;for(const n of work)wl+=n.path.length;console.log(`CLEAN after ${((performance.now()-T)/1000).toFixed(0)} s, expansions ${(exp/1e6).toFixed(0)}M, wire ${(wl/1e6).toFixed(2)}M track units, track use ${(wl/occ.length*100).toFixed(0)}%`);break}
  if(performance.now()-T>400000){console.log('time limit');break}}
