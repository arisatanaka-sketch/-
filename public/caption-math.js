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
