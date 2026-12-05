export function isTelopInk(r,g,b,mode) {
  if(mode==='fill')return (b>130&&b>r*1.5&&b>g*1.15)||(r>155&&g>85&&b<235&&r>g*.88&&g>b*1.08);
  if(mode==='blue')return b>130&&b>r*1.5&&b>g*1.15;
  if(mode==='white')return Math.min(r,g,b)>165 && Math.max(r,g,b)-Math.min(r,g,b)<65;
  if(mode==='yellow')return r>155 && g>85 && b<165 && r>g*.88 && g>b*1.15;
  if(mode==='gold')return r>180 && g>130 && b<180 && r>g*.85 && g>b*1.15;
  if(mode==='red')return r>130 && r>g*1.5 && r>b*1.35;
  return false;
}

// Locate a horizontal band of caption-sized bright strokes, ignoring large
// solid objects such as shirts, laptops and light backgrounds.
export function findSubtitleBand(input) {
  return findInkBand(input,true)||findInkBand(input,false);
}
function findInkBand({data,width,height},colorOnly) {
  const mask=new Uint8Array(width*height),visited=new Uint8Array(mask.length),kept=new Uint8Array(mask.length);
  for(let p=0;p<mask.length;p++){
    const i=p*4,r=data[i],g=data[i+1],b=data[i+2];
    mask[p]=Number(colorOnly ? ((b>170&&b>r*1.7&&b>g*1.25)||(r>210&&g>100&&b<130)||(g>180&&g>r*1.3&&g>b*1.3)||(r>200&&r>g*2&&r>b*1.7)) : Math.min(r,g,b)>200&&Math.max(r,g,b)-Math.min(r,g,b)<55);
  }
  if(colorOnly){
    // White interiors and colored borders belong to the same glyph. Include
    // nearby white strokes without admitting an entire white laptop or logo.
    const stride=width+1,sums=new Uint32Array(stride*(height+1));
    for(let y=0;y<height;y++){let row=0;for(let x=0;x<width;x++){row+=mask[y*width+x];sums[(y+1)*stride+x+1]=sums[y*stride+x+1]+row;}}
    const radius=Math.max(3,Math.round(height*.035));
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const p=y*width+x,i=p*4;
      if(mask[p]||Math.min(data[i],data[i+1],data[i+2])<200||Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>55)continue;
      const l=Math.max(0,x-radius),r=Math.min(width,x+radius+1),t=Math.max(0,y-radius),b=Math.min(height,y+radius+1);
      if(sums[b*stride+r]-sums[t*stride+r]-sums[b*stride+l]+sums[t*stride+l]>0)mask[p]=1;
    }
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
    if(tail<4||w<2||h<Math.max(3,height*.015)||h>height*.32||w/h>18)continue;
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
    if(h<Math.max(5,height*.025)||span<width*.18||h>height*.5||ink<width*.08)continue;
    const score=ink*(span/width)**2*(.8+.4*bottom/height);
    if(score>bestScore){
      const pad=Math.max(4,Math.round(h*.08));
      const x=Math.max(0,left-pad),y=Math.max(0,top-pad);
      best={x,y,width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-y};bestScore=score;
    }
  }
  return best;
}

export function prepareTelopCanvas(source,mode='original',singleLine=false) {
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
  if(singleLine&&maxY>=minY){
    const rows=new Uint32Array(source.height);let peak=0;
    for(let y=0;y<source.height;y++){for(let x=0;x<source.width;x++)if(pixels.data[(y*source.width+x)*4]===0)rows[y]++;peak=Math.max(peak,rows[y]);}
    let start=-1,last=-1,best=null,bestInk=0,ink=0;
    const gap=Math.max(2,Math.round(source.height*.02));
    for(let y=0;y<=source.height+gap;y++){
      if(y<source.height&&rows[y]>=Math.max(3,peak*.08)){if(start<0){start=y;ink=0;}last=y;ink+=rows[y];}
      if(start>=0&&y-last>gap){if(ink>bestInk){best=[start,last];bestInk=ink;}start=-1;}
    }
    if(best){minY=best[0];maxY=best[1];}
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

// Undo a modest right lean without changing the recognized characters.
export function straightenTelopCanvas(source,shear=.22) {
  const output=document.createElement('canvas');output.width=source.width+Math.ceil(source.height*shear);output.height=source.height;
  const ctx=output.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,output.width,output.height);
  ctx.transform(1,0,shear,1,0,0);ctx.drawImage(source,0,0);return output;
}
