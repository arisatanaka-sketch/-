import {decodeCaptionCtc,captionBoxes,captionContexts,chooseCaptionReading,latinTextBounds} from './caption-math.js';
import {prepareTelopCanvas} from './ocr-image.js';
let captionRuntime;
const unpackCaptionAsset=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
async function loadCaptionRuntime() {
  const packed=document.getElementById('ocr-packed-assets');
  const assets=packed?JSON.parse(packed.textContent):null;
  const base=new URL('./vendor/ocr/',document.baseURI),urls=[];
  if(!window.ort)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    if(assets){script.textContent=new TextDecoder().decode(unpackCaptionAsset(assets.ortLibrary));document.head.append(script);resolve();}
    else{script.src=new URL('ort.wasm.min.js',base).href;script.onload=resolve;script.onerror=()=>reject(new Error('文字認識のプログラムを読み込めません。ページを再読み込みしてください。'));document.head.append(script);}
  });
  const ort=window.ort;ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
  if(assets){
    const mjs=URL.createObjectURL(new Blob([unpackCaptionAsset(assets.ortMjs)],{type:'text/javascript'}));urls.push(mjs);
    const wasmBytes=unpackCaptionAsset(assets.ortWasm),wasm=URL.createObjectURL(new Blob([wasmBytes],{type:'application/wasm'}));urls.push(wasm);
    ort.env.wasm.wasmPaths={mjs,wasm};
  }else ort.env.wasm.wasmPaths=base.href;
  async function model(name,key){
    if(assets)return unpackCaptionAsset(assets[key]);
    const response=await fetch(new URL(name,base));if(!response.ok)throw new Error('日本語の読み取りデータを取得できません。ページを再読み込みしてください。');return new Uint8Array(await response.arrayBuffer());
  }
  const [detBytes,recBytes,dictBytes]=await Promise.all([model('ppocr-det-v4.onnx','captionDet'),model('ppocr-japan-v4.onnx','captionRec'),model('ppocr-japan-dict.txt','captionDict')]);
  const dictionary=new TextDecoder().decode(dictBytes).replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x!=='');dictionary.push(' ');
  return {ort,dictionary,detBytes,recBytes,urls,model};
}
function resizeCaptionCanvas(source,width,height) {
  const c=document.createElement('canvas');c.width=width;c.height=height;c.getContext('2d').drawImage(source,0,0,width,height);return c;
}
function captionTensor(ort,source,detect=false) {
  const ratio=Math.min(1,960/Math.max(source.width,source.height));
  const width=detect?Math.max(32,Math.ceil(source.width*ratio/32)*32):Math.min(2048,Math.max(8,Math.ceil(source.width*48/source.height)));
  const height=detect?Math.max(32,Math.ceil(source.height*ratio/32)*32):48;
  const c=resizeCaptionCanvas(source,width,height),pixels=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
  const plane=width*height,tensor=new Float32Array(plane*3),mean=[.485,.456,.406],std=[.229,.224,.225];
  for(let p=0;p<plane;p++)for(let channel=0;channel<3;channel++){
    const value=pixels[p*4+2-channel]/255;
    tensor[channel*plane+p]=detect?(value-mean[channel])/std[channel]:(value-.5)/.5;
  }
  return new ort.Tensor('float32',tensor,[1,3,height,width]);
}
export async function createCaptionOcrWorker(logger, {pageMode='auto'}={}) {
  logger?.({status:'loading models'});
  if(!captionRuntime)captionRuntime=loadCaptionRuntime().catch(error=>{captionRuntime=null;throw error;});
  const runtime=await captionRuntime,{ort,dictionary}=runtime;let det,rec,latin,latinDictionary,closed=false,active=Promise.resolve();
  try{
    det=await ort.InferenceSession.create(runtime.detBytes,{executionProviders:['wasm']});
    rec=await ort.InferenceSession.create(runtime.recBytes,{executionProviders:['wasm']});
  }catch(error){await det?.release();throw error;}
  async function recognizeLine(canvas,session=rec,characters=dictionary){
    const tensor=captionTensor(ort,canvas),out=await session.run({[session.inputNames[0]]:tensor}),prediction=out[session.outputNames[0]];
    const decoded=decodeCaptionCtc(prediction.data,prediction.dims,characters);
    tensor.dispose();for(const value of Object.values(out))value.dispose();return decoded;
  }
  return {
    recognize(source,{colorMode='original'}={}){
      const operation=async()=>{
      if(closed)throw new Error('読み取りを停止しました。');logger?.({status:'recognizing text'});
      let boxes=[{x:0,y:0,width:source.width,height:source.height}];
      if(!['7','8'].includes(pageMode)){
        const tensor=captionTensor(ort,source,true),out=await det.run({[det.inputNames[0]]:tensor}),map=out[det.outputNames[0]];
        boxes=captionBoxes(map.data,map.dims[3],map.dims[2],source.width,source.height);
        tensor.dispose();for(const value of Object.values(out))value.dispose();
      }
      const regions=[];
      for(const box of boxes){
        if(closed)break;
        const cropLine=rect=>{
          const canvas=document.createElement('canvas');canvas.width=rect.width;canvas.height=rect.height;
          canvas.getContext('2d').drawImage(source,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);return canvas;
        };
        const line=cropLine(box),first=await recognizeLine(prepareTelopCanvas(line,colorMode));
        let readingBox=box,clip={},candidates=[{...first,method:'検出した範囲'}];
        const isLatin=text=>/^[\p{Script=Latin}\d\s.,'’&!?+()/_:–—-]+$/u.test(text)&&/[A-Za-z]/.test(text);
        if(colorMode==='original'&&isLatin(first.text)){
          const ctx=line.getContext('2d',{willReadFrequently:true}),bounds=latinTextBounds(ctx.getImageData(0,0,line.width,line.height));
          if(bounds){
            readingBox={x:box.x+bounds.x,y:box.y+bounds.y,width:bounds.width,height:bounds.height};
            if(bounds.clippedLeft)clip.left=readingBox.x;
            if(bounds.clippedRight)clip.right=readingBox.x+readingBox.width;
            // The emblem wasn't text. Retain its original evidence image, but
            // don't let its spurious letters vote against the isolated word.
            if(bounds.removedGraphics)candidates=[];
          }
        }
        if(colorMode==='original'){
          for(const context of captionContexts(readingBox,source.width,source.height,boxes.filter(b=>b!==box),clip)){
            if(closed)break;
            if(readingBox===box&&JSON.stringify(context)===JSON.stringify(box))continue;
            const value=await recognizeLine(cropLine(context));
            candidates.push({...value,context,method:'周囲を含めて読取'});
          }
        }
        if(closed)break;
        let selected=chooseCaptionReading(candidates);
        if(!selected.text.trim()||selected.confidence<50)continue;
        if(isLatin(selected.text)){
          if(!latin){
            if(!runtime.latinAssets)runtime.latinAssets=Promise.all([runtime.model('ppocr-en-v4.onnx','latinRec'),runtime.model('ppocr-en-dict.txt','latinDict')]);
            const [bytes,dict]=await runtime.latinAssets;
            latinDictionary=new TextDecoder().decode(dict).split(/\r?\n/).filter(x=>x!=='');latinDictionary.push(' ');
            latin=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
          }
          const english=await recognizeLine(cropLine(selected.context||readingBox),latin,latinDictionary);
          const letters=text=>text.normalize('NFKC').replace(/\s/g,'').toLowerCase();
          // The English model may refine casing only after both models agree
          // on all letters. It cannot add or remove an alleged logo prefix.
          if(english.confidence>=90&&english.text!==selected.text&&letters(english.text)===letters(selected.text)){
            const previous=selected;
            selected={...english,disputed:previous.disputed||english.text!==previous.text,alternative:english.text!==previous.text?[previous.text,previous.alternative].filter(Boolean).join('\n'):previous.alternative};
          }
        }
        const thumbnail=resizeCaptionCanvas(line,Math.min(480,line.width),Math.max(1,Math.round(line.height*Math.min(480,line.width)/line.width)));
        regions.push({...selected,box,image:thumbnail.toDataURL('image/jpeg',.9),candidates:candidates.map(({text,confidence,method})=>({text,confidence,method}))});
      }
      return {data:{regions,text:regions.map(r=>r.text).join('\n'),confidence:regions.length?regions.reduce((s,r)=>s+r.confidence,0)/regions.length:0}};
      };
      active=operation();return active;
    },
    async terminate(){if(closed)return;closed=true;await active.catch(()=>{});await Promise.all([det.release(),rec.release(),latin?.release()]);},
  };
}
