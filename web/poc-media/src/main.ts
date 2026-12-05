// SPDX-License-Identifier: MPL-2.0
import './style.css';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const run = $<HTMLButtonElement>('run'), cancel = $<HTMLButtonElement>('cancel'), download = $<HTMLButtonElement>('download');
const status = $('status'), log = $('log'), results = $('results'), previews = $('previews'), progress = $<HTMLProgressElement>('progress');
let worker: Worker | undefined, report: unknown, urls: string[] = [];
let ticks = 0; setInterval(() => { ticks++; }, 50);
const clearPreviews = () => { urls.forEach(URL.revokeObjectURL); urls = []; previews.replaceChildren(); };
run.onclick = () => {
  worker?.terminate(); clearPreviews(); report = undefined; log.textContent = ''; results.replaceChildren();
  run.disabled = true; cancel.disabled = false; download.disabled = true; progress.value = 0;
  const begun = ticks;
  worker = new Worker(new URL('./media.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = event => {
    const data = event.data;
    if (data.type === 'log') { log.textContent += data.message + '\n'; if (log.textContent.length > 100000) log.textContent = log.textContent.slice(-100000); }
    if (data.type === 'step') status.textContent = data.message;
    if (data.type === 'progress') progress.value = Math.min(1, Math.max(0, data.progress));
    if (data.type === 'asset') {
      const url = URL.createObjectURL(new Blob([data.bytes], {type:data.mime})); urls.push(url);
      const media = document.createElement(data.mime === 'image/webp' ? 'img' : 'audio');
      media.src = url; if (media instanceof HTMLAudioElement) media.controls = true;
      else media.alt = 'WebP animado 512 × 512 gerado no navegador'; previews.append(media);
    }
    if (data.type === 'done') {
      report = { ...data.report, page: { origin: location.origin, crossOriginIsolated, sharedArrayBuffer: typeof SharedArrayBuffer, mainThreadTicks: ticks - begun } };
      (window as unknown as {mediaReport: unknown}).mediaReport = report;
      const pre = document.createElement('pre'); pre.textContent = JSON.stringify(report, null, 2); results.append(pre);
      status.textContent = data.report.tests.some((test: {status:string}) => test.status !== 'passed') ? 'Prova concluída com limitações registradas abaixo.' : 'Prova concluída.';
      run.disabled = false; cancel.disabled = true; download.disabled = false; worker?.terminate(); worker = undefined;
    }
    if (data.type === 'error') { status.textContent = data.message; run.disabled = false; cancel.disabled = true; }
    if (data.type === 'cancelled') finishCancellation();
  };
  worker.onerror = event => { status.textContent = `Falha ao carregar Worker: ${event.message}`; run.disabled = false; cancel.disabled = true; };
  worker.postMessage({type:'run', coreBase: new URL('./vendor/ffmpeg-core/', location.href).href, forceCanvas: $<HTMLInputElement>('forceCanvas').checked});
};
function finishCancellation() { worker?.terminate(); worker = undefined; clearPreviews(); status.textContent = 'Cancelado. Worker e memória de processamento liberados.'; run.disabled = false; cancel.disabled = true; }
cancel.onclick = () => {
  const active = worker; cancel.disabled = true; active?.postMessage({type:'cancel'});
  // Dar ao Worker a oportunidade de encerrar explicitamente o core aninhado.
  setTimeout(() => { if (worker === active) finishCancellation(); }, 300);
};
download.onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type:'application/json'}));
  const a = document.createElement('a'); a.href = url; a.download = 'pilas-midia-wasm.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
window.addEventListener('pagehide', () => { worker?.terminate(); clearPreviews(); });
