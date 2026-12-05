import { readFile, mkdir, writeFile, copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.join(root, 'public', name), 'utf8');
const [template, css, favicon] = await Promise.all(['index.html', 'style.css', 'favicon.svg'].map(read));
// The downloadable version makes no font/asset requests and needs no server.
const styles = css.replace(/^@import\s+url\([^\n]+\);\s*/m, '');
const modules = await Promise.all(['checker.js','video-utils.js','media-loader.js','ocr-image.js','caption-math.js','caption-tracking.js','caption-ocr.js','video.js','app.js'].map(read));
const logic = modules.map(source => source.replace(/^import [^\n]*\n/gm,'').replace(/^export /gm,'')).join('\n');
// Compile without executing so a broken browser bundle cannot be published.
new Function(logic);
const assets = {};
assets.demo = (await readFile(path.join(root,'public/demo.mp4'))).toString('base64');
for (const [key,name] of Object.entries({ortLibrary:'ort.wasm.min.js',ortMjs:'ort-wasm-simd-threaded.mjs',ortWasm:'ort-wasm-simd-threaded.wasm',captionDet:'ppocr-det-v4.onnx',captionRec:'ppocr-japan-v4.onnx',captionDict:'ppocr-japan-dict.txt',latinRec:'ppocr-en-v4.onnx',latinDict:'ppocr-en-dict.txt'})) {
  assets[key] = (await readFile(path.join(root,'public/vendor/ocr',name))).toString('base64');
}
assets.notices = (await Promise.all(['MODEL-NOTICES.txt'].map(name=>readFile(path.join(root,'public/vendor/ocr',name),'utf8')))).join('\n\n');
const html = template
  .replace('<link rel="icon" href="/favicon.svg" type="image/svg+xml">', `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(favicon)}" type="image/svg+xml">`)
  .replace('<link rel="stylesheet" href="/style.css">', `<style>\n${styles}\n</style>`)
  .replace('class="brand" href="/"', 'class="brand" href="#"')
  .replace('<script type="module" src="/app.js"></script>', `<script id="ocr-packed-assets" type="application/json">${JSON.stringify(assets).replace(/</g,'\\u003c')}</script>\n<script type="module">\n${logic.replace(/<\/script/gi, '<\\/script')}\n</script>`);
if (/src="\//.test(html) || /href="\/(?!\/)/.test(html) || /@import/.test(html)) throw new Error('Standalone output still has external asset dependencies');
await rm(path.join(root,'dist'),{recursive:true,force:true});
await mkdir(path.join(root, 'dist'), { recursive: true });
await writeFile(path.join(root, 'dist', 'keiba-proof.html'), html);
// The hosted app starts without downloading the language models. The portable
// download remains self-contained, while web workers fetch local assets on use.
const assetVersion=createHash('sha256').update(modules.join('\n')+css).digest('hex').slice(0,12);
const webHtml=template.replace('/app.js','/app.js?v='+assetVersion).replace('/style.css','/style.css?v='+assetVersion).replace(/(href|src)="\/(?!\/)/g,(_,attribute)=>`${attribute}="./`);
await writeFile(path.join(root, 'dist', 'index.html'), webHtml);
const webFiles=['app.js','checker.js','video-utils.js','media-loader.js','ocr-image.js','caption-math.js','caption-tracking.js','caption-ocr.js','video.js','style.css','favicon.svg','demo.mp4'];
for(const name of webFiles){
  if(name.endsWith('.js'))await writeFile(path.join(root,'dist',name),(await read(name)).replace(/from '(\.\/[^']+\.js)'/g,(_,url)=>`from '${url}?v=${assetVersion}'`));
  else await copyFile(path.join(root,'public',name),path.join(root,'dist',name));
}
await mkdir(path.join(root,'dist/vendor/ocr'),{recursive:true});
for(const name of ['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm','ppocr-det-v4.onnx','ppocr-japan-v4.onnx','ppocr-japan-dict.txt','ppocr-en-v4.onnx','ppocr-en-dict.txt','MODEL-NOTICES.txt'])await copyFile(path.join(root,'public/vendor/ocr',name),path.join(root,'dist/vendor/ocr',name));
console.log('Created dist/index.html for web hosting and dist/keiba-proof.html for download.');
