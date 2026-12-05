import {mkdir,copyFile,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const project=fileURLToPath(new URL('../',import.meta.url)),output=path.join(project,'public/vendor/ocr');
await mkdir(output,{recursive:true});
for(const name of ['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])await copyFile(path.join(project,'node_modules/onnxruntime-web/dist',name),path.join(output,name));
const models={
  'ppocr-en-v4.onnx':'5ca59a096cf493d5fd5044b9ccc1bdea9229fbcf656bd76040ff80a00201ee16',
  'ppocr-en-dict.txt':'a42bfb563dbbf7e2e9ede54dfa051473ca9010b4edfe64b370d570b42f38bd40',
  'ppocr-det-v4.onnx':'d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9',
  'ppocr-japan-v4.onnx':'e1075a67dba758ecfc7ebc78a10ae61c95ac8fb66a9c86fab5541e33f085cb7a',
  'ppocr-japan-dict.txt':'1dcfcb41eec90576a945b3084f22ade11ced506e24f14879245b071698f308e8',
};
for(const [name,expected]of Object.entries(models)){
  const source=path.join(project,'models',name),bytes=await readFile(source);
  if(createHash('sha256').update(bytes).digest('hex')!==expected)throw new Error(`OCR asset checksum mismatch: ${name}`);
  await copyFile(source,path.join(output,name));
}
const notices=await Promise.all(['README.md','LICENSE.txt','ONNXRUNTIME-LICENSE.txt'].map(name=>readFile(path.join(project,'models',name),'utf8')));
await writeFile(path.join(output,'MODEL-NOTICES.txt'),notices.join('\n\n'));
console.log('Local Japanese video OCR assets prepared. No external OCR requests.');
