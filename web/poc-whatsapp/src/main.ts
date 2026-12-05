// SPDX-License-Identifier: MPL-2.0
import QRCode from 'qrcode';
import { RecipientCollection } from './recipients';
import { loadSamplePair } from './sample';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const names: Record<string, string> = {
  wasm: 'WASM inicializado', qr: 'QR real gerado', connected: 'Conta conectada',
  restored: 'Sessão recuperada após atualizar', groups: 'Grupos recuperados',
  text: 'Mensagem enviada', webpUpload: 'Upload WebP concluído',
  audioUpload: 'Upload OGG concluído', sound: 'Figurinha sonora enviada',
};
const stages: Record<string, boolean> = {}, lines: string[] = [];
const recipients = new RecipientCollection();
const recipientSelect = $<HTMLSelectElement>('recipient');
const recipientType = $<HTMLSelectElement>('recipientType');
const operationButtons: Record<string, string> = {
  groups: 'groups', sendText: 'sendText', sendSound: 'sendSound',
};

declare global {
  interface Window {
    pilasPocEvidence: () => {
      origin: string; path: string; crossOriginIsolated: boolean;
      stages: Record<string, boolean>; logEntries: number; library: string; bridge: string;
      destinations: { groups: number; contacts: number };
    };
  }
}
window.pilasPocEvidence = () => {
  const { groups, contacts } = recipients.partitions();
  return {
    origin: location.origin, path: location.pathname, crossOriginIsolated,
    stages: { ...stages }, logEntries: lines.length, library: '0.4.1', bridge: '0.28.0',
    destinations: { groups: groups.length, contacts: contacts.length },
  };
};

function renderStages() {
  $('stages').replaceChildren(...Object.entries(names).map(([key, label]) => {
    const li = document.createElement('li');
    li.textContent = `${stages[key] ? '✓' : '○'} ${label}`;
    li.className = stages[key] ? 'passed' : '';
    return li;
  }));
}

function renderRecipients() {
  const previous = recipientSelect.value;
  const { self, groups, contacts } = recipients.partitions();
  const options: (HTMLOptionElement | HTMLOptGroupElement)[] = [new Option(self.name, self.id)];
  for (const [kind, label, items] of [
    ['groups', 'Grupos', groups], ['contacts', 'Contatos', contacts],
  ] as const) {
    if (recipientType.value !== 'all' && recipientType.value !== kind) continue;
    const group = document.createElement('optgroup');
    group.label = `${label} (${items.length})`;
    if (items.length) {
      group.append(...items.map(item => new Option(item.name, item.id)));
    } else {
      const empty = new Option(kind === 'groups' ? 'Nenhum grupo recuperado' : 'Nenhuma conversa disponível', '');
      empty.disabled = true;
      group.append(empty);
    }
    options.push(group);
  }
  recipientSelect.replaceChildren(...options);
  recipientSelect.value = [...recipientSelect.options].some(option => !option.disabled && option.value === previous)
    ? previous : 'self';
  const reset = previous && previous !== 'self' && recipientSelect.value === 'self';
  $('recipientSummary').textContent = `${groups.length} grupo(s) · ${contacts.length} contato(s) disponível(is).${reset ? ' Destino alterado para Você mesmo pelo filtro.' : ''}`;
}

function log(message: string, details?: unknown) {
  const line = `${new Date().toISOString()} ${message}${details ? ' ' + JSON.stringify(details) : ''}`;
  lines.push(line);
  if (lines.length > 500) lines.shift();
  $('log').textContent = lines.join('\n');
  $('log').scrollTop = $('log').scrollHeight;
}

