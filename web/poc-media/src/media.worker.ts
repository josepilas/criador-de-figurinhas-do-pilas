// SPDX-License-Identifier: MPL-2.0
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { decodeWebpFrames } from './webp-frames';
const scope = self as unknown as DedicatedWorkerGlobalScope;
const ffmpeg = new FFmpeg();
let logs: string[] = [], running = false;
const send = (type: string, data: Record<string, unknown>) => scope.postMessage({type,...data});
const step = (message: string) => send('step',{message});
const files = ['source.mp4','probe.json','sticker.webp','audio.ogg','native.rgba','reference.rgba','browser.rgba','lossless.webp'];
type Test = {name:string;status:'passed'|'failed'|'unsupported'|'skipped';detail:unknown;seconds:number};
const tests: Test[] = [];
async function test(name: string, work: () => Promise<unknown>, unsupported = false) {
  const begun = performance.now(); step(name);
  try { const detail = await work(); tests.push({name,status:'passed',detail,seconds:(performance.now()-begun)/1000}); }
  catch (error) { tests.push({name,status:unsupported?'unsupported':'failed',detail:String(error),seconds:(performance.now()-begun)/1000}); }
}
async function exec(args: string[], mustPass = true): Promise<{code:number;log:string}> {
  logs = []; const code = await ffmpeg.exec(['-hide_banner','-loglevel','info','-nostdin','-y',...args], 90000);
  const log = logs.join('\n'); if (mustPass && code !== 0) throw new Error(`FFmpeg terminou com ${code}: ${log.slice(-1800)}`); return {code,log};
}
async function bytes(path:string):Promise<Uint8Array> { const value=await ffmpeg.readFile(path); if(typeof value==='string')throw new Error('Arquivo binário inválido'); return value; }
function inspectWebp(data:Uint8Array) {
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength), text = (at:number,len:number)=>new TextDecoder().decode(data.subarray(at,at+len));
  const uint24=(at:number)=>data[at]+data[at+1]*256+data[at+2]*65536;
  if(text(0,4)!=='RIFF'||text(8,4)!=='WEBP'||view.getUint32(4,true)+8!==data.length)throw new Error('WebP inválido');
  let width=0,height=0,frames=0,durationMs=0;const frameDurations:number[]=[];
  for(let at=12;at+8<=data.length;){const size=view.getUint32(at+4,true),type=text(at,4);if(type==='VP8X'){width=uint24(at+12)+1;height=uint24(at+15)+1;}if(type==='ANMF'){frames++;const duration=uint24(at+20);durationMs+=duration;frameDurations.push(duration);}at+=8+size+size%2;}
  return {width,height,frames,durationMs,frameDurations,bytes:data.length};
}
type ImageDecoderLike = {tracks:{ready:Promise<void>;selectedTrack:{frameCount:number}|null};decode(options:{frameIndex:number;completeFramesOnly:boolean}):Promise<{image:VideoFrame}>;close():void};
async function decodeWithBrowser(data:Uint8Array):Promise<{raw:Uint8Array;frames:number;frameDurations:number[]}> {
  const Decoder=(globalThis as unknown as {ImageDecoder?:new(options:{data:Uint8Array;type:string;preferAnimation:boolean})=>ImageDecoderLike}).ImageDecoder;
  if(!Decoder)throw new Error('ImageDecoder não está disponível neste navegador.');
  const decoder = new Decoder({data,type:'image/webp',preferAnimation:true});
  try {
    await decoder.tracks.ready; const frames=decoder.tracks.selectedTrack?.frameCount ?? 0;
    if(frames<2)throw new Error(`Decoder só encontrou ${frames} quadro(s).`);
    const canvas=new OffscreenCanvas(512,512), context=canvas.getContext('2d',{willReadFrequently:true});
    if(!context)throw new Error('OffscreenCanvas 2D indisponível.');
    const raw=new Uint8Array(frames*512*512*4),frameDurations:number[]=[];
    for(let i=0;i<frames;i++){
      const {image}=await decoder.decode({frameIndex:i,completeFramesOnly:true});
      try {context.clearRect(0,0,512,512);context.drawImage(image,0,0);raw.set(context.getImageData(0,0,512,512).data,i*512*512*4);frameDurations.push((image.duration??0)/1000);} finally {image.close();}
    }
    return {raw,frames,frameDurations};
  } finally {decoder.close();}
}
scope.onmessage = async event => {
  if(event.data.type==='cancel'){ffmpeg.terminate();send('cancelled',{message:'Core encerrado.'});return;}
  if(event.data.type!=='run'||running)return; running=true;
  const begun=performance.now();
  ffmpeg.on('log',({message})=>{logs.push(message);send('log',{message});});
  ffmpeg.on('progress',({progress})=>send('progress',{progress}));
  try {
    const coreBase=event.data.coreBase;
    step('Carregando o core single-thread local');
    await ffmpeg.load({coreURL:new URL('ffmpeg-core.js',coreBase).href,wasmURL:new URL('ffmpeg-core.wasm',coreBase).href});
    const version=(await exec(['-version'])).log.split('\n').find(line=>line.startsWith('ffmpeg version'));
    const encoders=(await exec(['-encoders'])).log,demuxers=(await exec(['-demuxers'])).log,filters=(await exec(['-filters'])).log;
    const capabilities={version,libwebp_anim:/\blibwebp_anim\b/.test(encoders),libopus:/\blibopus\b/.test(encoders),libx264:/\blibx264\b/.test(encoders),webp_anim_demuxer:/\bwebp_anim\b/.test(demuxers),ssim:/\bssim\b/.test(filters),signalstats:/\bsignalstats\b/.test(filters),singleThread:true};
    const forceCanvas=event.data.forceCanvas===true;let candidateProvided=false;
    let webp:Uint8Array|undefined,webpInfo:ReturnType<typeof inspectWebp>|undefined;
    await test('Gerar MP4 H.264/AAC sintético no WASM',async()=>{
      await exec(['-f','lavfi','-i','testsrc2=size=320x320:rate=6:duration=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac','-shortest','source.mp4']);
      return {bytes:(await bytes('source.mp4')).length};
    });
    await test('Inspecionar o vídeo com ffprobe no WASM',async()=>{
      logs=[];const code=await ffmpeg.ffprobe(['-v','error','-show_entries','format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,sample_rate,channels','-of','json','source.mp4','-o','probe.json']);
      const details=JSON.parse(new TextDecoder().decode(await bytes('probe.json')));
      if((code!==0 && code!==-1)||!details.streams?.some((track:{codec_name:string})=>track.codec_name==='h264')||Number(details.format?.duration)!==1)throw new Error(`ffprobe não produziu a estrutura esperada (${code}).`);
      // Neste core fixado, a saída estruturada é válida, mas o glue JS retorna
      // Module.ret=-1 após o programa retornar. Não assumir paridade pelo tipo.
      return {reportedExitCode:code,structuredOutputValid:true,...details};
    });
    await test('Decodificar MP4 e criar WebP animado 512×512',async()=>{
      await exec(['-i','source.mp4','-an','-vf','fps=6,scale=512:512:flags=lanczos,format=yuv420p','-c:v','libwebp_anim','-lossless','0','-quality','75','-compression_level','3','-loop','0','sticker.webp']);
      webp=await bytes('sticker.webp');webpInfo=inspectWebp(webp);
      if(webpInfo.width!==512||webpInfo.height!==512||webpInfo.frames<2)throw new Error(JSON.stringify(webpInfo));
      send('asset',{mime:'image/webp',bytes:webp});return webpInfo;
    });
    await test('Preparar OGG/Opus mono de 48 kHz',async()=>{
      await exec(['-i','source.mp4','-vn','-ac','1','-ar','48000','-c:a','libopus','-b:a','64k','audio.ogg']);
      const audio=await bytes('audio.ogg'),text=new TextDecoder().decode(audio.subarray(0,100));
      const marker=new TextEncoder().encode('OpusHead');
      const head=audio.findIndex((_,at)=>marker.every((value,index)=>audio[at+index]===value));
      if(!text.startsWith('OggS')||head<0||audio[head+9]!==1)throw new Error('Contêiner/codec/canais incorretos.');
      send('asset',{mime:'audio/ogg; codecs=opus',bytes:audio});return {bytes:audio.length,codec:'opus',channels:audio[head+9]};
    });
    await test('Criar WebP animado sem perdas',async()=>{
      await exec(['-i','source.mp4','-an','-vf','fps=6,scale=512:512:flags=lanczos,format=bgra','-c:v','libwebp_anim','-lossless','1','-quality','100','-compression_level','3','-loop','0','lossless.webp']);
      const data=await bytes('lossless.webp'),info=inspectWebp(data);if(info.frames<2)throw new Error('Não produziu animação.');return info;
    });
    await test('Ler todos os quadros do WebP pelo FFmpeg.wasm',async()=>{
      const native=await exec(['-i','sticker.webp','-vf','fps=6,format=rgba','-frames:v','6','-f','rawvideo','native.rgba'],false);
      if(native.code!==0)throw new Error(native.log.slice(-1600));
      const data=await bytes('native.rgba'),frames=data.length/(512*512*4);
      if(frames!==(webpInfo?.frames??6))throw new Error(`Esperados ${webpInfo?.frames} quadros; decoder retornou ${frames}. ${native.log.slice(-800)}`);
      return {frames};
    },true);
    if(forceCanvas)tests.push({name:'Ler o WebP animado pelo ImageDecoder no Worker',status:'skipped',detail:'Alternativa Canvas selecionada para este teste.',seconds:0});
    else await test('Ler o WebP animado pelo ImageDecoder no Worker',async()=>{
      if(!webp)throw new Error('WebP não foi produzido.');const decoded=await decodeWithBrowser(webp);
      const byteLength=decoded.raw.length;
      if(JSON.stringify(decoded.frameDurations)!==JSON.stringify(webpInfo?.frameDurations))throw new Error('ImageDecoder alterou os tempos dos quadros.');
      await ffmpeg.writeFile('browser.rgba',decoded.raw);candidateProvided=true;return {frames:decoded.frames,bytes:byteLength,frameDurations:decoded.frameDurations};
    },true);
    await test('Alternativa sem ImageDecoder: quadros estáticos + composição Canvas',async()=>{
      if(!webp)throw new Error('WebP não foi produzido.');
      const frames=[];for await(const frame of decodeWebpFrames(webp))frames.push(frame);
      if(frames.length!==webpInfo?.frames||JSON.stringify(frames.map(frame=>frame.durationMs))!==JSON.stringify(webpInfo.frameDurations))throw new Error('Quadros/tempos não correspondem.');
      let differences:number|null=null;
      if(!forceCanvas && typeof (globalThis as unknown as {ImageDecoder?:unknown}).ImageDecoder==='function') {
        const native=await decodeWithBrowser(webp);differences=0;
        for(let i=0;i<frames.length;i++)for(let at=0;at<frames[i].rgba.length;at++)if(frames[i].rgba[at]!==native.raw[i*512*512*4+at])differences++;
        if(differences)throw new Error(`${differences} componentes diferem do ImageDecoder.`);
      }
      if(!candidateProvided){const raw=new Uint8Array(frames.length*512*512*4);frames.forEach((frame,i)=>raw.set(frame.rgba,i*512*512*4));await ffmpeg.writeFile('browser.rgba',raw);candidateProvided=true;}
      return {frames:frames.length,frameDurations:frames.map(frame=>frame.durationMs),differentPixelComponents:differences};
    });
    await test('Medir SSIM/cor/saturação com quadros decodificados pelo navegador',async()=>{
      await exec(['-i','source.mp4','-an','-vf','fps=6,scale=512:512:flags=lanczos,format=rgba','-frames:v','6','-f','rawvideo','reference.rgba']);
      const normalized='scale=128:128:flags=area,setsar=1,format=yuv444p';
      const filter=`[0:v]${normalized},signalstats,metadata@reference=mode=print:key=lavfi.signalstats.SATAVG[r];[1:v]${normalized},signalstats,metadata@candidate=mode=print:key=lavfi.signalstats.SATAVG[c];[r][c]ssim=shortest=1:repeatlast=0[q]`;
      const result=await exec(['-f','rawvideo','-pixel_format','rgba','-video_size','512x512','-framerate','6','-i','reference.rgba','-f','rawvideo','-pixel_format','rgba','-video_size','512x512','-framerate','6','-i','browser.rgba','-filter_complex',filter,'-map','[q]','-f','null','-']);
      const scores=/SSIM Y:([\d.]+)[^\r\n]*? U:([\d.]+)[^\r\n]*? V:([\d.]+)/.exec(result.log);
      if(!scores||!result.log.includes('SATAVG='))throw new Error('Filtros não informaram as métricas.');
      return {structure:Number(scores[1]),color:(Number(scores[2])+Number(scores[3]))/2,saturationReported:true};
    });
    await test('Pixels do WebP lossless são idênticos ao RGB de referência',async()=>{
      const reference=await bytes('reference.rgba');const decoded=[];for await(const frame of decodeWebpFrames(await bytes('lossless.webp')))decoded.push(frame);
      if(reference.length!==decoded.length*512*512*4)throw new Error('Número de pixels diferente.');
      let different=0;for(let frame=0;frame<decoded.length;frame++)for(let i=0;i<decoded[frame].rgba.length;i++)if(reference[frame*512*512*4+i]!==decoded[frame].rgba[i])different++;
      if(different)throw new Error(`${different} componentes RGB/A diferentes.`);
      return {frames:decoded.length,comparedBytes:reference.length,differentPixelComponents:different};
    });
    for(const file of files)try{await ffmpeg.deleteFile(file);}catch{/* pode não ter sido produzido */}
    const remaining=(await ffmpeg.listDir('/')).filter(entry=>files.includes(entry.name)).map(entry=>entry.name);
    const report={packages:{wrapper:'0.12.15',core:'0.12.10'},capabilities,forcedCanvas:forceCanvas,tests,remainingTemporaryFiles:remaining,seconds:(performance.now()-begun)/1000,failed:tests.some(test=>test.status==='failed'),fullNativeAnimatedDecode:tests.find(test=>test.name.includes('pelo FFmpeg'))?.status==='passed'};
    ffmpeg.terminate();send('done',{report});
  }catch(error){ffmpeg.terminate();send('error',{message:String(error)});}finally{running=false;}
};
