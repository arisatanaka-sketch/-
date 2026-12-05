import { checkText, applyFindings } from './checker.js';
import { createCaptionOcrWorker } from './caption-ocr.js';
import { formatVideoTime, buildSampleTimes, videoCropRect, normalizedCaption, captionsToSrt, videoReportCsv, assessCaption, normalizeOcrText, upperTitleCrop, readableOcrText } from './video-utils.js';
import { loadBrowserVideo } from './media-loader.js';
import {createFrameFingerprint,classifyCaptionAppearance,reconcileCaptionFrame,rectOverlap,promoteCaptionNeighbors} from './caption-tracking.js';
import { prepareTelopCanvas } from './ocr-image.js';

export function initVideoReview({ getDictionary, onTextExport, notify }) {
  const v$ = id => document.getElementById(id);
  const video = v$('video-player');
  const review = { file: null, url: null, ready: false, busy: false, rows: [], filter: 'all', worker: null, abort: null, loadId: 0, loadAbort: null, selecting: false, selection: null, exclusions: [] };
  const safe = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const abortError = () => new DOMException('読み取りを停止しました。','AbortError');
  const message = (text, error = false) => {v$('video-message').textContent=text;v$('video-message').classList.toggle('error',error);};
  const crop = () => ({ x:Number(v$('video-crop-x').value),y:Number(v$('video-crop-y').value),w:Number(v$('video-crop-w').value),h:Number(v$('video-crop-h').value) });
  const includedRow=row=>!row.excluded&&(v$('video-target-mode').value==='all'||row.kind==='caption'||row.forcedInclude);
  const findings = row => checkText(row.text, {custom:getDictionary(),ignored:row.ignored});
  const fields = ['video-crop-preset','video-crop-x','video-crop-y','video-crop-w','video-crop-h','video-start','video-end','video-interval','video-file','video-change','video-choose','video-demo','video-ocr-language','video-ocr-layout','video-ocr-color','video-export-scope','video-target-mode'];
  function updateButtons() {
    for (const id of fields) v$(id).disabled = review.busy;
    document.querySelectorAll('[data-caption-edit], [data-video-apply], [data-video-ignore], [data-video-confirm]').forEach(el => el.disabled = review.busy);
    v$('video-scan').disabled = v$('video-current').disabled = !review.ready || review.busy;
    v$('video-select-region').disabled = v$('video-exclude-region').disabled = !review.ready || review.busy;
    document.querySelectorAll('[data-exclusion-start],[data-exclusion-end],[data-remove-exclusion],[data-video-exclude],[data-video-restore],[data-video-include]').forEach(el=>el.disabled=review.busy);
    v$('video-quick-title').disabled = !review.ready || review.busy;
    v$('video-quick-subtitle').disabled = !review.ready || review.busy;
    for(const id of ['video-ocr-language','video-ocr-layout','video-ocr-color'])v$(id).disabled=review.busy||v$('video-crop-preset').value==='auto';
    document.querySelectorAll('[data-video-confirm]').forEach(el=>{const row=review.rows.find(r=>r.id===el.dataset.videoConfirm);el.disabled=review.busy||!row?.text.trim();});
    v$('video-stop').hidden = !review.busy;
    v$('video-report').disabled = v$('video-to-editor').disabled = !review.rows.length || review.busy;
    video.controls = !review.busy && !review.selecting;
  }
  function samplePlan() {
    const start = Number(v$('video-start').value);
    const end = v$('video-end').value === '' ? video.duration : Number(v$('video-end').value);
    if (end > video.duration + .001) throw new Error('終了時刻が動画の長さを超えています。');
    return {end,times:buildSampleTimes(start,end,Number(v$('video-interval').value))};
  }
  function updateEstimate() {
    if (!review.ready) return;
    try {const {times} = samplePlan();v$('video-estimate').textContent=`${times.length}枚の画面を読み取ります。1枚ずつ処理するため、動画の長さと端末性能によって時間がかかります。`;}
    catch(e) {v$('video-estimate').textContent=e.message;}
  }
  function updateCrop() {
    const c = crop();
    const valid = Object.values(c).every(Number.isFinite) && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x < 100 && c.y < 100 && c.x+c.w <= 100 && c.y+c.h <= 100;
    v$('video-crop-overlay').hidden = !review.ready || !valid;
    if (valid) Object.assign(v$('video-crop-overlay').style,{left:`${c.x}%`,top:`${c.y}%`,width:`${c.w}%`,height:`${c.h}%`});
    updateCropPreview();paintExclusions();
    return valid;
  }
  function configureAutoCaptions() {
    v$('video-crop-preset').value='auto';
    for(const [key,value]of Object.entries({x:0,y:50,w:100,h:50}))v$(`video-crop-${key}`).value=value;
    v$('video-ocr-language').value='jpn';v$('video-ocr-layout').value='7';v$('video-ocr-color').value='original';
    updateCrop();
  }
  function resolveFrameRegion() {
    return videoCropRect(video.videoWidth,video.videoHeight,crop());
  }
  function updateCropPreview() {
    v$('video-crop-preview').hidden=!review.ready;
    if(!review.ready||review.busy||video.readyState<2)return;
    const rect=resolveFrameRegion();
    document.querySelector('.video-crop-canvases').hidden=!rect;
    v$('video-auto-status').textContent=v$('video-crop-preset').value==='auto'?(rect?'この範囲から文字の位置を個別に検出します':'文字の帯が見つかりません。テロップだけを手動で囲んでください。'):'';
    if(!rect){v$('video-crop-overlay').hidden=true;return;}
    if(v$('video-crop-preset').value==='auto'){v$('video-crop-overlay').hidden=false;Object.assign(v$('video-crop-overlay').style,{left:`${rect.x/video.videoWidth*100}%`,top:`${rect.y/video.videoHeight*100}%`,width:`${rect.width/video.videoWidth*100}%`,height:`${rect.height/video.videoHeight*100}%`});}
    const canvas=v$('video-crop-canvas');
    canvas.width=Math.min(640,rect.width);canvas.height=Math.max(1,Math.round(rect.height*canvas.width/rect.width));
    canvas.getContext('2d').drawImage(video,rect.x,rect.y,rect.width,rect.height,0,0,canvas.width,canvas.height);
    const processed=prepareTelopCanvas(canvas,v$('video-crop-preset').value==='auto'?'original':v$('video-ocr-color').value);
    const preview=v$('video-processed-canvas');preview.width=processed.width;preview.height=processed.height;
    preview.getContext('2d').drawImage(processed,0,0);
  }
  function paintExclusions() {
    const time=video.currentTime||0,rects=review.exclusions.filter(e=>time>=e.start&&time<e.end).map(e=>e.rect);
    if(review.selecting==='exclude'&&review.selection?.rect)rects.push(review.selection.rect);
    v$('video-exclusion-overlays').innerHTML=rects.map(r=>`<div class="video-exclusion-box" style="left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%"><span>読取対象外</span></div>`).join('');
  }
  function renderExclusions() {
    v$('video-exclusions').innerHTML=(review.exclusions.length?'<p class="video-setting-hint">この時間と範囲は、次の読み取りで反映されます。開始・終了時刻は変更できます。</p>':'')+review.exclusions.map((e,i)=>`<div class="video-exclusion-setting"><strong>対象外の画像 ${i+1}</strong><label>開始（秒）<input type="number" min="0" step="0.1" value="${e.start}" data-exclusion-start="${e.id}"></label><label>終了（秒）<input type="number" min="0" step="0.1" value="${e.end}" data-exclusion-end="${e.id}"></label><button class="secondary-button" data-remove-exclusion="${e.id}">解除</button></div>`).join('');
    paintExclusions();updateButtons();
  }
  function setSelectionMode(active) {
    review.selecting=active;review.selection=null;
    v$('video-drop').classList.toggle('selecting',!!active);
    v$('video-select-region').textContent=active==='include'?'範囲指定をやめる（Esc）':'テロップをマウスで囲む';
    v$('video-exclude-region').textContent=active==='exclude'?'除外範囲の指定をやめる（Esc）':'読み取らない画像を囲む';
    if(active){video.pause();message(active==='exclude'?'読み取らない画像全体をドラッグしてください。指定後、開始・終了時刻を調整できます。':'動画の上で、テロップの文字だけをドラッグして囲んでください。');}paintExclusions();
    updateButtons();
  }
  function selectExportRows() {
    const targets=review.rows.filter(includedRow);
    const rows=v$('video-export-scope').value==='all'?targets:targets.filter(row=>row.confirmed);
    if(rows.length)return rows;
    notify('画像と文字を見比べ、各テロップの「確認済みにする」を押してください。未確認の結果も必要な場合は「未確認も含めてすべて」を選べます。');
    return null;
  }
  function seekTo(time, signal) {
    return new Promise((resolve,reject) => {
      if (signal?.aborted) return reject(abortError());
      const target = Math.min(Math.max(0,time),Math.max(0,video.duration-.001));
      if (Math.abs(video.currentTime-target) < .001 && video.readyState >= 2) return resolve();
      const finish = error => {clearTimeout(timer);video.removeEventListener('seeked',done);video.removeEventListener('error',failed);signal?.removeEventListener('abort',cancel);error?reject(error):resolve();};
      const done = () => finish();
      const failed = () => finish(new Error('動画を再生できません。MP4（H.264）やWebM形式をお試しください。'));
      const cancel = () => finish(abortError());
      const timer = setTimeout(()=>finish(new Error('動画の読み込みがタイムアウトしました。別の形式や短い動画でお試しください。')),15000);
      video.addEventListener('seeked',done,{once:true});video.addEventListener('error',failed,{once:true});signal?.addEventListener('abort',cancel,{once:true});
      video.currentTime=target;
    });
  }
  function abortable(promise, signal) {
    return new Promise((resolve,reject) => {
      const cancel=()=>reject(abortError());
      if(signal.aborted) return reject(abortError());
      signal.addEventListener('abort',cancel,{once:true});
      promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
    });
  }
  function capture() {
    const rect = resolveFrameRegion();
    if(!rect)return null;
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,2560/rect.width);
    canvas.width=Math.max(1,Math.round(rect.width*scale));canvas.height=Math.max(1,Math.round(rect.height*scale));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(video,rect.x,rect.y,rect.width,rect.height,0,0,canvas.width,canvas.height);
    const thumbnail=document.createElement('canvas');thumbnail.width=Math.min(360,canvas.width);thumbnail.height=Math.max(1,Math.round(canvas.height*thumbnail.width/canvas.width));
    thumbnail.getContext('2d').drawImage(canvas,0,0,thumbnail.width,thumbnail.height);
    const blocked=review.exclusions.filter(e=>video.currentTime>=e.start&&video.currentTime<e.end).map(e=>{
      const r=videoCropRect(video.videoWidth,video.videoHeight,e.rect),x=Math.max(0,(r.x-rect.x)*scale),y=Math.max(0,(r.y-rect.y)*scale),right=Math.min(canvas.width,(r.x+r.width-rect.x)*scale),bottom=Math.min(canvas.height,(r.y+r.height-rect.y)*scale);
      return {x:x/canvas.width,y:y/canvas.height,width:Math.max(0,right-x)/canvas.width,height:Math.max(0,bottom-y)/canvas.height};
    }).filter(r=>r.width>0&&r.height>0);
    let ocrCanvas=canvas;
    if(blocked.length){ocrCanvas=document.createElement('canvas');ocrCanvas.width=canvas.width;ocrCanvas.height=canvas.height;const masked=ocrCanvas.getContext('2d');masked.drawImage(canvas,0,0);masked.fillStyle='#777';for(const r of blocked)masked.fillRect(r.x*canvas.width,r.y*canvas.height,r.width*canvas.width,r.height*canvas.height);}
    const small=document.createElement('canvas');small.width=Math.min(640,canvas.width);small.height=Math.max(1,Math.round(canvas.height*small.width/canvas.width));const smallCtx=small.getContext('2d',{willReadFrequently:true});smallCtx.drawImage(canvas,0,0,small.width,small.height);
    return {original:canvas,ocrCanvas,blocked,signature:createFrameFingerprint(smallCtx.getImageData(0,0,small.width,small.height))};
  }
  function renderReview() {
    const targets=review.rows.filter(includedRow);
    const others=review.rows.filter(row=>!row.excluded&&row.kind==='other'&&!row.forcedInclude);
    const excluded=review.rows.filter(row=>row.excluded);
    const issueCount=targets.reduce((n,row)=>n+findings(row).length,0),confirmed=targets.filter(row=>row.confirmed).length;
    const uncertain=targets.filter(row=>!row.confirmed&&assessCaption(row).needsReview).length,merged=review.rows.reduce((n,r)=>n+Math.max(0,(r.samples||1)-1),0);
    v$('video-captions-count').textContent=targets.length;v$('video-other-count').textContent=others.length;v$('video-excluded-count').textContent=excluded.length;
    v$('video-review-summary').textContent=review.rows.length?`${targets.length}件 / 照合済み ${confirmed}件 / 要確認 ${uncertain}件 / 修正候補 ${issueCount}件 / 重複 ${merged}回を統合 / 画像・ロゴ候補 ${others.length}件`:'読み取った文字は未確認です。画像と照合してから確認済みにしてください。';
    const rows=review.filter==='other'?others:review.filter==='excluded'?excluded:targets.filter(row=>review.filter==='all'||(review.filter==='issues'?findings(row).length>0:!row.confirmed&&assessCaption(row).needsReview));
    v$('video-captions').innerHTML=rows.length?rows.map(row=>{
      const list=findings(row), quality=assessCaption(row);
      const emptyState=row.kind==='other'&&!row.forcedInclude?'画像やロゴの中の文字の候補です。テロップなら「対象にする」で戻せます。':row.unreadable?'読み取り失敗：映像の模様を文字として拾った可能性があります。範囲を絞って読み取り直してください。':row.confirmed?'画像と照合済み。辞書に一致する修正候補はありません。':row.disputed?'読み取り方によって文字が変わります。下の別候補と画像を見比べてください。':quality.needsReview?'OCRの読み取りが不確かです。画像と照合し、読み間違いを直してください。':'辞書の候補はありませんが、画像との照合は未完了です。';
      return `<article class="video-caption-card" data-caption="${row.id}"><div class="video-caption-image"><button data-video-jump="${row.id}" title="この時刻の動画を見る"><img src="${row.image}" alt="${formatVideoTime(row.time,'.')} のテロップ領域"><span>▶ ${formatVideoTime(row.time,'.')} 〜 ${formatVideoTime(row.end,'.')}${row.samples>1?`<small class="video-duration">${row.samples}回の読取を1件に統合</small>`:''}</span></button><span class="video-ocr-score ${quality.needsReview&&!row.confirmed?'low':''}">${row.confirmed?'画像と照合済み':row.unreadable?'読み取り失敗':quality.needsReview?'読み取り要確認':'画像との照合は未完了'} · OCR参考値 ${Math.round(row.confidence)}（正答率ではありません）</span></div><div class="video-caption-body"><label for="video-caption-text-${row.id}">読み取ったテロップ <span>OCRの読み間違いはここで修正</span></label><textarea id="video-caption-text-${row.id}" data-caption-edit="${row.id}" maxlength="4000" spellcheck="false" placeholder="文字を読み取れませんでした。範囲を絞って再読取するか、ここに入力してください。" ${review.busy?'disabled':''}>${safe(row.text)}</textarea>${row.unreadable?`<details class="video-raw-ocr"><summary>不確かなOCR原文を見る</summary><pre>${safe(row.raw)}</pre></details>`:''}${row.disputed?`<details class="video-raw-ocr"><summary>一致しなかった別の読み取り候補</summary><pre>${safe(row.alternative)}</pre></details>`:''}<div class="video-caption-issues">${list.length?list.map(f=>`<div class="video-caption-issue"><span><del>${safe(f.from)}</del><span> → </span><strong>${safe(f.to)}</strong></span><div><button data-video-ignore="${row.id}" data-issue-id="${safe(f.id)}">無視</button><button data-video-apply="${row.id}" data-issue-id="${safe(f.id)}">候補を適用</button></div><small>${safe(f.reason)}</small></div>`).join(''):`<p class="video-caption-clear ${!row.confirmed?'unverified':''}">${emptyState}</p>`}</div><div class="video-caption-target">${row.excluded?`<button data-video-restore="${row.id}">除外を取り消す</button>`:`${row.kind==='other'&&!row.forcedInclude?`<button data-video-include="${row.id}">テロップとして対象にする</button>`:''}<button data-video-exclude="${row.id}">この表示を除外</button>`}</div><div class="video-confirm-row"><span>${row.confirmed?'元の画像と見比べた結果として書き出せます':'文字を見比べてから確認済みにしてください'}</span><button class="secondary-button" data-video-confirm="${row.id}" ${review.busy?'disabled':''}>${row.confirmed?'確認済み ✓（取り消す）':'画像と照合して確認済みにする'}</button></div></div></article>`;
    }).join(''):`<div class="video-empty-review"><svg><use href="#i-video"/></svg><h3>${review.rows.length?'この条件のテロップはありません':'映像と文字を、並べてチェック。'}</h3><p>${others.length?'画像・ロゴ候補の一覧に読み取り結果があります。必要な字幕は、そちらから対象に戻せます。':review.rows.length?'この条件の表示はありません。':'読み取り後に、時刻・画像・修正候補がここに並びます。'}</p></div>`;
    updateButtons();
  }
  async function loadVideo(file) {
    if (!file || review.busy) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)) return message('動画ファイルを選択してください。MP4・WebMなどに対応しています。',true);
    if (review.rows.length && !window.confirm('確認中のテロップを消して、別の動画に切り替えますか？必要なレポートを先に保存してください。')) return;
    const loadId=++review.loadId;
    review.loadAbort?.abort();review.loadAbort=new AbortController();
    setSelectionMode(false);review.ready=false;review.rows=[];review.filter='all';document.querySelectorAll('[data-video-filter]').forEach(el=>el.classList.toggle('active',el.dataset.videoFilter==='all'));review.exclusions=[];renderExclusions();review.file=file;v$('video-crop-preview').hidden=true;
    video.pause();video.removeAttribute('src');video.load();
    if (review.url) URL.revokeObjectURL(review.url);
    review.url=URL.createObjectURL(file);
    video.hidden=false;v$('video-upload').hidden=true;v$('video-drop').classList.add('has-video');
    v$('video-file-name').textContent=file.name;v$('video-file-meta').textContent=`${(file.size/1024/1024).toFixed(1)} MB · 動画を読み込み中…`;
    v$('video-cancel-load').hidden=false;
    v$('video-crop-overlay').hidden=true;updateButtons();renderReview();message('動画を読み込んでいます…');
    try {
      await loadBrowserVideo(video,review.url,{signal:review.loadAbort.signal,onProgress:stage=>{
        if(loadId!==review.loadId)return;
        message(stage==='duration'?'映像は読み取れました。録画ファイルの再生時間を確認しています…':stage==='frame'?'動画の最初の画面を準備しています…':'動画ファイルの情報を読み込んでいます…');
      }});
      if(loadId!==review.loadId)return;
      if (!Number.isFinite(video.duration)||video.duration<=0) throw new Error('動画の長さを取得できません。別形式で保存してお試しください。');
      review.ready=true;configureAutoCaptions();
      v$('video-start').value=0;v$('video-end').value=Number(video.duration.toFixed(3));
      v$('video-file-meta').textContent=`${formatVideoTime(video.duration,'.')} / ${video.videoWidth} × ${video.videoHeight}`;
      updateCrop();updateEstimate();updateButtons();message('動画を読み込みました。テロップの位置を指定し、「この画面を読む」または「テロップを読み取る」を押してください。');
    } catch(e) {if(loadId!==review.loadId||e.name==='AbortError')return;review.ready=false;v$('video-file-meta').textContent='再生できません';v$('video-crop-overlay').hidden=true;message(e.message,true);updateButtons();}
    finally {if(loadId===review.loadId)v$('video-cancel-load').hidden=true;}
  }
  async function scanVideo(manual) {
    if(!review.ready||review.busy)return;
    setSelectionMode(false);
    if(!updateCrop()) return message('読み取り範囲を確認してください。左＋幅、上＋高さはそれぞれ100%以内にしてください。',true);
    if(review.exclusions.some(e=>!Number.isFinite(e.start)||!Number.isFinite(e.end)||e.start<0||e.end<=e.start||e.end>video.duration+.1))return message('対象外にする画像の開始・終了時刻を確認してください。',true);
    let times,end;
    try {if(manual){times=[video.currentTime];end=Math.min(video.duration,video.currentTime+Number(v$('video-interval').value));}else({times,end}=samplePlan());}
    catch(e){return message(e.message,true);}
    if(!manual&&review.rows.length&&!window.confirm('前の読み取り結果を消して、指定範囲を読み取り直しますか？'))return;
    if(!manual)review.rows=[];
    review.filter='all';document.querySelectorAll('[data-video-filter]').forEach(el=>el.classList.toggle('active',el.dataset.videoFilter==='all'));
    review.busy=true;review.abort=new AbortController();const signal=review.abort.signal;
    video.pause();updateButtons();renderReview();v$('video-progress').hidden=false;v$('video-progress-bar').value=0;
    v$('video-progress-label').textContent='日本語OCRを準備しています…';message('動画のテロップを読み取り中です。音声は処理しません。');
    let processed=0,previousRows=[],recognized=0;
    let initialTimeout;
    try {
      const workerPromise=createCaptionOcrWorker(event=>{if(signal.aborted)return;if(processed===0&&event.status!=='recognizing text')v$('video-progress-label').textContent='日本語OCRを準備しています…';},{languages:v$('video-ocr-language').value,pageMode:v$('video-crop-preset').value==='auto'?'auto':v$('video-ocr-layout').value});
      workerPromise.then(worker=>{if(signal.aborted)worker.terminate();},()=>{});
      initialTimeout=setTimeout(()=>review.abort.abort(),90000);
      review.worker=await abortable(workerPromise,signal);clearTimeout(initialTimeout);
      for (let i=0;i<times.length;i++) {
        if(signal.aborted)throw abortError();
        await seekTo(times[i],signal);
        const frame=capture();
        if(!frame){previousRows=[];processed++;v$('video-progress-bar').value=Math.round(processed/times.length*100);v$('video-progress-label').textContent=`${i+1} / ${times.length}枚 · テロップ候補なし`;continue;}
        v$('video-progress-label').textContent=`${i+1} / ${times.length}枚 · ${formatVideoTime(times[i],'.')} を読み取り中`;
        const result=await abortable(review.worker.recognize(frame.ocrCanvas,{colorMode:v$('video-crop-preset').value==='auto'?'original':v$('video-ocr-color').value}),signal);
        if(signal.aborted)throw abortError();
        const nextEnd=Math.min(end,times[i]+Number(v$('video-interval').value)),observations=[];
        for(const region of result.data.regions){
          const raw=region.text.replace(/\r/g,'').trim();if(!raw)continue;
          const box=region.box,rect={x:box.x/frame.original.width,y:box.y/frame.original.height,width:box.width/frame.original.width,height:box.height/frame.original.height};
          if(frame.blocked.some(b=>rectOverlap(b,rect)>0))continue;
          const pixels=frame.original.getContext('2d',{willReadFrequently:true}).getImageData(box.x,box.y,box.width,box.height),appearance=classifyCaptionAppearance(pixels,raw,region.confidence);
          const text=readableOcrText(raw,region.confidence),regionKey=JSON.stringify(crop())+':'+[box.x,box.y,box.width,box.height].map(v=>Math.round(v/20)).join(',');
          observations.push({raw,text,unreadable:!text,confidence:Number(region.confidence)||0,image:region.image,box,rect,disputed:region.disputed,alternative:region.alternative,regionKey,...appearance,forcedInclude:manual&&v$('video-crop-preset').value!=='auto'});
        }
        promoteCaptionNeighbors(observations);
        recognized+=observations.length;
        previousRows=reconcileCaptionFrame({rows:review.rows,active:previousRows,observations,frame:frame.signature,time:times[i],end:nextEnd,scope:JSON.stringify(crop()),manual,blocked:frame.blocked,makeId:()=>crypto.randomUUID()});
        processed++;v$('video-progress-bar').value=Math.round(processed/times.length*100);
        renderReview();
      }
      const targets=review.rows.filter(includedRow),readable=targets.filter(row=>row.text.trim()).length,failed=targets.length-readable,otherCount=review.rows.filter(row=>row.kind==='other'&&!row.forcedInclude&&!row.excluded).length;
      message(recognized?`確認完了：${processed}枚 / 読み取り ${readable}件 / 読み取り失敗 ${failed}件 / 画像・ロゴ候補 ${otherCount}件。同じ表示は時間をまとめています。元の映像と見比べてください。`:`${processed}枚を確認しましたが、今回の範囲ではテロップを読み取れませんでした。文字が見える位置で、テロップだけを手動で囲んでお試しください。`);
      v$('video-progress-label').textContent=`${processed} / ${times.length}枚 · 完了`;
    }catch(e){
      const stopped=signal.aborted||e.name==='AbortError';
      message(stopped?`読み取りを停止しました（${processed} / ${times.length}枚）。抽出済みの結果は残っています。`:`読み取りに失敗しました。${e.message||'ブラウザのWebAssembly・Web Worker設定とOCRファイルを確認してください。'} 抽出済みの結果は残っています。`,!stopped);
      v$('video-progress-label').textContent=stopped?'停止しました':'読み取りに失敗しました';
    }finally{clearTimeout(initialTimeout);if(review.worker){await review.worker.terminate();review.worker=null;}review.busy=false;review.abort=null;updateButtons();}
  }
  for(const id of ['video-choose','video-change'])v$(id).addEventListener('click',()=>v$('video-file').click());
  v$('video-quick-subtitle').addEventListener('click',async()=>{if(!review.ready||review.busy)return;setSelectionMode(false);configureAutoCaptions();await scanVideo(true);v$('video-captions').scrollIntoView({behavior:'smooth',block:'start'});});
  v$('video-cancel-load').addEventListener('click',()=>{
    review.loadAbort?.abort();video.pause();video.removeAttribute('src');video.load();
    if(review.url){URL.revokeObjectURL(review.url);review.url=null;}
    review.ready=false;v$('video-upload').hidden=false;video.hidden=true;v$('video-drop').classList.remove('has-video');
    v$('video-file-meta').textContent='読み込みを中止しました';v$('video-crop-overlay').hidden=true;v$('video-crop-preview').hidden=true;
    v$('video-cancel-load').hidden=true;message('動画の読み込みを中止しました。別の動画を選択できます。');updateButtons();
  });
  v$('video-quick-title').addEventListener('click',async()=>{
    if(!review.ready||review.busy)return;
    setSelectionMode(false);
    const titleRegion=upperTitleCrop();
    for(const key of ['x','y','w','h'])v$(`video-crop-${key}`).value=titleRegion[key];
    v$('video-crop-preset').value='custom';v$('video-ocr-language').value='jpn';v$('video-ocr-layout').value='6';v$('video-ocr-color').value='original';
    updateCrop();const time=video.currentTime;
    await scanVideo(true);
    const regionKey=JSON.stringify(titleRegion);
    const row=review.rows.find(r=>Math.abs(r.time-time)<.05&&r.regionKey.startsWith(regionKey+':'));
    if(row){const card=document.querySelector(`[data-caption="${row.id}"]`);card?.scrollIntoView({behavior:'smooth',block:'center'});}
  });
  v$('video-select-region').addEventListener('click',()=>setSelectionMode(review.selecting==='include'?false:'include'));
  v$('video-exclude-region').addEventListener('click',()=>setSelectionMode(review.selecting==='exclude'?false:'exclude'));
  const pointInVideo=event=>{
    const rect=v$('video-drop').getBoundingClientRect();
    return {x:Math.max(0,Math.min(100,(event.clientX-rect.left)/rect.width*100)),y:Math.max(0,Math.min(100,(event.clientY-rect.top)/rect.height*100))};
  };
  function drawSelectedRegion(event) {
    if(!review.selection)return;
    const point=pointInVideo(event),start=review.selection.start;
    const rect={x:Math.min(start.x,point.x),y:Math.min(start.y,point.y),w:Math.abs(point.x-start.x),h:Math.abs(point.y-start.y)};
    if(review.selecting==='exclude'){review.selection.rect=rect;paintExclusions();return;}
    for(const key of ['x','y','w','h'])v$(`video-crop-${key}`).value=rect[key].toFixed(1);
    v$('video-crop-preset').value='custom';updateCrop();
  }
  v$('video-drop').addEventListener('pointerdown',event=>{
    if(!review.selecting||event.button!==0)return;
    event.preventDefault();review.selection={start:pointInVideo(event),previous:crop()};
    v$('video-drop').setPointerCapture(event.pointerId);
  });
  v$('video-drop').addEventListener('pointermove',event=>{if(review.selecting&&review.selection)drawSelectedRegion(event);});
  v$('video-drop').addEventListener('pointerup',event=>{
    if(!review.selecting||!review.selection)return;
    drawSelectedRegion(event);
    if(review.selecting==='exclude'){
      const rect=review.selection.rect;
      if(!rect||rect.w<2||rect.h<2){review.selection=null;paintExclusions();return message('画像全体を、もう少し大きく囲んでください。',true);}
      const start=Number(video.currentTime.toFixed(1)),end=Number(Math.min(video.duration,start+5).toFixed(1));
      review.exclusions.push({id:crypto.randomUUID(),rect,start,end});setSelectionMode(false);renderExclusions();
      return message(`${start}〜${end}秒を対象外にしました。下の開始・終了時刻を調整してから読み取ってください。`);
    }
    const rect=crop(),previous=review.selection.previous;
    if(rect.w<2||rect.h<2){for(const key of ['x','y','w','h'])v$(`video-crop-${key}`).value=previous[key];updateCrop();message('小さすぎる範囲です。テロップの文字全体を囲んでください。',true);review.selection=null;return;}
    setSelectionMode(false);message('読み取り範囲を指定しました。下の範囲プレビューで文字が切れていないか確認し、まず「この画面を読む」を試してください。');
  });
  function cancelSelection() {
    if(review.selection&&review.selecting==='include'){for(const key of ['x','y','w','h'])v$(`video-crop-${key}`).value=review.selection.previous[key];updateCrop();}
    setSelectionMode(false);
  }
  v$('video-drop').addEventListener('pointercancel',()=>{if(review.selecting)cancelSelection();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape'&&review.selecting)cancelSelection();});
  for(const event of ['seeked','loadeddata','timeupdate'])video.addEventListener(event,()=>{updateCropPreview();paintExclusions();});
  v$('video-demo').addEventListener('click',async()=>{
    if(review.busy)return;
    try {
      const packed=document.getElementById('ocr-packed-assets');
      let bytes;
      if(packed){const data=JSON.parse(packed.textContent);bytes=Uint8Array.from(atob(data.demo),c=>c.charCodeAt(0));}
      else {const response=await fetch(new URL('./demo.mp4',document.baseURI));if(!response.ok)throw new Error();bytes=await response.arrayBuffer();}
      await loadVideo(new File([bytes],'sample-telop-H264.mp4',{type:'video/mp4'}));
    }catch{message('サンプルを読み込めませんでした。ページを再読み込みしてお試しください。',true);}
  });
  v$('video-exclusions').addEventListener('change',event=>{
    if(review.busy)return;const id=event.target.dataset.exclusionStart||event.target.dataset.exclusionEnd,e=review.exclusions.find(e=>e.id===id);if(!e)return;
    e[event.target.dataset.exclusionStart?'start':'end']=Number(event.target.value);paintExclusions();
  });
  v$('video-exclusions').addEventListener('click',event=>{const id=event.target.closest('[data-remove-exclusion]')?.dataset.removeExclusion;if(!id||review.busy)return;review.exclusions=review.exclusions.filter(e=>e.id!==id);renderExclusions();});
  v$('video-file').addEventListener('change',event=>{loadVideo(event.target.files[0]);event.target.value='';});
  for(const type of ['dragenter','dragover'])v$('video-drop').addEventListener(type,event=>{event.preventDefault();if(!review.busy)v$('video-drop').classList.add('dragging');});
  for(const type of ['dragleave','drop'])v$('video-drop').addEventListener(type,event=>{event.preventDefault();v$('video-drop').classList.remove('dragging');if(type==='drop')loadVideo(event.dataTransfer.files[0]);});
  v$('video-crop-preset').addEventListener('change',()=>{
    const preset=v$('video-crop-preset').value;
    if(preset==='custom'){v$('video-crop-details').open=true;updateButtons();return;}
    const y=preset==='bottom'?65:(preset==='half'||preset==='auto')?50:0;
    v$('video-crop-x').value=0;v$('video-crop-y').value=y;v$('video-crop-w').value=100;v$('video-crop-h').value=100-y;updateCrop();updateButtons();
  });
  for(const key of ['x','y','w','h'])v$(`video-crop-${key}`).addEventListener('input',()=>{v$('video-crop-preset').value='custom';updateCrop();updateButtons();});
  v$('video-ocr-color').addEventListener('change',updateCropPreview);
  v$('video-target-mode').addEventListener('change',renderReview);
  for(const id of ['video-start','video-end','video-interval'])v$(id).addEventListener('input',updateEstimate);
  v$('video-scan').addEventListener('click',()=>scanVideo(false));v$('video-current').addEventListener('click',()=>scanVideo(true));
  v$('video-stop').addEventListener('click',()=>{review.abort?.abort();review.worker?.terminate();review.worker=null;});
  v$('video-review-filters').addEventListener('click',event=>{const b=event.target.closest('[data-video-filter]');if(!b)return;review.filter=b.dataset.videoFilter;document.querySelectorAll('[data-video-filter]').forEach(el=>el.classList.toggle('active',el===b));renderReview();});
  v$('video-captions').addEventListener('change',event=>{
    const id=event.target.dataset.captionEdit;if(!id||review.busy)return;
    const row=review.rows.find(r=>r.id===id);if(!row)return;
    row.text=event.target.value;row.userEdited=true;row.ignored=[];row.confirmed=false;row.unreadable=!row.text.trim();renderReview();
  });
  v$('video-captions').addEventListener('click',async event=>{
    const b=event.target.closest('button');if(!b)return;
    const id=b.dataset.videoJump||b.dataset.videoApply||b.dataset.videoIgnore||b.dataset.videoConfirm||b.dataset.videoExclude||b.dataset.videoRestore||b.dataset.videoInclude;
    const row=review.rows.find(r=>r.id===id);if(!row)return;
    if(b.dataset.videoJump){if(review.busy)return notify('読み取りを停止してから、動画の位置を変更してください。');try{video.pause();await seekTo(row.time);v$('video-drop').scrollIntoView({behavior:'smooth',block:'center'});}catch(e){message(e.message,true);}return;}
    if(review.busy)return;
    if(b.dataset.videoExclude){row.excluded=true;row.confirmed=false;renderReview();return;}
    if(b.dataset.videoRestore){row.excluded=false;renderReview();return;}
    if(b.dataset.videoInclude){row.forcedInclude=true;row.excluded=false;renderReview();return;}
    if(b.dataset.videoConfirm){if(!row.text.trim())return notify('読み取れた文字を入力・確認してから、確認済みにしてください。');row.confirmed=!row.confirmed;if(row.confirmed)row.forcedInclude=true;renderReview();return;}
    const issue=findings(row).find(f=>f.id===b.dataset.issueId);if(!issue)return;
    if(b.dataset.videoApply){row.text=applyFindings(row.text,[issue]);row.userEdited=true;row.confirmed=false;}else row.ignored.push(issue.id);
    renderReview();
  });
  v$('video-report').addEventListener('click',()=>{
    const exportRows=selectExportRows();if(!exportRows)return;
    const link=document.createElement('a');const url=URL.createObjectURL(new Blob([videoReportCsv(exportRows,findings)],{type:'text/csv;charset=utf-8'}));
    link.href=url;link.download=`${review.file.name.replace(/\.[^.]+$/,'')}_telop-review.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  v$('video-to-editor').addEventListener('click',()=>{
    const exportRows=selectExportRows();if(!exportRows)return;
    const srt=captionsToSrt(exportRows);
    if(srt.length>50000)return notify('50,000文字を超えるため、確認レポートCSVで書き出してください。');
    onTextExport(srt,`${review.file.name.replace(/\.[^.]+$/,'')}_ocr.srt`);
  });
  document.querySelector('[data-view="video"]').addEventListener('click',renderReview);
  window.addEventListener('pagehide',()=>{review.loadAbort?.abort();review.abort?.abort();review.worker?.terminate();if(review.url)URL.revokeObjectURL(review.url);});
  updateButtons();
}
