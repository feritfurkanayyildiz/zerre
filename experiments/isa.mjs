// Spike 2: RV32I speed. (a) plain JS interpreter, (b) one hot loop translated to Wasm the way a block translator would.
const mem=new ArrayBuffer(8<<20),W=new Uint32Array(mem),B=new Uint8Array(mem);const x=new Int32Array(32)
const R=(f7,rs2,rs1,f3,rd,op)=>((f7<<25)|(rs2<<20)|(rs1<<15)|(f3<<12)|(rd<<7)|op)>>>0
const I=(imm,rs1,f3,rd,op)=>(((imm&0xfff)<<20)|(rs1<<15)|(f3<<12)|(rd<<7)|op)>>>0
const S=(imm,rs2,rs1,f3)=>((((imm>>5)&127)<<25)|(rs2<<20)|(rs1<<15)|(f3<<12)|((imm&31)<<7)|0x23)>>>0
const Br=(imm,rs2,rs1,f3)=>((((imm>>12)&1)<<31)|(((imm>>5)&63)<<25)|(rs2<<20)|(rs1<<15)|(f3<<12)|(((imm>>1)&15)<<8)|(((imm>>11)&1)<<7)|0x63)>>>0
// fill a 320x240 byte framebuffer with a pattern, forever (outer count in x10)
const P=[I(0,0,0,5,0x13), /*x5=0 offset*/ I(75,0,0,7,0x13), I(10,7,1,7,0x13), /*x7=76800*/
 R(0,10,5,4,6,0x33),/*xor x6,x5,x10*/ I(3,6,5,8,0x13),/*srli*/ R(0,8,6,0,6,0x33),/*add*/ R(0,9,5,0,11,0x33),/*addr=x9+x5*/ S(0,6,11,0),/*sb*/ I(1,5,0,5,0x13), Br(-24,7,5,4),/*blt x5,x7*/
 I(-1,10,0,10,0x13), Br(-44,0,10,1), 0x73]
P.forEach((w,i)=>W[i]=w)
function run(){let pc=0,n=0;for(;;){const w=W[pc>>2],op=w&127,rd=(w>>7)&31,f3=(w>>12)&7,a=x[(w>>15)&31];n++;let next=pc+4
 switch(op){
 case 0x13:{const im=w>>20;let r=0;switch(f3){case 0:r=a+im|0;break;case 1:r=a<<(im&31);break;case 2:r=a<im?1:0;break;case 3:r=(a>>>0)<(im>>>0)?1:0;break;case 4:r=a^im;break;case 5:r=(w>>>30)&1?a>>(im&31):a>>>(im&31);break;case 6:r=a|im;break;case 7:r=a&im}if(rd)x[rd]=r;break}
 case 0x33:{const b=x[(w>>20)&31];let r=0;switch(f3){case 0:r=(w>>>30)&1?a-b|0:a+b|0;break;case 1:r=a<<(b&31);break;case 2:r=a<b?1:0;break;case 3:r=(a>>>0)<(b>>>0)?1:0;break;case 4:r=a^b;break;case 5:r=(w>>>30)&1?a>>(b&31):a>>>(b&31);break;case 6:r=a|b;break;case 7:r=a&b}if(rd)x[rd]=r;break}
 case 0x23:{const im=((w>>25)<<5)|((w>>7)&31),ad=a+im>>>0,b=x[(w>>20)&31];if(f3===0)B[ad]=b;else if(f3===2)W[ad>>2]=b;break}
 case 0x03:{const ad=a+(w>>20)>>>0;let r=f3===2?W[ad>>2]:B[ad];if(rd)x[rd]=r;break}
 case 0x63:{const b=x[(w>>20)&31];let t=false;switch(f3){case 0:t=a===b;break;case 1:t=a!==b;break;case 4:t=a<b;break;case 5:t=a>=b;break;case 6:t=(a>>>0)<(b>>>0);break;case 7:t=(a>>>0)>=(b>>>0)}
   if(t)next=pc+(((w>>31)<<12)|((w<<4)&0x800)|((w>>20)&0x7e0)|((w>>7)&0x1e));break}
 default:return n}
 pc=next}}
for(let k=0;k<3;k++){x.fill(0);x[9]=1<<20;x[10]=200;const t=performance.now();const n=run();console.log('JS interpreter MIPS',(n/(performance.now()-t)/1000).toFixed(0))}
// (b) same loop as translated block: registers live in memory between blocks, in locals inside a block
const leb=n=>{const o=[];do{let b=n&127;n>>>=7;if(n)b|=128;o.push(b)}while(n);return o},sleb=n=>{const o=[];for(;;){let b=n&127;n>>=7;if((n===0&&!(b&64))||(n===-1&&(b&64))){o.push(b);return o}o.push(b|128)}}
const sec=(id,b)=>[id,...leb(b.length),...b]
// params: 0=x10 count,1=x9 base ; locals 2=x5 3=x6 4=x8 5=x11 6=retired
const b=[1,5,0x7f, 0x03,0x40, 0x41,0,0x21,2, 0x03,0x40,
 0x20,2,0x20,0,0x73,0x22,3,0x41,3,0x76,0x22,4,0x20,3,0x6a,0x21,3, 0x20,1,0x20,2,0x6a,0x22,5,0x20,3,0x3a,0,0, 0x20,2,0x41,1,0x6a,0x22,2,
 0x20,6,0x41,7,0x6a,0x21,6, 0x41,...sleb(76800),0x48,0x0d,0,0x0b, 0x20,0,0x41,1,0x6b,0x22,0,0x0d,0,0x0b,0x20,6,0x0b]
const code=[1,...leb(b.length),...b];const mod=new Uint8Array([0,0x61,0x73,0x6d,1,0,0,0,...sec(1,[1,0x60,2,0x7f,0x7f,1,0x7f]),...sec(3,[1,0]),...sec(5,[1,0,...leb(128)]),...sec(7,[1,3,0x72,0x75,0x6e,0,0]),...sec(10,code)])
const {instance}=await WebAssembly.instantiate(mod);instance.exports.run(5,1<<20)
for(let k=0;k<3;k++){const t=performance.now();const n=instance.exports.run(2000,1<<20)>>>0;console.log('translated-to-Wasm MIPS (best case)',(n/(performance.now()-t)/1000).toFixed(0))}
// (c) snapshots: compare-and-copy only changed 4 KB pages of an 8 MB memory
const cur=new Uint8Array(mem),old=new Uint8Array(8<<20);old.set(cur);for(let i=0;i<60;i++)cur[(i*37%2048)*4096+5]^=1
let t=performance.now(),dirty=0;const a64=new BigUint64Array(mem),o64=new BigUint64Array(old.buffer);const a32=new Int32Array(mem),o32=new Int32Array(old.buffer)
for(let p=0;p<2048;p++){let d=0;for(let i=p<<10,e=i+1024;i<e;i++)d|=a32[i]^o32[i];if(d){dirty++;old.set(cur.subarray(p<<12,(p+1)<<12),p<<12)}}
console.log('snapshot scan 8 MB ms',(performance.now()-t).toFixed(2),'dirty pages',dirty)
t=performance.now();for(let k=0;k<20;k++)old.set(cur);console.log('restore full 8 MB ms',((performance.now()-t)/20).toFixed(2))
