/* QR reader from Turnierstudio, local only. */
const sum = a=>a.reduce((s,n)=>s+n,0);
// Correct damaged codewords within the QR Reed–Solomon block's capacity.
// A corrected block is accepted only if all syndromes are zero afterwards.
function repairQRBlock(data,ecc){
  const gf=window.TSQRSupport.math, word=data.concat(ecc), t=ecc.length;
  if(word.some(v=>!Number.isInteger(v)))return null;
  const mul=(a,b)=>a&&b?gf.gexp(gf.glog(a)+gf.glog(b)):0, div=(a,b)=>a?gf.gexp(gf.glog(a)-gf.glog(b)):0;
  const evalPoly=(p,x)=>{let y=0;for(let v of p)y=mul(y,x)^v;return y};
  const synd=()=>Array.from({length:t},(_,i)=>evalPoly(word,gf.gexp(i)));
  let S=synd();if(S.every(v=>v===0))return data;
  let C=[1],B=[1],L=0,m=1,b=1;
  for(let n=0;n<t;n++){
    let d=S[n];for(let i=1;i<=L;i++)d^=mul(C[i]||0,S[n-i]||0);
    if(!d){m++;continue}
    let T=C.slice(),q=div(d,b);while(C.length<B.length+m)C.push(0);
    for(let i=0;i<B.length;i++)C[i+m]^=mul(q,B[i]);
    if(2*L<=n){L=n+1-L;B=T;b=d;m=1}else m++;
  }
  if(!L||2*L>t||C.length>L+1&&C.slice(L+1).some(Boolean))return null;
  let places=[],xs=[];for(let pos=0;pos<word.length;pos++){
    let X=gf.gexp(word.length-1-pos),inv=div(1,X),loc=evalPoly(C.slice(0,L+1).reverse(),inv);
    if(!loc){places.push(pos);xs.push(X)}
  }
  if(places.length!==L)return null;
  // Solve the first L syndrome equations for the error magnitudes in GF(256).
  const M=Array.from({length:L},(_,r)=>xs.map(x=>r?gf.gexp(gf.glog(x)*r):1).concat(S[r]));
  for(let c=0;c<L;c++){
    let pivot=c;while(pivot<L&&!M[pivot][c])pivot++;if(pivot===L)return null;
    [M[c],M[pivot]]=[M[pivot],M[c]];let p=M[c][c];for(let j=c;j<=L;j++)M[c][j]=div(M[c][j],p);
    for(let r=0;r<L;r++)if(r!==c&&M[r][c]){let q=M[r][c];for(let j=c;j<=L;j++)M[r][j]^=mul(q,M[c][j]);}
  }
  for(let i=0;i<L;i++)word[places[i]]^=M[i][L];
  return synd().every(v=>v===0)?word.slice(0,data.length):null;
}
function decodeQRMatrixV5(mat){
 let n=mat.length,version=(n-17)/4;if(version<1||version>40||!Number.isInteger(version))return null;
 let {util,rs,poly}=window.TSQRSupport,bits=0,bits2=0;
 for(let i=0;i<15;i++){if(mat[i<6?i:i<8?i+1:n-15+i][8])bits|=1<<i;if(mat[8][i<8?n-i-1:i===8?7:14-i])bits2|=1<<i}
 let h=(a,b)=>{let v=a^b,c=0;while(v){v&=v-1;c++}return c};
 let fmt=-1,dist=16;for(let i=0;i<32;i++){let b=util.getBCHTypeInfo(i),d=Math.min(h(bits,b),h(bits2,b));if(d<dist){fmt=i;dist=d}}if(dist>3)return null;
 let ec=fmt>>3,mask=fmt&7,qr=new window.QRCode(version,ec);qr.moduleCount=n;qr.modules=Array.from({length:n},()=>Array(n).fill(null));qr.setupPositionProbePattern(0,0);qr.setupPositionProbePattern(n-7,0);qr.setupPositionProbePattern(0,n-7);qr.setupPositionAdjustPattern();qr.setupTimingPattern();qr.setupTypeInfo(false,mask);if(version>=7)qr.setupTypeNumber(false);
 let bytes=[],acc=0,k=0,row=n-1,inc=-1;for(let col=n-1;col>0;col-=2){if(col===6)col--;while(true){for(let c=0;c<2;c++)if(qr.modules[row][col-c]===null){acc=(acc<<1)|Number(Boolean(mat[row][col-c])!==Boolean(util.getMask(mask,row,col-c)));if(++k===8){bytes.push(acc);acc=0;k=0}}row+=inc;if(row<0||row>=n){row-=inc;inc=-inc;break}}}
 let blocks=rs.getRSBlocks(version,ec),data=blocks.map(b=>Array(b.dataCount)),ecc=blocks.map(b=>Array(b.totalCount-b.dataCount)),idx=0;
 for(let i=0;i<Math.max(...data.map(x=>x.length));i++)for(let d of data)if(i<d.length)d[i]=bytes[idx++];
 for(let i=0;i<Math.max(...ecc.map(x=>x.length));i++)for(let d of ecc)if(i<d.length)d[i]=bytes[idx++];
 if(idx>bytes.length)return null;
 for(let i=0;i<data.length;i++){let gen=util.getErrorCorrectPolynomial(ecc[i].length),mod=new poly(data[i],ecc[i].length).mod(gen),ok=true;for(let j=0;j<ecc[i].length;j++){let v=j+mod.getLength()-ecc[i].length;if((v>=0?(mod.get(v)||0):0)!==ecc[i][j]){ok=false;break}}if(!ok){let corrected=repairQRBlock(data[i],ecc[i]);if(!corrected)return null;data[i]=corrected}}
 let raw=data.flat(),pos=0,read=b=>{if(pos+b>raw.length*8)throw Error('QR length');let val=0;while(b--){val=(val<<1)|((raw[pos>>3]>>(7-(pos&7)))&1);pos++}return val};
 try{if(read(4)!==4)return null;let len=read(version<10?8:16),out='';if(len>raw.length)return null;for(let i=0;i<len;i++)out+=String.fromCharCode(read(8));return out}catch{return null}
}
function decodeQRImageV5(image){
 let w=image.width,h=image.height,pix=image.data,lum=new Uint8Array(w*h),hist=new Uint32Array(256);for(let i=0;i<lum.length;i++){let g=(pix[i*4]*77+pix[i*4+1]*150+pix[i*4+2]*29)>>8;lum[i]=g;hist[g]++}
 let total=lum.length,s=sum(Array.from(hist,(v,i)=>v*i)),wb=0,sb=0,max=-1,threshold=128;for(let i=0;i<256;i++){wb+=hist[i];sb+=i*hist[i];let wf=total-wb;if(!wb||!wf)continue;let v=wb*wf*(sb/wb-(s-sb)/wf)**2;if(v>max){max=v;threshold=i}}threshold=Math.min(220,Math.max(30,threshold));
 let bw=new Uint8Array(total);for(let i=0;i<total;i++)bw[i]=lum[i]<=threshold?1:0;let black=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&bw[y*w+x],ratio=a=>{let u=sum(a)/7;return u>=1.2&&a.every((v,i)=>Math.abs(v-u*(i===2?3:1))<=u*(i===2?1.3:0.75))?u:0};
 function cross(x,y,u){x=Math.round(x);y=Math.round(y);if(!black(x,y))return null;let a=[0,0,0,0,0],j=y;while(j>=0&&black(x,j)){a[2]++;j--}while(j>=0&&!black(x,j)&&a[1]<=u*3){a[1]++;j--}while(j>=0&&black(x,j)&&a[0]<=u*3){a[0]++;j--}let k=y+1;while(k<h&&black(x,k)){a[2]++;k++}let center=k-a[2]/2;while(k<h&&!black(x,k)&&a[3]<=u*3){a[3]++;k++}while(k<h&&black(x,k)&&a[4]<=u*3){a[4]++;k++}let v=ratio(a);return v&&Math.abs(v-u)<u*.65?{y:center-.5,u:(u+v)/2}:null}
 let candidates=[];for(let y=0;y<h;y+=2){let runs=[],start=0,prev=black(0,y)?1:0;for(let x=1;x<=w;x++){let b=x<w&&black(x,y)?1:0;if(b!==prev||x===w){runs.push({v:prev,n:x-start,end:x});if(runs.length>5)runs.shift();if(runs.length===5&&runs[0].v===1&&runs[4].v===1){let u=ratio(runs.map(r=>r.n));if(u){let cx=runs[2].end-runs[2].n/2-.5,hit=cross(cx,y,u);if(hit){let c=candidates.find(c=>Math.hypot(c.x-cx,c.y-hit.y)<Math.max(c.u,u)*2&&Math.abs(c.u-u)<u);if(c){c.x=(c.x*c.count+cx)/(c.count+1);c.y=(c.y*c.count+hit.y)/(c.count+1);c.u=(c.u*c.count+hit.u)/(c.count+1);c.count++}else candidates.push({x:cx,y:hit.y,u:hit.u,count:1})}}}start=x;prev=b}}}
 candidates=candidates.filter(c=>c.count>=2).sort((a,b)=>b.count-a.count).slice(0,14);let triples=[];
 for(let a of candidates)for(let b of candidates)for(let c of candidates){if(a===b||a===c||b===c)continue;let ux=b.x-a.x,uy=b.y-a.y,vx=c.x-a.x,vy=c.y-a.y,lu=Math.hypot(ux,uy),lv=Math.hypot(vx,vy),dot=Math.abs(ux*vx+uy*vy)/(lu*lv);if(ux*vy-uy*vx<=0||dot>.32||Math.abs(lu-lv)>Math.max(lu,lv)*.28)continue;let u=(a.u+b.u+c.u)/3,est=(lu+lv)/(2*u)+7,ver=Math.round((est-17)/4);if(ver<1||ver>40||Math.max(a.u,b.u,c.u)>Math.min(a.u,b.u,c.u)*1.6)continue;triples.push({a,b,c,ver,cost:dot+Math.abs(lu-lv)/Math.max(lu,lv)-.003*(a.count+b.count+c.count)})}
 triples.sort((a,b)=>a.cost-b.cost);
 for(let {a,b,c,ver} of triples.slice(0,12))for(let v of [ver,ver-1,ver+1]){if(v<1||v>40)continue;let n=17+4*v,ux=(b.x-a.x)/(n-7),uy=(b.y-a.y)/(n-7),vx=(c.x-a.x)/(n-7),vy=(c.y-a.y)/(n-7);for(let offset of [0,-.15,.15]){let mat=Array.from({length:n},(_,r)=>Array.from({length:n},(_,col)=>{let i=col-3+offset,j=r-3+offset;let x=a.x+i*ux+j*vx,y=a.y+i*uy+j*vy;return Boolean(black(Math.round(x),Math.round(y)))}));let out;try{out=decodeQRMatrixV5(mat)}catch{}if(out&&/^TSWQ[12]:/.test(out))return out}}
 return null
}
