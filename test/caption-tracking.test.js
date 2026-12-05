import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileCaptionFrame,classifyCaptionAppearance,createFrameFingerprint} from '../public/caption-tracking.js';
const rect={x:.2,y:.2,width:.55,height:.6};
function frame(blank=false){const width=80,height=32,pixels=new Uint8Array(width*height).fill(240);if(!blank)for(let y=9;y<24;y++)for(let x=20;x<56;x++)if(x%7<3)pixels[y*width+x]=15;return {width,height,pixels};}
function observation(raw='642pt',confidence=100,position=rect){return {raw,text:raw,confidence,rect:position,kind:'caption',image:'original',alternative:'',disputed:false};}
function harness(){const rows=[];let active=[],counter=0;return {rows,step(time,observations,picture=frame(),options={}){active=reconcileCaptionFrame({rows,active,observations,frame:picture,time,end:time+1,scope:'crop',makeId:()=>String(++counter),...options});return active;}};}
test('merges OCR spelling jitter and bridges missed detections only while the image remains',()=>{
  const h=harness();h.step(0,[observation()]);h.step(1,[observation()]);h.step(2,[]);h.step(3,[observation('642p',91)]);
  assert.equal(h.rows.length,1);assert.equal(h.rows[0].raw,'642pt');assert.equal(h.rows[0].time,0);assert.equal(h.rows[0].end,4);assert.equal(h.rows[0].samples,3);assert.match(h.rows[0].alternative,/642p/);h.step(4,[]);h.step(5,[]);h.step(6,[observation()]);assert.equal(h.rows.length,1);assert.equal(h.rows[0].end,7);
});
test('a blank frame ends a caption; the same caption reappearing is another occurrence',()=>{
  const h=harness();h.step(0,[observation()]);h.step(1,[],frame(true));h.step(2,[observation()]);
  assert.equal(h.rows.length,2);assert.equal(h.rows[0].end,1);assert.equal(h.rows[1].time,2);
});
test('never merges different numbers even when the image descriptor happens to match',()=>{
  const h=harness();h.step(0,[observation()]);const active=h.step(1,[observation('643pt')]);
  assert.equal(h.rows.length,2);assert.equal(h.rows[0].end,1);assert.equal(active.length,1);assert.equal(active[0].raw,'643pt');
});
test('deduplicates an overlapping box but preserves equal text at independent positions',()=>{
  const h=harness(),left={x:.05,y:.2,width:.3,height:.2},right={x:.6,y:.2,width:.3,height:.2};
  h.step(0,[observation('予想',99,left),observation('予想',99,{...left,x:.055}),observation('予想',99,right)]);
  assert.equal(h.rows.length,2);h.step(1,[observation('予想',99,left),observation('予想',99,right)]);assert.equal(h.rows.length,2);
});
test('preserves human edits and stops active tracks inside an excluded rectangle',()=>{
  const h=harness();h.step(0,[observation()]);h.rows[0].text='確認した文字';h.rows[0].userEdited=true;h.rows[0].confirmed=true;
  h.step(1,[observation('642p',91)]);assert.equal(h.rows[0].text,'確認した文字');assert.equal(h.rows[0].confirmed,true);
  h.step(2,[observation()],frame(),{blocked:[rect]});assert.equal(h.rows[0].end,2);
});
function picture(background,draw){const width=100,height=40,data=new Uint8ClampedArray(width*height*4);for(let p=0;p<width*height;p++)data.set([...background,255],p*4);const paint=(x,y,w,h,rgb)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)data.set([...rgb,255],(yy*width+xx)*4);};draw(paint);return {data,width,height};}
test('keeps colored outlined captions and separates plain panel text and low-confidence fragments',()=>{
  const caption=picture([90,90,90],paint=>{for(let x=10;x<90;x+=20){paint(x,5,15,30,[0,0,0]);paint(x+2,7,11,26,[255,255,255]);paint(x+4,9,7,22,[0,80,255]);}});
  assert.equal(classifyCaptionAppearance(caption,'説明のテロップ',99).kind,'caption');
  for(const ink of [[0,0,0],[0,70,230]]){const panel=picture([255,255,255],paint=>{for(let x=10;x<90;x+=20)paint(x,9,10,22,ink);});assert.equal(classifyCaptionAppearance(panel,'画面内の文字',100).kind,'other');}
  const hollowBlue=picture([255,255,255],paint=>{paint(10,6,80,28,[0,60,220]);paint(20,12,60,16,[255,255,255]);});
  assert.equal(classifyCaptionAppearance(hollowBlue,'画面内のロゴ',100).kind,'other');
  const badge=picture([200,160,80],paint=>{for(let x=10;x<90;x+=20)paint(x,9,10,22,[255,255,255]);});assert.equal(classifyCaptionAppearance(badge,'案内のラベル',100).kind,'other');
  assert.equal(classifyCaptionAppearance(caption,'ル',54).kind,'other');
  assert.equal(createFrameFingerprint(caption).pixels.length,4000);
});
test('rereading inside an existing continuous interval does not duplicate or shorten it',()=>{
  const h=harness();h.step(0,[observation()]);h.step(1,[observation()]);h.rows[0].forcedInclude=true;
  h.step(.5,[{...observation('642p',91),kind:'other',forcedInclude:false}],frame(),{manual:true});
  assert.equal(h.rows.length,1);assert.equal(h.rows[0].end,2);assert.equal(h.rows[0].forcedInclude,true);assert.equal(h.rows[0].kind,'caption');
});
test('near-identical visual evidence can unify a larger OCR fluctuation without guessing a replacement',()=>{
  const h=harness();h.step(0,[observation('競馬の予想について',99)]);h.step(1,[observation('鶏馬の子思にっいて',72)]);
  assert.equal(h.rows.length,1);assert.equal(h.rows[0].raw,'競馬の予想について');assert.equal(h.rows[0].disputed,true);
});
