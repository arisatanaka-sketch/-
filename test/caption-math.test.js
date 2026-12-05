import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCaptionCtc,captionBoxes,captionContexts,chooseCaptionReading,latinTextBounds} from '../public/caption-math.js';
test('CTC removes consecutive repeats and preserves repeated characters after blanks',()=>{
  const labels=[1,1,0,1,2,2,0],classes=3,data=new Float32Array(labels.length*classes);
  labels.forEach((c,t)=>data[t*classes+c]=.95);
  const result=decodeCaptionCtc(data,[1,labels.length,classes],['A','い']);
  assert.equal(result.text,'AAい');assert.equal(result.tokens.length,3);assert.ok(result.confidence>94);
  assert.equal(decodeCaptionCtc(new Float32Array([1,0,0,1,0,0]),[1,2,3],['A','い']).text,'');
});
test('DB detector joins title fragments but keeps separate panels and stacked lines',()=>{
  const width=200,height=100,map=new Float32Array(width*height);
  function ink(x,y,w,h){for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)map[yy*width+xx]=.95;}
  ink(10,10,45,8);ink(60,10,30,8); // a title, split into two adjacent words
  ink(10,50,45,8);ink(135,50,45,8); // independent name cards
  ink(10,75,45,8); // another line in the left card
  const boxes=captionBoxes(map,width,height,400,200);
  assert.equal(boxes.length,4);assert.ok(boxes[0].width>=160);
  assert.ok(boxes.every(b=>b.x>=0&&b.y>=0&&b.x+b.width<=400&&b.y+b.height<=200));
  assert.equal(captionBoxes(new Float32Array(100),10,10,100,100).length,0);
});
test('context crops stay in frame and do not expand into a neighboring line',()=>{
  const box={x:30,y:30,width:80,height:20},next={x:30,y:55,width:80,height:20};
  const crops=captionContexts(box,140,90,[next]);
  assert.equal(crops.length,4);assert.deepEqual(crops[0],box);
  assert.ok(crops.every(c=>c.x>=0&&c.y>=0&&c.x+c.width<=140&&c.y+c.height<=52));
  assert.equal(captionContexts({x:0,y:0,width:140,height:90},140,90).length,1);
});
test('candidate comparison preserves actual character differences and ignores whitespace only',()=>{
  const candidates=[{text:'カ ナ',confidence:98},{text:'カナ',confidence:99},{text:'ガナ',confidence:97}];
  const result=chooseCaptionReading(candidates);
  assert.equal(result.text,'カナ');assert.equal(result.disputed,true);assert.equal(result.alternative,'ガナ');
  assert.equal(chooseCaptionReading(candidates.slice(0,2)).disputed,false);
});
test('separates multiple tall emblem strokes while preserving the Latin word and its dot',()=>{
  const width=210,height=70,data=new Uint8ClampedArray(width*height*4).fill(255);
  const rect=(x,y,w,h)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const i=(yy*width+xx)*4;data[i]=data[i+1]=data[i+2]=0;}};
  rect(3,5,8,35);rect(16,4,8,57);rect(30,5,8,35);
  for(let x=65;x<195;x+=17)rect(x,24,10,24);
  rect(57,44,3,3);
  const b=latinTextBounds({data,width,height});
  assert.ok(b?.removedGraphics);assert.ok(b.clippedLeft);assert.ok(b.x>38);assert.ok(b.x<=57);assert.ok(b.x+b.width>=194);
  // An ordinary capital at the beginning of a word must not be removed.
  const plain=new Uint8ClampedArray(150*50*4).fill(255);
  for(let y=8;y<38;y++)for(let x=4;x<14;x++)plain.set([0,0,0,255],(y*150+x)*4);
  for(let start=24;start<140;start+=20)for(let y=18;y<38;y++)for(let x=start;x<start+10;x++)plain.set([0,0,0,255],(y*150+x)*4);
  const ordinary=latinTextBounds({data:plain,width:150,height:50});
  assert.ok(!ordinary||ordinary.x<=4);assert.ok(!ordinary?.removedGraphics);
});
test('does not remove tall punctuation that encloses a word on both sides',()=>{
  const width=180,height=65,data=new Uint8ClampedArray(width*height*4).fill(255);
  const rect=(x,y,w,h)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)data.set([0,0,0,255],(yy*width+xx)*4);};
  rect(4,4,4,50);rect(168,4,4,50);
  for(let x=25;x<150;x+=20)rect(x,20,10,23);
  assert.equal(latinTextBounds({data,width,height}),null);
});
