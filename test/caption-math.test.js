import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCaptionCtc,captionBoxes} from '../public/caption-math.js';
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
