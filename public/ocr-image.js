export function isTelopInk(r,g,b,mode) {
  if(mode==='white')return Math.min(r,g,b)>165 && Math.max(r,g,b)-Math.min(r,g,b)<65;
  if(mode==='yellow')return r>155 && g>85 && b<165 && r>g*.88 && g>b*1.15;
  if(mode==='gold')return r>180 && g>130 && b<180 && r>g*.85 && g>b*1.15;
  if(mode==='red')return r>130 && r>g*1.5 && r>b*1.35;
  return false;
}

// Locate a horizontal band of caption-sized bright strokes, ignoring large
// solid objects such as shirts, laptops and light backgrounds.
export function findSubtitleBand({data,width,height}) {
  const mask=new Uint8Array(width*height),visited=new Uint8Array(mask.length),kept=new Uint8Array(mask.length);
  for(let p=0;p<mask.length;p++){
    const i=p*4,r=data[i],g=data[i+1],b=data[i+2];
    mask[p]=Number((Math.min(r,g,b)>200&&Math.max(r,g,b)-Math.min(r,g,b)<55)||isTelopInk(r,g,b,'gold'));
  }
  const stack=new Int32Array(mask.length);
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||visited[start])continue;
    let head=0,tail=1,minX=width,maxX=-1,minY=height,maxY=-1;stack[0]=start;visited[start]=1;
    while(head<tail){
      const p=stack[head++],x=p%width,y=Math.floor(p/width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      for(const n of [x>0?p-1:-1,x+1<width?p+1:-1,y>0?p-width:-1,y+1<height?p+width:-1]){
        if(n>=0&&mask[n]&&!visited[n]){visited[n]=1;stack[tail++]=n;}
      }
    }
    const w=maxX-minX+1,h=maxY-minY+1;
    if(tail<4||w<2||h<Math.max(3,height*.015)||h>height*.42||w/h>18)continue;
    if(tail/(w*h)>.88&&w>width*.12)continue;
    for(let i=0;i<tail;i++)kept[stack[i]]=1;
  }
  const counts=new Uint32Array(height);
  for(let p=0;p<kept.length;p++)if(kept[p])counts[Math.floor(p/width)]++;
  const threshold=Math.max(3,Math.round(width*.008)),gap=Math.max(2,Math.round(height*.015));
  const groups=[];let begin=-1,last=-1;
  for(let y=0;y<height;y++){
    if(counts[y]>=threshold){if(begin<0)begin=y;last=y;}
    if(begin>=0&&(y-last>gap||y===height-1)){groups.push([begin,last]);begin=-1;}
  }
  let best=null,bestScore=0;
  for(const [top,bottom] of groups){
    let left=width,right=-1,ink=0;
    for(let y=top;y<=bottom;y++)for(let x=0;x<width;x++)if(kept[y*width+x]){left=Math.min(left,x);right=Math.max(right,x);ink++;}
    const span=right-left+1,h=bottom-top+1;
    if(span<width*.18||h>height*.5||ink<width*.08)continue;
    const score=ink*(span/width)**2*(.8+.4*bottom/height);
    if(score>bestScore){
      const pad=Math.max(4,Math.round(h*.25));
      const x=Math.max(0,left-pad),y=Math.max(0,top-pad);
      best={x,y,width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-y};bestScore=score;
    }
  }
  return best;
}

export function prepareTelopCanvas(source,mode='original') {
  if(mode==='original')return source;
  const padding=24;
  const output=document.createElement('canvas');output.width=source.width+padding*2;output.height=source.height+padding*2;
  const ctx=output.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,output.width,output.height);ctx.drawImage(source,padding,padding);
  const pixels=ctx.getImageData(padding,padding,source.width,source.height);
  let minX=source.width,minY=source.height,maxX=-1,maxY=-1;
  for(let i=0;i<pixels.data.length;i+=4){
    const ink=isTelopInk(pixels.data[i],pixels.data[i+1],pixels.data[i+2],mode);
    if(ink){const pixel=i/4,x=pixel%source.width,y=Math.floor(pixel/source.width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=ink?0:255;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,padding,padding);
  if(maxX>=minX&&maxY>=minY){
    const width=maxX-minX+1,height=maxY-minY+1;
    const trimmed=document.createElement('canvas');trimmed.width=width+padding*2;trimmed.height=height+padding*2;
    const trimmedCtx=trimmed.getContext('2d');trimmedCtx.fillStyle='#fff';trimmedCtx.fillRect(0,0,trimmed.width,trimmed.height);
    trimmedCtx.drawImage(output,minX+padding,minY+padding,width,height,padding,padding,width,height);
    return trimmed;
  }
  return output;
}
