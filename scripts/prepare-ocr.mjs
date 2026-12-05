import { mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
const project = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(project, 'public/vendor/ocr');
await mkdir(output, { recursive: true });
const assets = {
  'tesseract.min.js': 'tesseract.js/dist/tesseract.min.js',
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'core.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'TESSERACT-LICENSE.txt': 'tesseract.js/LICENSE.md',
  'CORE-LICENSE.txt': 'tesseract.js-core/LICENSE',
  'tesseract.min.js.LICENSE.txt': 'tesseract.js/dist/tesseract.min.js.LICENSE.txt',
  'worker.min.js.LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
};
const japaneseModel = await readFile(path.join(project,'models/jpn-best.traineddata.gz'));
if(createHash('sha256').update(gunzipSync(japaneseModel)).digest('hex')!=='36bdf9ac823f5911e624c30d0553e890b8abc7c31a65b3ef14da943658c40b79')throw new Error('Japanese OCR model checksum mismatch');
for (const [name, source] of Object.entries(assets)) await copyFile(path.join(project,'node_modules',source),path.join(output,name));
await copyFile(path.join(project,'models/jpn-best.traineddata.gz'),path.join(output,'jpn.traineddata.gz'));
const modelPackages = await Promise.all(['eng'].map(lang => readFile(path.join(project, 'node_modules/@tesseract.js-data',lang,'package.json'),'utf8')));
await writeFile(path.join(output,'MODEL-NOTICES.txt'), `Tesseract language models: https://github.com/naptha/tessdata\nJapanese: tesseract-ocr/tessdata_best at e12c65a915945e4c28e237a9b52bc4a8f39a0cec (Apache-2.0), see models/README.md.\nPackage metadata:\n${modelPackages.join('\n')}\n${await readFile(path.join(project,'models/README.md'),'utf8')}\n${await readFile(path.join(project,'models/LICENSE.txt'),'utf8')}\n`);
console.log('Local Japanese/English OCR assets prepared. No CDN requests are needed.');
