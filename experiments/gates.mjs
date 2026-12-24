// Spike 1: how fast can a whole chip run gate by gate, compiled to Wasm by hand?
// Random levelised netlist: 13k combinational cells, 2k flip-flops. One i32 per net (value 0/1, or 32 parallel copies).
const leb=n=>{const o=[];do{let b=n&127;n>>>=7;if(n)b|=128;o.push(b)}while(n);return o}
const sleb=n=>{const o=[];for(;;){let b=n&127;n>>=7;if((n===0&&!(b&64))||(n===-1&&(b&64))){o.push(b);return o}o.push(b|128)}}
const sec=(id,b)=>[id,...leb(b.length),...b]
let seed=1;const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
const FF=2000,C=13000,NETS=FF+C
const body=[];const ld=i=>body.push(0x20,0,0x28,2,...leb(i*4))
// locals: 0 = base, 1 = cycle count
body.push(0x03,0x40) // loop
for(let c=0;c<C;c++){const out=FF+c;const pick=()=>c<50||rnd(4)===0?rnd(FF):FF+Math.max(0,c-1-rnd(Math.min(c,1500)))
  body.push(0x20,0);const k=rnd(4);ld(pick());ld(pick());
  if(k===0)body.push(0x71,0x41,...sleb(-1),0x73)       // nand
  else if(k===1)body.push(0x72,0x41,...sleb(-1),0x73)  // nor
  else if(k===2)body.push(0x73)                         // xor
  else {body.push(0x71);ld(pick());body.push(0x72,0x41,...sleb(-1),0x73)} // aoi21
  body.push(0x36,2,...leb(out*4))}
for(let f=0;f<FF;f++){body.push(0x20,0);ld(FF+rnd(C));body.push(0x36,2,...leb((NETS+f)*4))}
for(let f=0;f<FF;f++){body.push(0x20,0);ld(NETS+f);body.push(0x36,2,...leb(f*4))}
body.push(0x20,1,0x41,1,0x6b,0x22,1,0x0d,0,0x0b,0x0b)
const fn=[0,...body];const code=[1,...leb(fn.length),...fn]
const mod=new Uint8Array([0,0x61,0x73,0x6d,1,0,0,0,...sec(1,[1,0x60,2,0x7f,0x7f,0]),...sec(3,[1,0]),...sec(5,[1,0,4]),
  ...sec(7,[2,3,0x72,0x75,0x6e,0,0,3,0x6d,0x65,0x6d,2,0]),10,...leb(code.length)])
const full=new Uint8Array(mod.length+code.length);full.set(mod);full.set(code,mod.length)
let t=performance.now();const {instance}=await WebAssembly.instantiate(full);console.log('compile ms',(performance.now()-t).toFixed(0),'wasm KB',(full.length/1024).toFixed(0))
const m=new Uint32Array(instance.exports.mem.buffer);for(let i=0;i<FF;i++)m[i]=Math.imul(i+1,2654435761)
instance.exports.run(0,2000)
for(let k=0;k<3;k++){const n=60000;t=performance.now();instance.exports.run(0,n);const s=(performance.now()-t)/1000;console.log('gate-level cycles/s',Math.round(n/s).toLocaleString('en'),'cells/s',(n*C/s/1e9).toFixed(2)+'G')}
let h=0;for(let i=0;i<NETS;i++)h=Math.imul(h^m[i],16777619);console.log('hash',h>>>0)
