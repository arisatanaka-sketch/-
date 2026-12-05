export function videoLoadError(mediaError, timedOut = false) {
  if (timedOut) return '動画の読み込みが進んでいません。別の動画か、下の「サンプル動画で試す」をお試しください。HEVC/H.265・ProResなどは、MP4（H.264）に変換すると読み込める場合があります。';
  if (mediaError?.code === 3) return '動画の映像を再生できません。ファイルが破損しているか、このブラウザが映像のコーデックに対応していない可能性があります。MP4（H.264）で書き出し直してお試しください。';
  if (mediaError?.code === 4) return 'この動画の形式・コーデックは、このブラウザで再生できません。.mp4でもHEVC/H.265などの映像は再生できない場合があります。MP4（H.264）かWebMで書き出し直すか、別のブラウザをお試しください。';
  if (mediaError?.code === 1) return '動画の読み込みが中断されました。もう一度動画を選んでください。';
  return '動画を読み込めませんでした。ファイルをパソコンに保存し、ほかのプレーヤーで再生できるか確認してください。サンプル動画でも動かない場合は、別のブラウザをお試しください。';
}

export function loadBrowserVideo(video, source, { signal, timeoutMs = 30000, onProgress = () => {} } = {}) {
  return new Promise((resolve,reject) => {
    if (signal?.aborted) return reject(new DOMException('読み込みを中断しました','AbortError'));
    let settled = false;
    let probingEnd = false, returningToStart = false, phase = '';
    const report = stage => {if(phase!==stage){phase=stage;onProgress(stage);}};
    const events = ['loadedmetadata','loadeddata','canplay','canplaythrough','durationchange','seeked'];
    const cleanup = () => {clearTimeout(timer);for(const event of events)video.removeEventListener(event,check);video.removeEventListener('error',failed);signal?.removeEventListener('abort',aborted);};
    const finish = error => {if(settled)return;settled=true;cleanup();error?reject(error):resolve({duration:video.duration,width:video.videoWidth,height:video.videoHeight});};
    const check = () => {
      if(video.error)return failed();
      if(video.readyState<1 || video.videoWidth<=0 || video.videoHeight<=0)return;
      if(video.readyState<2){report('frame');return;}
      // Local recordings may decode normally while duration remains Infinity.
      // Seeking beyond EOF lets the browser calculate their actual last frame.
      if(video.duration===Infinity&&!probingEnd){
        probingEnd=true;report('duration');
        try {video.currentTime=Number.MAX_SAFE_INTEGER;}catch{finish(new Error('動画の再生時間を確認できませんでした。動画編集ソフトからMP4で書き出し直すか、別の動画でお試しください。'));}
        return;
      }
      if(!Number.isFinite(video.duration)||video.duration<=0)return;
      if(probingEnd&&!returningToStart){
        returningToStart=true;report('frame');
        try {video.currentTime=0;}catch(e){finish(e);return;}
        if(video.seeking||video.readyState<2)return;
      }
      if(!video.seeking)finish();
    };
    const failed = () => finish(new Error(videoLoadError(video.error)));
    const aborted = () => finish(new DOMException('読み込みを中断しました','AbortError'));
    const timer=setTimeout(()=>finish(new Error(probingEnd&&!Number.isFinite(video.duration)?'映像は読み取れましたが、再生時間を取得できませんでした。動画編集ソフトからMP4で書き出し直してお試しください。':videoLoadError(video.error,true))),timeoutMs);
    // Register before assigning src/load: even immediate errors are caught.
    for(const event of events)video.addEventListener(event,check);
    video.addEventListener('error',failed);signal?.addEventListener('abort',aborted,{once:true});
    try {report('file');video.preload='auto';video.src=source;video.load();check();} catch(e) {finish(e);}
  });
}
