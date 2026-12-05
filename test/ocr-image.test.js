import test from 'node:test';
import assert from 'node:assert/strict';
import {isTelopInk,findSubtitleBand} from '../public/ocr-image.js';
test('keeps the chosen telop color and rejects outlines or green backgrounds',()=>{
  assert.equal(isTelopInk(245,220,40,'yellow'),true);
  assert.equal(isTelopInk(30,115,35,'yellow'),false);
  assert.equal(isTelopInk(20,20,20,'yellow'),false);
  assert.equal(isTelopInk(250,205,90,'gold'),true);
  assert.equal(isTelopInk(150,110,60,'gold'),false);
  assert.equal(isTelopInk(240,20,45,'red'),true);
  assert.equal(isTelopInk(180,160,150,'red'),false);
  assert.equal(isTelopInk(235,235,230,'white'),true);
  assert.equal(isTelopInk(245,215,25,'white'),false);
});
test('finds a wide subtitle band instead of a large bright object or narrow logo',()=>{
  const width=160,height=100,data=new Uint8ClampedArray(width*height*4);
  const rect=(x,y,w,h)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const p=(yy*width+xx)*4;data[p]=data[p+1]=data[p+2]=245;data[p+3]=255;}};
  rect(8,1,45,48);
  for(let x=65;x<95;x+=6)rect(x,50,2,8);
  for(let x=12;x<145;x+=9){rect(x,75,2,11);rect(x,75,6,2);rect(x,84,6,2);}
  const band=findSubtitleBand({data,width,height});
  assert.ok(band);assert.ok(band.y>65);assert.ok(band.width>120);assert.ok(band.height<30);
});
test('does not invent a text region on a blank frame',()=>{
  assert.equal(findSubtitleBand({data:new Uint8ClampedArray(80*60*4),width:80,height:60}),null);
});

test('extracts blue and pale yellow interiors while rejecting white outlines',()=>{
  for(const [r,g,b] of [[0,80,255],[255,240,192]])assert.equal(isTelopInk(r,g,b,'fill'),true);
  assert.equal(isTelopInk(255,255,255,'fill'),false);
  assert.equal(isTelopInk(95,95,95,'fill'),false);
  assert.equal(isTelopInk(0,80,255,'blue'),true);
  assert.equal(isTelopInk(255,224,64,'blue'),false);
});
test('keeps a white glyph interior with its colored border and excludes a distant white panel',()=>{
  const width=200,height=100,data=new Uint8ClampedArray(width*height*4);
  const rect=(x,y,w,h,color)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const i=(yy*width+xx)*4;data.set([...color,255],i);}};
  rect(0,0,150,30,[245,245,245]);
  for(let x=20;x<180;x+=20){rect(x,68,12,20,[0,80,255]);rect(x+2,70,8,16,[255,255,255]);}
  const band=findSubtitleBand({data,width,height});
  assert.ok(band);assert.ok(band.y>60);assert.ok(band.y<=68);assert.ok(band.y+band.height>=88);assert.ok(band.width>=150);
});
