// Decode CTC without word substitutions: repeated labels separated by a blank
// are different characters and must survive (e.g. letter pairs and numbers).
export function decodeCaptionCtc(data,dims,dictionary) {
  const steps=dims[1],classes=dims[2],tokens=[];let previous=-1;
  for(let t=0;t<steps;t++){
    let best=0;const offset=t*classes;
    for(let c=1;c<classes;c++)if(data[offset+c]>data[offset+best])best=c;
    if(best!==0&&best!==previous){const text=dictionary[best-1];if(text!==undefined)tokens.push({text,confidence:data[offset+best]});}
    previous=best;
  }
  return {text:tokens.map(t=>t.text).join(''),confidence:tokens.length?100*tokens.reduce((s,t)=>s+t.confidence,0)/tokens.length:0,tokens};
}

// DBNet's probability map already joins strokes into words/lines. Horizontal
// captions need connected components and rectangular expansion, not a color
// heuristic. Keep independent name cards on separate lines.
export function captionBoxes(probabilities,width,height,targetWidth,targetHeight) {
  const seen=new Uint8Array(width*height),queue=new Int32Array(seen.length),boxes=[];
  for(let p=0;p<seen.length;p++){
    if(seen[p]||probabilities[p]<.3)continue;
    let head=0,tail=1,left=width,right=0,top=height,bottom=0,sum=0;queue[0]=p;seen[p]=1;
    while(head<tail){
      const at=queue[head++],x=at%width,y=Math.floor(at/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);sum+=probabilities[at];
      for(const next of [x?at-1:-1,x+1<width?at+1:-1,y?at-width:-1,y+1<height?at+width:-1])if(next>=0&&!seen[next]&&probabilities[next]>=.3){seen[next]=1;queue[tail++]=next;}
    }
    const w=right-left+1,h=bottom-top+1;
    if(w<5||h<3||sum/tail<.55)continue;
    const pad=tail*1.5/(2*(w+h));
    boxes.push({x:Math.max(0,(left-pad)*targetWidth/width),y:Math.max(0,(top-pad)*targetHeight/height),right:Math.min(targetWidth,(right+1+pad)*targetWidth/width),bottom:Math.min(targetHeight,(bottom+1+pad)*targetHeight/height)});
  }
  // Join a title split around a large gap; don't join stacked credits or panels.
  boxes.sort((a,b)=>a.x-b.x);
  const merged=[];
  for(const box of boxes){
    const match=merged.find(a=>{
      const overlap=Math.max(0,Math.min(a.bottom,box.bottom)-Math.max(a.y,box.y));
      return overlap>Math.min(a.bottom-a.y,box.bottom-box.y)*.6&&Math.max(0,box.x-a.right,a.x-box.right)<Math.max(a.bottom-a.y,box.bottom-box.y)*.7;
    });
    if(match){match.x=Math.min(match.x,box.x);match.y=Math.min(match.y,box.y);match.right=Math.max(match.right,box.right);match.bottom=Math.max(match.bottom,box.bottom);}else merged.push({...box});
  }
  return merged.map(b=>{
    const pad=(b.bottom-b.y)*.15,x=Math.max(0,Math.floor(b.x-pad)),y=Math.max(0,Math.floor(b.y-pad));
    return {x,y,width:Math.min(targetWidth,Math.ceil(b.right+pad))-x,height:Math.min(targetHeight,Math.ceil(b.bottom+pad))-y};
  }).filter(b=>b.width>=8&&b.height>=5).sort((a,b)=>Math.abs(a.y-b.y)<Math.min(a.height,b.height)*.4?a.x-b.x:a.y-b.y);
}

// Context is a recognition input, not a change to the visible text. Stop at
// neighboring lines so extra padding cannot pull a different name into a crop.
export function captionContexts(box,width,height,neighbors=[],clip={}) {
  let left=clip.left??0,top=0,right=clip.right??width,bottom=height;
  for(const n of neighbors){
    if(n===box)continue;
    const overlapX=Math.min(box.x+box.width,n.x+n.width)-Math.max(box.x,n.x);
    const overlapY=Math.min(box.y+box.height,n.y+n.height)-Math.max(box.y,n.y);
    if(overlapX>Math.min(box.width,n.width)*.2){
      if(n.y>=box.y+box.height*.5)bottom=Math.min(bottom,Math.max(box.y+box.height,(box.y+box.height+n.y)/2));
      if(n.y+n.height<=box.y+box.height*.5)top=Math.max(top,Math.min(box.y,(n.y+n.height+box.y)/2));
    }
    if(overlapY>Math.min(box.height,n.height)*.5){
      if(n.x>=box.x+box.width*.5)right=Math.min(right,Math.max(box.x+box.width,(box.x+box.width+n.x)/2));
      if(n.x+n.width<=box.x+box.width*.5)left=Math.max(left,Math.min(box.x,(n.x+n.width+box.x)/2));
    }
  }
  const seen=new Set();
  return [0,.12,.25,.4].map(margin=>{
    const p=Math.round(box.height*margin),x=Math.max(Math.ceil(left),box.x-p),y=Math.max(Math.ceil(top),box.y-p);
    return {x,y,width:Math.min(Math.floor(right),box.x+box.width+p)-x,height:Math.min(Math.floor(bottom),box.y+box.height+p)-y};
  }).filter(b=>{const key=JSON.stringify(b);if(b.width<1||b.height<1||seen.has(key))return false;seen.add(key);return true;});
}