let worker: Worker;
let sessionEpoch = 0;
function setBusy(operation: string, busy: boolean) {
  const id = operationButtons[operation];
  if (id) $<HTMLButtonElement>(id).disabled = busy;
}
function startWorker() {
  sessionEpoch++;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const owner = worker;
  worker.onmessage = async ({ data: { type, data } }) => {
    if (worker !== owner) return;
    if (type === 'log') log(data.message, data.details);
    if (type === 'stage') {
      Object.assign(stages, data);
      renderStages();
      if (data.text) $('status').textContent = 'Mensagem de teste enviada pelo transporte direto.';
      if (data.sound) $('status').textContent = 'Figurinha sonora enviada. Confira no WhatsApp se animação e áudio reproduzem juntos.';
    }
    if (type === 'qr') {
      await QRCode.toCanvas($<HTMLCanvasElement>('qr'), data, { width: 300 });
      $('qr').hidden = false;
      $('qrHint').textContent = 'No celular de teste, abra Aparelhos conectados e escaneie este QR.';
    }
    if (type === 'connection') {
      if (data === 'open' || data === 'close') {
        sessionEpoch++;
        for (const operation of Object.keys(operationButtons)) setBusy(operation, false);
      }
      $('status').textContent = `Conexão: ${data}`;
      if (data === 'open') {
        $('qr').hidden = true;
        $('qrHint').textContent = 'Conta conectada. Os testes de envio ainda precisam ser executados.';
        localStorage.setItem('pilas-poc-autoconnect', '1');
      }
      if (data === 'close') {
        $('qr').hidden = true;
        $('qrHint').textContent = 'Conexão encerrada. Use Conectar para recuperar a sessão local ou gerar outro QR.';
      }
    }
    if (type === 'groups' || type === 'chats') {
      recipients.merge(data, type);
      renderRecipients();
    }
    if (type === 'error') $('status').textContent = `Falha em ${data.command}: ${data.message}`;
    if (type === 'complete') setBusy(data.command, false);
  };
  worker.onerror = event => {
    if (worker !== owner) return;
    log('Erro no Worker.', { message: event.message });
    $('status').textContent = 'O Worker falhou. Consulte o diagnóstico.';
    for (const operation of Object.keys(operationButtons)) setBusy(operation, false);
  };
}
function command(command: string, data?: unknown) {
  setBusy(command, true);
  worker.postMessage({ command, data });
}

let sample: Awaited<ReturnType<typeof loadSamplePair>> | undefined;
let sampleRequest: AbortController | undefined;
let previewUrls: string[] = [];
function discardSample() {
  sampleRequest?.abort();
  sampleRequest = undefined;
  sample = undefined;
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
  $<HTMLImageElement>('sampleImage').removeAttribute('src');
  $<HTMLAudioElement>('sampleAudio').removeAttribute('src');
  $('samplePreview').hidden = true;
  $<HTMLButtonElement>('sample').disabled = false;
}
for (const id of ['webp', 'ogg']) $(id).onchange = () => {
  discardSample();
  $('mediaSource').textContent = 'Arquivos escolhidos por você. Selecione o par WebP e OGG/Opus e confira a duração.';
};
$('sample').onclick = async () => {
  discardSample();
  $<HTMLInputElement>('webp').value = '';
  $<HTMLInputElement>('ogg').value = '';
  const request = new AbortController();
  sampleRequest = request;
  $<HTMLButtonElement>('sample').disabled = true;
  $('mediaSource').textContent = 'Carregando a amostra sintética de três segundos…';
  try {
    const pair = await loadSamplePair(request.signal);
    if (sampleRequest !== request) return;
    sample = pair;
    $<HTMLInputElement>('seconds').value = String(pair.durationMs / 1000);
    previewUrls = [
      URL.createObjectURL(new Blob([new Uint8Array(pair.webp).buffer], { type: 'image/webp' })),
      URL.createObjectURL(new Blob([new Uint8Array(pair.audio).buffer], { type: 'audio/ogg' })),
    ];
    $<HTMLImageElement>('sampleImage').src = previewUrls[0];
    $<HTMLAudioElement>('sampleAudio').src = previewUrls[1];
    $('samplePreview').hidden = false;
    $('mediaSource').textContent = 'Amostra de três segundos pronta: animação e sinal sonoro. Confira o destino e clique em Enviar figurinha sonora de teste.';
    log('Amostra sintética preparada, sem envio.', { webpBytes: pair.webp.byteLength, audioBytes: pair.audio.byteLength, durationMs: pair.durationMs });
  } catch (error) {
    if (sampleRequest === request) {
      $('mediaSource').textContent = 'Não consegui carregar a amostra. Tente novamente ou escolha seus arquivos WebP e OGG/Opus.';
      log('Carregamento da amostra falhou.', { name: error instanceof Error ? error.name : 'Error' });
    }
  } finally {
    if (sampleRequest === request) {
      sampleRequest = undefined;
      $<HTMLButtonElement>('sample').disabled = false;
    }
  }
};

