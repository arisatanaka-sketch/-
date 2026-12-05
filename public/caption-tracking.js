const compactCaption=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
export function rectOverlap(a,b) {
  const intersection=Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
  return intersection/Math.max(1e-9,a.width*a.height+b.width*b.height-intersection);
}
export function createFrameFingerprint({data,width,height}) {
  const pixels=new Uint8Array(width*height);
  for(let p=0;p<pixels.length;p++)pixels[p]=Math.round(data[p*4]*.299+data[p*4+1]*.587+data[p*4+2]*.114);
  return {pixels,width,height};
}
export function classifyCaptionAppearance({data,width,height},text,confidence) {
  const size=width*height,white=new Uint8Array(size),color=new Uint8Array(size),strongColor=new Uint8Array(size),bright=new Uint8Array(size),border=[];let darkPixels=0,whitePixels=0;
  for(let p=0;p<size;p++){
    const i=p*4,r=data[i],g=data[i+1],b=data[i+2],high=Math.max(r,g,b),low=Math.min(r,g,b);
    white[p]=Number(low>=195&&high-low<65);color[p]=Number(high>145&&high-low>70);strongColor[p]=Number(high>210&&high-low>70);bright[p]=Number(high>210&&low>105&&(r+g+b)/3>170);
    if(high<90)darkPixels++;if(white[p])whitePixels++;
    const x=p%width,y=Math.floor(p/width);if(!x||!y||x===width-1||y===height-1)border.push((r+g+b)/(3*255));
  }
  function interior(mask){
    const seen=new Uint8Array(size),queue=new Int32Array(size);let head=0,tail=0,total=0;
    const add=p=>{if(mask[p]&&!seen[p]){seen[p]=1;queue[tail++]=p;}};
    for(let x=0;x<width;x++){add(x);add((height-1)*width+x);}for(let y=0;y<height;y++){add(y*width);add(y*width+width-1);}
    while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);if(x)add(p-1);if(x+1<width)add(p+1);if(y)add(p-width);if(y+1<height)add(p+width);}
    for(let p=0;p<size;p++)if(mask[p]&&!seen[p])total++;return total/Math.max(1,size);
  }
  const mean=border.reduce((a,b)=>a+b,0)/Math.max(1,border.length),deviation=Math.sqrt(border.reduce((s,v)=>s+(v-mean)**2,0)/Math.max(1,border.length));
  const whiteInk=interior(white),brightInk=interior(bright),colorInk=Math.max(interior(color),interior(strongColor)),shortNoise=Array.from(compactCaption(text)).length<=1&&confidence<90;
  const plainColorOnWhite=mean>.85&&deviation<.08&&darkPixels/Math.max(1,size)<.015;
  const neutralLatin=colorInk<=.015&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
  const plainNeutralPanel=colorInk<=.015&&whitePixels/Math.max(1,size)>.5&&border.filter(v=>v>.85).length/Math.max(1,border.length)>.6;
  const caption=!shortNoise&&!plainColorOnWhite&&!neutralLatin&&!plainNeutralPanel&&((brightInk>.035&&colorInk>.015)||(whiteInk>.05&&deviation>.07));
  return {kind:caption?'caption':'other',reason:caption?'':'画像・ロゴ・単独の数字などの候補'};
}
export function promoteCaptionNeighbors(observations) {
  const strong=observations.filter(o=>o.kind==='caption');if(strong.length<3)return observations;
  for(const o of observations){
    if(o.kind!=='other'||o.confidence<90||compactCaption(o.raw).length<3)continue;
    if(strong.some(s=>{
      const overlap=Math.min(o.rect.x+o.rect.width,s.rect.x+s.rect.width)-Math.max(o.rect.x,s.rect.x);
      const gap=Math.max(0,o.rect.y-s.rect.y-s.rect.height,s.rect.y-o.rect.y-o.rect.height);
      return overlap>Math.min(o.rect.width,s.rect.width)*.5&&gap<Math.max(o.rect.height,s.rect.height)*.6;
    })){o.kind='caption';o.reason='';}
  }
  return observations;
}
function editDistance(a,b){
  const aa=Array.from(a),bb=Array.from(b);let previous=Array.from({length:bb.length+1},(_,i)=>i);
  for(let i=1;i<=aa.length;i++){const row=[i];for(let j=1;j<=bb.length;j++)row[j]=Math.min(previous[j]+1,row[j-1]+1,previous[j-1]+Number(aa[i-1]!==bb[j-1]));previous=row;}return previous[bb.length];
}
function compatibleNumbers(a,b){return JSON.stringify(compactCaption(a).match(/\d+(?:[.,]\d+)*/g)||[])===JSON.stringify(compactCaption(b).match(/\d+(?:[.,]\d+)*/g)||[]);}
function similarReading(a,b){
  a=compactCaption(a);b=compactCaption(b);const length=Math.max(a.length,b.length);
  return length>=4&&Math.min(a.length,b.length)>=length*.8&&compatibleNumbers(a,b)&&editDistance(a,b)<=Math.min(2,Math.max(1,Math.floor(length*.12)));
}
// Compare at the same video coordinates, not stretched per-word thumbnails.
// This tolerates a detector's slightly different box and keeps localized glyph
// changes from being lost in a whole-frame similarity score.
export function sameCaptionVisual(a,b,rect,strict=false) {
  if(!a||!b||a.width!==b.width||a.height!==b.height)return false;
  const x0=Math.max(1,Math.floor(rect.x*a.width)-1),y0=Math.max(1,Math.floor(rect.y*a.height)-1),x1=Math.min(a.width-1,Math.ceil((rect.x+rect.width)*a.width)+1),y1=Math.min(a.height-1,Math.ceil((rect.y+rect.height)*a.height)+1);
  if(x1<=x0||y1<=y0)return false;
  for(const [dx,dy]of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){
    let sum=0,weight=0;const tiles=new Map();
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const xx=x+dx,yy=y+dy;if(xx<1||xx>=b.width-1||yy<1||yy>=b.height-1)continue;
      const p=y*a.width+x,q=yy*b.width+xx,edge=Math.abs(a.pixels[p-1]-a.pixels[p+1])+Math.abs(a.pixels[p-a.width]-a.pixels[p+a.width]);
      const w=1+edge/64,d=Math.abs(a.pixels[p]-b.pixels[q])/255,key=`${Math.floor((x-x0)/4)},${Math.floor((y-y0)/4)}`,tile=tiles.get(key)||[0,0];
      sum+=d*w;weight+=w;tile[0]+=d*w;tile[1]+=w;tiles.set(key,tile);
    }
    const worst=Math.max(...Array.from(tiles.values(),v=>v[0]/Math.max(1,v[1])));
    if(sum/Math.max(1,weight)<(strict?.012:.035)&&worst<(strict?.05:.11))return true;
  }
  return false;
}
function matchesReading(row,observation,frame) {
  if(!compatibleNumbers(row.raw,observation.raw))return false;
  if(compactCaption(row.raw)===compactCaption(observation.raw))return true;
  return (similarReading(row.raw,observation.raw)&&sameCaptionVisual(row.visual,frame,row.rect))||sameCaptionVisual(row.visual,frame,row.rect,true);
}
export function reconcileCaptionFrame({rows,active,observations,frame,time,end,scope,manual=false,blocked=[],makeId}) {
  const next=[],used=new Set();
  const blockedRect=rect=>blocked.some(b=>rectOverlap(rect,b)>0);
  for(const observation of observations){
    if(blockedRect(observation.rect))continue;
    if(next.some(r=>compactCaption(r.raw)===compactCaption(observation.raw)&&rectOverlap(r.rect,observation.rect)>.6))continue;
    let match=!manual&&active.find(r=>!used.has(r.id)&&r.scope===scope&&rectOverlap(r.rect,observation.rect)>.35&&matchesReading(r,observation,frame));
    if(manual)match=rows.find(r=>r.scope===scope&&rectOverlap(r.rect,observation.rect)>.6&&(
      Math.abs(r.time-time)<.05||(time>=r.time&&time<r.end&&matchesReading(r,observation,frame))
    ));
    if(match){
      used.add(match.id);match.end=manual?Math.max(match.end,end):end;match.lastSeen=time;match.missed=0;match.samples=(match.samples||1)+1;
      const changed=compactCaption(match.raw)!==compactCaption(observation.raw),wasDisputed=match.disputed,wasCaption=match.kind==='caption',wasForced=match.forcedInclude,wasAlternative=match.alternative;
      if(!match.confirmed&&!match.userEdited){
        const longer=compactCaption(observation.raw).length>compactCaption(match.raw).length&&observation.confidence>=match.confidence-3;
        if(manual||observation.confidence>match.confidence||longer){
          const previous=match.raw;Object.assign(match,observation);if(changed)match.alternative=[previous,match.alternative].filter(Boolean).join('\n');
        }else if(changed)match.alternative=[match.alternative,observation.raw].filter(Boolean).join('\n');
        match.disputed=wasDisputed||match.disputed||observation.disputed||changed;
        match.alternative=Array.from(new Set([wasAlternative,match.alternative].filter(Boolean).join('\n').split('\n').filter(Boolean))).slice(0,8).join('\n');
      }
      if(wasCaption||observation.kind==='caption')match.kind='caption';match.forcedInclude=wasForced||observation.forcedInclude;match.visual=frame;next.push(match);
    }else{
      const row={...observation,id:makeId(),time,end,lastSeen:time,scope,visual:frame,missed:0,samples:1,ignored:[],confirmed:false};rows.push(row);next.push(row);used.add(row.id);
    }
  }
  if(!manual)for(const row of active){
    if(used.has(row.id)||row.scope!==scope||blockedRect(row.rect))continue;
    if(observations.some(o=>rectOverlap(o.rect,row.rect)>.35))continue;
    if(sameCaptionVisual(row.visual,frame,row.rect)){row.end=end;row.missed=(row.missed||0)+1;next.push(row);}
  }
  rows.sort((a,b)=>a.time-b.time);return next;
}