export function chooseCaptionReading(candidates) {
  const compact=text=>text.normalize('NFKC').replace(/\s/g,'');
  const viable=candidates.filter(c=>c.text.trim()&&Number.isFinite(c.confidence));
  if(!viable.length)return {text:'',confidence:0,disputed:false,alternative:''};
  const best=viable.reduce((a,b)=>b.confidence>a.confidence?b:a),seen=new Set([compact(best.text)]),others=[];
  for(const c of [...viable].sort((a,b)=>b.confidence-a.confidence)){
    const key=compact(c.text);
    if(c.confidence<Math.max(90,best.confidence-3)||seen.has(key)||key.length<compact(best.text).length*.8)continue;
    seen.add(key);others.push(c.text);
  }
  return {...best,disputed:others.length>0,alternative:others.join('\n')};
}

// A tall emblem next to a regular Latin word is not another letter. Use the
// median glyph height and preserve nearby punctuation; never strip a prefix
// based on the recognized word or a known logo name.
export function latinTextBounds({data,width,height}) {
  const gray=new Uint8Array(width*height),hist=new Uint32Array(256),border=[];
  for(let p=0;p<gray.length;p++){
    const i=p*4,v=Math.round(data[i]*.299+data[i+1]*.587+data[i+2]*.114);gray[p]=v;hist[v]++;
    const x=p%width,y=Math.floor(p/width);if(!x||!y||x===width-1||y===height-1)border.push(v);
  }
  border.sort((a,b)=>a-b);const light=border[Math.floor(border.length/2)]>=128;
  let total=0;for(let v=0;v<256;v++)total+=v*hist[v];
  let weight=0,sum=0,bestVariance=-1,threshold=127;
  for(let v=0;v<255;v++){
    weight+=hist[v];sum+=v*hist[v];if(!weight||weight===gray.length)continue;
    const difference=sum/weight-(total-sum)/(gray.length-weight),variance=weight*(gray.length-weight)*difference*difference;
    if(variance>bestVariance){bestVariance=variance;threshold=v;}
  }
  const seen=new Uint8Array(gray.length),queue=new Int32Array(gray.length),components=[];
  const ink=p=>light?gray[p]<=threshold:gray[p]>threshold;
  for(let start=0;start<gray.length;start++){
    if(seen[start]||!ink(start))continue;
    let head=0,tail=1,x0=width,y0=height,x1=0,y1=0;queue[0]=start;seen[start]=1;
    while(head<tail){
      const p=queue[head++],x=p%width,y=Math.floor(p/width);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const xx=x+dx,yy=y+dy,n=yy*width+xx;
        if(xx>=0&&xx<width&&yy>=0&&yy<height&&!seen[n]&&ink(n)){seen[n]=1;queue[tail++]=n;}
      }
    }
    if(tail>=3)components.push({x:x0,y:y0,width:x1-x0+1,height:y1-y0+1,area:tail});
  }
  const glyphs=components.filter(c=>c.height>=Math.max(5,height*.1));if(glyphs.length<5)return null;
  const heights=glyphs.map(c=>c.height).sort((a,b)=>a-b),median=heights[Math.floor(heights.length/2)];
  const letters=glyphs.filter(c=>c.height>=median*.55&&c.height<=median*1.4);
  const graphics=glyphs.filter(c=>c.height>median*1.4);
  if(letters.length<4)return null;
  if(graphics.length&&(graphics.length<2||!graphics.some(g=>g.height>=median*1.8)))return null;
  let x=Math.min(...letters.map(c=>c.x)),y=Math.min(...letters.map(c=>c.y)),right=Math.max(...letters.map(c=>c.x+c.width)),bottom=Math.max(...letters.map(c=>c.y+c.height));
  // Reject ambiguous layouts: the removed shape must be beside the word.
  if(graphics.some(g=>g.x+g.width>x+median*.25&&g.x<right-median*.25))return null;
  if(graphics.some(g=>g.x<x)&&graphics.some(g=>g.x>=right))return null;
  for(const c of components)if(c.height<median*.55&&c.x+c.width>=x-median*.5&&c.x<=right+median*.5&&c.y>=y&&c.y+c.height<=bottom){x=Math.min(x,c.x);right=Math.max(right,c.x+c.width);}
  const clippedLeft=graphics.some(g=>g.x<x),clippedRight=graphics.some(g=>g.x>=right);
  x=Math.max(0,x-3);y=Math.max(0,y-3);right=Math.min(width,right+3);bottom=Math.min(height,bottom+3);
  return {x,y,width:right-x,height:bottom-y,clippedLeft,clippedRight,removedGraphics:graphics.length>0};
}