startWorker();
renderStages();
renderRecipients();
$('status').textContent = 'Aguardando inicialização e conexão reais.';
$('initialize').onclick = () => command('initialize');
$('connect').onclick = () => command('connect');
$('disconnect').onclick = () => {
  sessionEpoch++;
  for (const operation of Object.keys(operationButtons)) setBusy(operation, false);
  localStorage.removeItem('pilas-poc-autoconnect');
  command('disconnect');
};
$('groups').onclick = () => command('groups');
recipientType.onchange = renderRecipients;
$('sendText').onclick = () => command('sendText', {
  recipient: recipientSelect.value, text: $<HTMLInputElement>('text').value,
});
$('sendSound').onclick = async () => {
  const epoch = sessionEpoch;
  let dispatched = false;
  setBusy('sendSound', true);
  try {
    const visual = $<HTMLInputElement>('webp').files?.[0];
    const audio = $<HTMLInputElement>('ogg').files?.[0];
    const prepared = sample;
    const recipient = recipientSelect.value;
    const seconds = Number($<HTMLInputElement>('seconds').value);
    if ((!visual || !audio) && !prepared) {
      $('status').textContent = 'Escolha WebP e OGG para o teste ou carregue a amostra.';
      return;
    }
    if ((visual?.size ?? prepared!.webp.byteLength) > 1_000_000 || (audio?.size ?? prepared!.audio.byteLength) > 16 * 1024 * 1024) {
      $('status').textContent = 'Os arquivos ultrapassam os limites do teste.';
      return;
    }
    const webp = visual ? await visual.arrayBuffer() : new Uint8Array(prepared!.webp).buffer;
    const ogg = audio ? await audio.arrayBuffer() : new Uint8Array(prepared!.audio).buffer;
    if (epoch !== sessionEpoch) return;
    $('status').textContent = 'Enviando figurinha sonora: upload do WebP e do OGG/Opus…';
    command('sendSound', { recipient, webp, ogg, seconds });
    dispatched = true;
  } catch {
    if (epoch === sessionEpoch) $('status').textContent = 'Não consegui ler os arquivos para o envio. Escolha os arquivos novamente.';
  } finally {
    if (!dispatched && epoch === sessionEpoch) setBusy('sendSound', false);
  }
};
$('clear').onclick = async () => {
  sessionEpoch++;
  for (const operation of Object.keys(operationButtons)) setBusy(operation, false);
  worker.terminate();
  localStorage.removeItem('pilas-poc-autoconnect');
  const req = indexedDB.deleteDatabase('figurinhas-pilas-whatsapp-poc-v1');
  req.onsuccess = () => {
    for (const key of Object.keys(stages)) delete stages[key];
    recipients.clear();
    recipientType.value = 'all';
    renderStages();
    renderRecipients();
    for (const operation of Object.keys(operationButtons)) setBusy(operation, false);
    $('qr').hidden = true;
    $('status').textContent = 'Dados locais apagados.';
    log('Sessão local removida por ação explícita.');
    startWorker();
  };
  req.onerror = () => { $('status').textContent = 'Não consegui apagar o IndexedDB.'; startWorker(); };
  req.onblocked = () => { $('status').textContent = 'Feche as outras abas desta prova para apagar os dados.'; };
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(lines.join('\n')); }
  catch { $('status').textContent = 'Não consegui copiar. Selecione o texto do diagnóstico para copiar manualmente.'; }
};
window.addEventListener('pagehide', discardSample);
if (localStorage.getItem('pilas-poc-autoconnect') === '1') command('connect', { restoreAfterNavigation: true });
