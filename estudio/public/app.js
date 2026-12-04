// SPDX-License-Identifier: MPL-2.0
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`;

const el = {
  connPill: $('#connPill'), connPillText: $('#connPillText'), connDot: $('#connDot'),
  openFolderBtn: $('#openFolderBtn'), toolsBanner: $('#toolsBanner'),
  dropzone: $('#dropzone'), fileInput: $('#fileInput'), uploadLoading: $('#uploadLoading'),
  editor: $('#editor'), stageWrap: $('#stageWrap'), stage: $('#stage'), video: $('#video'),
  cropOverlay: $('#cropOverlay'), cropBox: $('#cropBox'), cropHandle: $('#cropHandle'),
  previewPlayBtn: $('#previewPlayBtn'), cropHintText: $('#cropHintText'), centerCropBtn: $('#centerCropBtn'),
  stickerName: $('#stickerName'), stickerPackName: $('#stickerPackName'), stickerPublisher: $('#stickerPublisher'),
  fitToggle: $('#fitToggle'), fileInfo: $('#fileInfo'),
  noAudioWarning: $('#noAudioWarning'), createBtn: $('#createBtn'), resetBtn: $('#resetBtn'),
  timeline: $('#timeline'), timelineSelection: $('#timelineSelection'), tlStart: $('#tlStart'), tlEnd: $('#tlEnd'),
  timelinePlayhead: $('#timelinePlayhead'), clipLengthBadge: $('#clipLengthBadge'),
  startTime: $('#startTime'), endTime: $('#endTime'), timelineHint: $('#timelineHint'),
  createProgress: $('#createProgress'), progressText: $('#progressText'), createError: $('#createError'),
  librarySub: $('#librarySub'), refreshLibraryBtn: $('#refreshLibraryBtn'),
  libraryEmpty: $('#libraryEmpty'), libraryGrid: $('#libraryGrid'),
  connectionCard: $('#connectionCard'), connOffline: $('#connOffline'), connConnecting: $('#connConnecting'),
  connConnected: $('#connConnected'), connTitle: $('#connTitle'), qrPlaceholder: $('#qrPlaceholder'),
  qrImage: $('#qrImage'), cancelConnectBtn: $('#cancelConnectBtn'), connectBtn: $('#connectBtn'),
  sessionHint: $('#sessionHint'), connectedName: $('#connectedName'), connectedPhone: $('#connectedPhone'),
  disconnectBtn: $('#disconnectBtn'), logoutBtn: $('#logoutBtn'), connError: $('#connError'),
  autoConnect: $('#autoConnect'), sendCard: $('.send-card'), selectedBadge: $('#selectedBadge'),
  sendSub: $('#sendSub'), sendEmpty: $('#sendEmpty'), sendPanel: $('#sendPanel'), selectedList: $('#selectedList'),
  recipientSelect: $('#recipientSelect'), refreshRecipientsBtn: $('#refreshRecipientsBtn'), recipientHint: $('#recipientHint'),
  sendBtn: $('#sendBtn'), sendBtnText: $('#sendBtnText'), sendHint: $('#sendHint'),
  modal: $('#modal'), modalClose: $('#modalClose'), modalImage: $('#modalImage'), modalTitle: $('#modalTitle'),
  modalMeta: $('#modalMeta'), modalAudio: $('#modalAudio'), modalSelectBtn: $('#modalSelectBtn'),
  modalSendBtn: $('#modalSendBtn'), modalDeleteBtn: $('#modalDeleteBtn'), toasts: $('#toasts'),
  creationTabs: $('#creationTabs'), videoMode: $('#videoMode'), pairMode: $('#pairMode'),
  advancedPanel: $('#advancedPanel'), advancedReset: $('#advancedReset'), advancedMode: $('#advancedMode'), advancedPriority: $('#advancedPriority'),
  advancedMaxBytes: $('#advancedMaxBytes'), advancedInputWidth: $('#advancedInputWidth'), advancedInputHeight: $('#advancedInputHeight'),
  advancedOutputWidth: $('#advancedOutputWidth'), advancedOutputHeight: $('#advancedOutputHeight'), advancedFps: $('#advancedFps'),
  advancedQuality: $('#advancedQuality'), advancedMinQuality: $('#advancedMinQuality'), advancedEffort: $('#advancedEffort'),
  advancedAutoFit: $('#advancedAutoFit'), advancedAutoFitRow: $('#advancedAutoFitRow'), advancedModeHint: $('#advancedModeHint'),
  advancedAudioBitrate: $('#advancedAudioBitrate'), advancedAudioChannels: $('#advancedAudioChannels'), advancedAudioVolume: $('#advancedAudioVolume'),
  pairWebpInput: $('#pairWebpInput'), pairAudioInput: $('#pairAudioInput'), pairImage: $('#pairImage'), pairImageWrap: $('#pairImageWrap'),
  pairAudio: $('#pairAudio'), pairWebpInfo: $('#pairWebpInfo'), pairAudioInfo: $('#pairAudioInfo'), pairDurationHint: $('#pairDurationHint'),
  pairName: $('#pairName'), pairPreserveMetadata: $('#pairPreserveMetadata'), pairPackName: $('#pairPackName'), pairPublisher: $('#pairPublisher'),
  pairCreateBtn: $('#pairCreateBtn'), pairProgress: $('#pairProgress'), pairProgressText: $('#pairProgressText'), pairError: $('#pairError'),
  activityLog: $('#activityLog'), activityLogCount: $('#activityLogCount'), activityLogFollow: $('#activityLogFollow'),
  activityLogCopy: $('#activityLogCopy'), activityLogClear: $('#activityLogClear'), activityLogStatus: $('#activityLogStatus'),
  activityLogList: $('#activityLogList'), activityLogEmpty: $('#activityLogEmpty'),
};

const state = {
  status: null, statusBusy: false, statusErrorShown: false,
  library: [], libraryLoading: false, libraryLoaded: false,
  selected: new Set(), upload: null, uploading: false, creating: false, sending: false,
  recipients: [], recipientsLoaded: false, recipientsLoading: false, recipientsError: '', recipient: 'self', recipientsVersion: 0,
  recipientAccount: null, recipientOptionsKey: '',
  clip: { start: 0, end: 0 }, crop: { left: 0, top: 0, side: 1 }, fit: 'cortar',
  previewItem: null, progressTimer: null, autoBusy: false,
  metadataEdited: { packName: false, publisher: false },
  creationMode: 'video',
  pair: { webp: null, audio: null, webpUrl: '', audioUrl: '', uploads: {}, uploadProgress: {},
    metadataEdited: { packName: false, publisher: false }, audioDuration: 0, width: 0, height: 0 },
  logs: { entries: [], clientEntries: [], ids: new Set(), cursor: 0, version: 0, timer: null, controller: null, busy: false, clientId: 0 },
};

// ------------------------------------------------------------------ utilidades
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const esc = (value) => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const formatBytes = (bytes) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const formatMs = (ms) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
const frameRateLabel = (item) => item.frames > 1 && item.durationMs > 0
  ? `~${(item.frames * 1000 / item.durationMs).toFixed(1).replace('.', ',')} fps` : '';
const formatTime = (seconds) => {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = (total - minutes * 60).toFixed(1).padStart(4, '0').replace('.', ',');
  return `${minutes}:${rest}`;
};
const formatDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }
  catch { return ''; }
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function toast(message, type = 'success', duration = 4200) {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  el.toasts.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 220);
  }, duration);
}

function setButtonBusy(button, busy) {
  button.classList.toggle('is-busy', busy);
  button.disabled = busy;
}

async function api(path, options = {}) {
  const opts = { ...options };
  if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof Blob) && !(opts.body instanceof FormData)) {
    opts.headers = { 'Content-Type': 'application/json', ...(opts.headers ?? {}) };
    opts.body = JSON.stringify(opts.body);
  }
  let response;
  try { response = await fetch(path, opts); }
  catch (error) {
    if (error?.name === 'AbortError') throw error;
    const message = 'Não consegui falar com o Criador de Figurinhas. A janela dele ainda está aberta?';
    if (!path.startsWith('/api/logs')) clientLog('error', message, {request:path});
    throw new Error(message);
  }
  let data = null;
  try { data = await response.json(); } catch { /* resposta sem JSON */ }
  if (!response.ok) {
    const message = data?.error || `O programa respondeu com erro ${response.status}.`;
    if (!path.startsWith('/api/logs')) clientLog('error', message, {request:path,status:response.status});
    throw new Error(message);
  }
  return data;
}

const findItem = (id) => state.library.find(item => item.id === id);

// ------------------------------------------------------------------ log retrátil
const logCategories = {conversion:'Conversão',connection:'Conexão',import:'Importação',upload:'Upload',system:'Sistema',send:'Envio'};
const logLevels = {debug:'detalhe',info:'info',warn:'aviso',error:'erro'};
function logTime(at) {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? String(at || '') : date.toLocaleTimeString('pt-BR', {hour12:false});
}
function logDetails(details) {
  if (details === undefined || details === null) return '';
  if (typeof details === 'string') return details;
  try { return JSON.stringify(details); } catch { return String(details); }
}
function appendLogEntries(entries) {
  let added = 0;
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const key = `${entry.client ? 'client' : 'server'}:${entry.id}`;
    if (state.logs.ids.has(key)) continue;
    state.logs.ids.add(key);
    const safe = { ...entry, key };
    state.logs.entries.push(safe);
    const row = document.createElement('div');
    row.className = `activity-log-entry log-${['debug','info','warn','error'].includes(entry.level) ? entry.level : 'info'}`;
    const head = document.createElement('div'); head.className = 'log-entry-head';
    for (const [className, text] of [['log-time',logTime(entry.at)],['log-category',logCategories[entry.category] || String(entry.category || 'Sistema')],['log-level',logLevels[entry.level] || 'info']]) {
      const span = document.createElement('span'); span.className = className; span.textContent = text; head.appendChild(span);
    }
    const message = document.createElement('p'); message.className = 'log-message'; message.textContent = String(entry.message || '');
    row.append(head,message);
    const detail = logDetails(entry.details);
    if (detail) { const pre = document.createElement('pre'); pre.className = 'log-details'; pre.textContent = detail; row.appendChild(pre); }
    fragment.appendChild(row); added++;
  }
  if (!added) return;
  el.activityLogList.appendChild(fragment);
  while (state.logs.entries.length > 1000) {
    state.logs.ids.delete(state.logs.entries.shift().key);
    el.activityLogList.firstElementChild?.remove();
  }
  el.activityLogCount.textContent = String(state.logs.entries.length);
  el.activityLogEmpty.classList.toggle('hidden', state.logs.entries.length > 0);
  if (el.activityLogFollow.checked) el.activityLogList.scrollTop = el.activityLogList.scrollHeight;
}
function resetLogView() {
  state.logs.entries = []; state.logs.ids.clear();
  el.activityLogList.replaceChildren();
  el.activityLogCount.textContent = '0';
  el.activityLogEmpty.classList.remove('hidden');
}
function clientLog(level, message, details) {
  const entry = {id:++state.logs.clientId,at:new Date().toISOString(),category:'system',level,message,details,client:true};
  state.logs.clientEntries.push(entry);
  if (state.logs.clientEntries.length > 1000) state.logs.clientEntries.shift();
  if (el.activityLog.open) appendLogEntries([entry]);
}
function stopLogPolling() {
  clearTimeout(state.logs.timer);
  state.logs.controller?.abort();
  state.logs.controller = null;
  state.logs.version++;
  state.logs.busy = false;
}
async function pollLogs(version, initial = false) {
  if (!el.activityLog.open || version !== state.logs.version || state.logs.busy) return;
  state.logs.busy = true;
  const controller = new AbortController(); state.logs.controller = controller;
  try {
    const data = await api(`/api/logs?after=${state.logs.cursor}`, {signal:controller.signal});
    if (version !== state.logs.version || !el.activityLog.open) return;
    const entries = Array.isArray(data?.entries) ? data.entries : [];
    if (initial && entries.length) {
      resetLogView();
      appendLogEntries([...entries,...state.logs.clientEntries].sort((a,b) => new Date(a.at).getTime() - new Date(b.at).getTime()));
    } else appendLogEntries(entries);
    if (Number.isFinite(data?.latestCursor)) state.logs.cursor = Math.max(0, data.latestCursor);
    el.activityLogStatus.textContent = 'Atualizando enquanto aberto. As etapas continuam sendo registradas com este painel fechado.';
  } catch (error) {
    if (version !== state.logs.version || error?.name === 'AbortError') return;
    el.activityLogStatus.textContent = 'Não consegui consultar o log. Vou tentar novamente enquanto o painel estiver aberto.';
  } finally {
    if (version === state.logs.version) {
      state.logs.busy = false; state.logs.controller = null;
      if (el.activityLog.open) state.logs.timer = setTimeout(() => { void pollLogs(version); }, 1000);
    }
  }
}
function openActivityLog() {
  stopLogPolling();
  if (!el.activityLog.open) return;
  state.logs.cursor = 0;
  resetLogView();
  appendLogEntries(state.logs.clientEntries);
  void pollLogs(state.logs.version, true);
}
async function clearActivityLog() {
  stopLogPolling();
  el.activityLogClear.disabled = true;
  try {
    await api('/api/logs', {method:'DELETE'});
    state.logs.clientEntries = []; state.logs.cursor = 0;
    resetLogView();
    el.activityLogStatus.textContent = 'Log limpo. Novas etapas aparecerão aqui.';
  } catch {
    el.activityLogStatus.textContent = 'Não consegui limpar o log. O histórico foi mantido.';
  } finally {
    el.activityLogClear.disabled = false;
    if (el.activityLog.open) void pollLogs(state.logs.version);
  }
}
async function copyActivityLog() {
  const text = state.logs.entries.map(entry => `${logTime(entry.at)} [${logCategories[entry.category] || entry.category}] ${logLevels[entry.level] || entry.level}: ${entry.message}${entry.details === undefined ? '' : ` | ${logDetails(entry.details)}`}`).join('\n');
  try { await navigator.clipboard.writeText(text); el.activityLogStatus.textContent = 'Log copiado.'; }
  catch { el.activityLogStatus.textContent = 'O navegador não permitiu copiar o log.'; }
}

// ------------------------------------------------------------------ conexão
function applyStickerDefaults(defaults) {
  if (!defaults || typeof defaults !== 'object') return;
  for (const [key, input] of [['packName', el.stickerPackName], ['publisher', el.stickerPublisher]]) {
    if (!state.metadataEdited[key] && document.activeElement !== input && typeof defaults[key] === 'string') {
      input.value = defaults[key].slice(0, input.maxLength);
    }
  }
  for (const [key, input] of [['packName', el.pairPackName], ['publisher', el.pairPublisher]]) {
    if (!state.pair.metadataEdited[key] && document.activeElement !== input && typeof defaults[key] === 'string') {
      input.value = defaults[key].slice(0, input.maxLength);
    }
  }
}

function applyStatus(status) {
  if (!status) return;
  applyStickerDefaults(status.stickerDefaults);
  const wasConnected = isConnected();
  const previousAccount = state.status?.me?.phone;
  state.status = status;
  const connected = status.state === 'connected';
  const connecting = status.state === 'connecting';
  if ((!connected && wasConnected) || (connected && (!wasConnected || previousAccount !== status.me?.phone))) {
    state.recipientsVersion++;
    state.recipients = [];
    state.recipientsLoaded = false;
    state.recipientsLoading = false;
    state.recipientsError = '';
  }
  if (connected && status.me?.phone) {
    if (state.recipientAccount && state.recipientAccount !== status.me.phone) {
      state.recipient = 'self';
      toast('A conta mudou. O destino voltou para “Você mesmo”.', 'info');
    }
    state.recipientAccount = status.me.phone;
  }

  el.connPill.classList.remove('online', 'connecting', 'offline');
  el.connDot.classList.remove('online', 'connecting', 'offline');
  el.connPill.classList.add(connected ? 'online' : connecting ? 'connecting' : 'offline');
  el.connDot.classList.add(connected ? 'online' : connecting ? 'connecting' : 'offline');
  el.connPillText.textContent = connected ? 'Conectado' : connecting ? (status.qr ? 'Escaneie o QR' : 'Conectando…') : 'Desconectado';
  el.connPill.title = connected ? 'WhatsApp conectado' : 'Ir para a conexão';

  el.connOffline.classList.toggle('hidden', connected || connecting);
  el.connConnecting.classList.toggle('hidden', !connecting);
  el.connConnected.classList.toggle('hidden', !connected);

  if (connected) {
    el.connectedName.textContent = status.me?.name || 'Conectado';
    el.connectedPhone.textContent = status.me?.phone || '';
    el.connectedPhone.classList.toggle('hidden', !status.me?.phone);
  } else if (connecting) {
    const hasQr = typeof status.qr === 'string' && status.qr.startsWith('data:image/');
    el.connTitle.textContent = hasQr ? 'Escaneie o QR code' : 'Conectando ao WhatsApp…';
    el.qrImage.hidden = !hasQr;
    el.qrPlaceholder.hidden = hasQr;
    if (hasQr && el.qrImage.getAttribute('src') !== status.qr) el.qrImage.src = status.qr;
    if (!hasQr) el.qrImage.removeAttribute('src');
  } else {
    el.sessionHint.textContent = status.hasSession
      ? 'Sua sessão está salva: reconectar não pede QR de novo.'
      : 'Na primeira vez, escaneie o QR com o celular.';
  }

  if (status.error) {
    el.connError.textContent = status.error;
    el.connError.classList.remove('hidden');
  } else {
    el.connError.classList.add('hidden');
  }

  if (!state.autoBusy && document.activeElement !== el.autoConnect) el.autoConnect.checked = !!status.autoConnect;

  if (status.tools?.checked && status.tools.problems?.length) {
    el.toolsBanner.textContent = `O FFmpeg precisa de atenção: ${status.tools.problems.join(' ')}`;
    el.toolsBanner.classList.remove('hidden');
  } else {
    el.toolsBanner.classList.add('hidden');
  }

  if (connected) {
    if (!state.recipientsLoaded && !state.recipientsLoading) void loadRecipients();
  } else {
    state.recipients = [];
    state.recipientsLoaded = false;
  }
  updateSendUI();
}

async function refreshStatus() {
  if (state.statusBusy) return;
  state.statusBusy = true;
  try {
    applyStatus(await api('/api/status'));
    state.statusErrorShown = false;
  } catch (error) {
    if (!state.statusErrorShown) {
      state.statusErrorShown = true;
      toast(error.message, 'error', 6000);
    }
  } finally {
    state.statusBusy = false;
  }
}

async function postStatus(path) {
  try { applyStatus(await api(path, { method: 'POST' })); }
  catch (error) { toast(error.message, 'error'); }
}

// ------------------------------------------------------------------ biblioteca
function cardTemplate(item) {
  const selected = state.selected.has(item.id);
  return `<article class="sticker-card${selected ? ' selected' : ''}" data-id="${esc(item.id)}" tabindex="0" role="button" aria-pressed="${selected}" aria-label="Selecionar ${esc(item.title)}">
    <div class="sticker-thumb">
      <img src="${esc(item.thumbUrl)}" alt="" loading="lazy" draggable="false">
      <span class="pick-check">${icon('check')}</span>
      <span class="duration-chip">${icon('clock')}${formatMs(item.durationMs)}</span>
      <span class="audio-chip${item.hasAudio ? '' : ' muted'}" title="${item.hasAudio ? 'Com som' : 'Sem som'}">${icon(item.hasAudio ? 'volume' : 'mute')}</span>
      <span class="sticker-tools">
        <button class="sticker-tool" type="button" data-action="preview" title="Ver e ouvir">${icon('play')}</button>
        <button class="sticker-tool danger" type="button" data-action="delete" title="Apagar">${icon('trash')}</button>
      </span>
    </div>
    <div class="sticker-card-body">
      <span class="sticker-name">${esc(item.title)}</span>
      <span class="sticker-meta">${formatDate(item.createdAt)} · ${formatBytes(item.bytes)}${frameRateLabel(item) ? ` · ${frameRateLabel(item)}` : ''}${item.hasAudio ? '' : ' · sem som'}</span>
    </div>
  </article>`;
}

function renderLibrary() {
  const count = state.library.length;
  el.librarySub.textContent = count
    ? `${plural(count, 'figurinha', 'figurinhas')} na pasta saida/`
    : 'A pasta saida/ está vazia.';
  el.libraryEmpty.classList.toggle('hidden', count > 0);
  el.libraryGrid.innerHTML = state.library.map(cardTemplate).join('');
  syncSelectionUI();
}

function syncSelectionUI() {
  $$('.sticker-card', el.libraryGrid).forEach(card => {
    const on = state.selected.has(card.dataset.id);
    card.classList.toggle('selected', on);
    card.setAttribute('aria-pressed', String(on));
  });
  updateSendUI();
  if (state.previewItem) el.modalSelectBtn.textContent = state.selected.has(state.previewItem.id) ? 'Remover' : 'Selecionar';
}

async function loadLibrary() {
  if (state.libraryLoading) return;
  state.libraryLoading = true;
  el.refreshLibraryBtn.classList.add('spinning');
  try {
    const data = await api('/api/library');
    state.library = Array.isArray(data.items) ? data.items : [];
    const available = new Set(state.library.map(item => item.id));
    for (const id of [...state.selected]) if (!available.has(id)) state.selected.delete(id);
    state.libraryLoaded = true;
    renderLibrary();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    state.libraryLoading = false;
    el.refreshLibraryBtn.classList.remove('spinning');
  }
}

function toggleSelect(id) {
  if (!findItem(id)) return;
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  syncSelectionUI();
}

// ------------------------------------------------------------------ destino
const isConnected = () => state.status?.state === 'connected';

function recipientName(id = state.recipient) {
  if (id === 'self') return 'Você mesmo';
  return state.recipients.find(item => item.id === id)?.name ?? 'esse destino';
}

function renderRecipients() {
  const items = state.recipients.length ? state.recipients : [{ id: 'self', name: 'Você mesmo', kind: 'self' }];
  const optionsKey = JSON.stringify([items, state.recipient]);
  if (state.recipientOptionsKey !== optionsKey) {
    state.recipientOptionsKey = optionsKey;
    el.recipientSelect.innerHTML = items.map(item =>
      `<option value="${esc(item.id)}">${esc(item.name)}${item.kind === 'group' ? ' · grupo' : ''}</option>`).join('');
    if (!items.some(item => item.id === state.recipient)) {
      const missing = new Option('Destino indisponível — escolha outro', state.recipient, false, true);
      missing.disabled = true;
      el.recipientSelect.add(missing);
    }
  }
  el.recipientSelect.value = state.recipient;
  el.recipientSelect.disabled = state.sending || state.recipientsLoading || !isConnected();
  el.refreshRecipientsBtn.disabled = state.sending || state.recipientsLoading || !isConnected();
  el.refreshRecipientsBtn.classList.toggle('spinning', state.recipientsLoading);
  const groups = state.recipients.filter(item => item.kind === 'group').length;
  el.recipientHint.textContent = !isConnected()
    ? 'Conecte para escolher o destino.'
    : state.recipientsError
      ? 'Não consegui atualizar os grupos. Toque em atualizar para tentar de novo.'
    : state.recipientsLoading
      ? 'Buscando seus grupos…'
    : groups
      ? `“Você mesmo” vem como padrão · ${plural(groups, 'grupo disponível', 'grupos disponíveis')}`
      : '“Você mesmo” vem como padrão. Nenhum grupo encontrado.';
}

async function loadRecipients(force = false) {
  if (!isConnected() || state.recipientsLoading) { renderRecipients(); return; }
  const version = state.recipientsVersion;
  state.recipientsLoading = true;
  state.recipientsError = '';
  renderRecipients();
  try {
    const data = await api(`/api/recipients${force ? '?refresh=1' : ''}`);
    if (version !== state.recipientsVersion || !isConnected()) return;
    const items = Array.isArray(data.items) ? data.items : [];
    state.recipients = items.some(item => item.id === 'self')
      ? items
      : [{ id: 'self', name: 'Você mesmo', kind: 'self' }, ...items];
    state.recipientsLoaded = true;
  } catch (error) {
    if (version !== state.recipientsVersion) return;
    state.recipientsLoaded = true;
    state.recipientsError = error.message;
    if (force) toast(error.message, 'error');
  } finally {
    if (version === state.recipientsVersion) {
      state.recipientsLoading = false;
      updateSendUI();
    }
  }
}

const recipientAvailable = () => state.recipient === 'self' || state.recipients.some(item => item.id === state.recipient);

function updateSendUI() {
  const selectedItems = state.library.filter(item => state.selected.has(item.id));
  const count = selectedItems.length;
  const connected = isConnected();

  el.selectedBadge.textContent = String(count);
  el.sendCard.classList.toggle('has-selection', count > 0);
  el.sendSub.textContent = count ? plural(count, 'selecionada', 'selecionadas') : 'Escolha na biblioteca.';
  el.sendEmpty.classList.toggle('hidden', count > 0);
  el.sendPanel.classList.toggle('hidden', count === 0);
  el.sendBtn.classList.toggle('is-busy', state.sending);

  if (count) {
    el.selectedList.innerHTML = selectedItems.map(item => `<span class="selected-chip" title="${esc(item.title)}">
      <img src="${esc(item.thumbUrl)}" alt="">
      <button type="button" data-remove="${esc(item.id)}" aria-label="Tirar ${esc(item.title)} da seleção">${icon('close')}</button>
    </span>`).join('');
    el.sendBtnText.textContent = `Enviar ${plural(count, 'figurinha', 'figurinhas')}`;
  }

  el.sendBtn.disabled = state.sending || count === 0 || !connected || !recipientAvailable();
  if (!connected) el.sendHint.textContent = 'Conecte o WhatsApp para enviar.';
  else if (!recipientAvailable()) el.sendHint.textContent = 'Escolha um destino disponível antes de enviar.';
  else el.sendHint.textContent = count ? `Elas chegam em “${recipientName()}”.` : '';
  el.sendHint.classList.toggle('attention', !connected && count > 0);
  if (state.previewItem) {
    el.modalSendBtn.disabled = !connected || state.sending || !recipientAvailable();
    el.modalSendBtn.textContent = `Enviar para “${recipientName()}”`;
  }
  renderRecipients();
}

// ------------------------------------------------------------------ envio
async function sendStickers(ids) {
  if (!ids.length || state.sending) return false;
  if (!isConnected()) {
    toast('Conecte o WhatsApp antes de enviar.', 'info');
    return false;
  }
  if (!recipientAvailable()) {
    toast('Escolha um destino disponível antes de enviar.', 'info');
    return false;
  }
  const recipientId = state.recipient;
  const destinationName = recipientName(recipientId);
  state.sending = true;
  updateSendUI();
  try {
    const result = await api('/api/send', { method: 'POST', body: { ids, recipientId } });
    const destination = result.recipient?.name || destinationName;
    const failedIds = new Set((result.failed ?? []).map(failure => failure.id));
    for (const id of ids) if (!failedIds.has(id)) state.selected.delete(id);
    syncSelectionUI();
    if (result.sent) toast(result.sent === 1 ? `Figurinha enviada para “${destination}”.` : `${result.sent} figurinhas enviadas para “${destination}”.`);
    if (result.failed?.length) toast(result.failed[0].error || 'Alguma figurinha não foi enviada.', 'error');
    return result.sent > 0 && (result.failed?.length ?? 0) === 0;
  } catch (error) {
    toast(error.message, 'error');
    if (/destino/i.test(error.message || '')) void loadRecipients(true);
    return false;
  } finally {
    state.sending = false;
    updateSendUI();
  }
}

async function removeSticker(item) {
  if (!item) return;
  if (!window.confirm(`Apagar “${item.title}”? A figurinha sai da pasta e não tem como voltar.`)) return;
  try {
    await api(`/api/stickers/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    state.selected.delete(item.id);
    state.library = state.library.filter(entry => entry.id !== item.id);
    renderLibrary();
    closeModal();
    toast('Figurinha apagada.');
  } catch (error) {
    toast(error.message, 'error');
  }
}

// ------------------------------------------------------------------ modal
function openPreview(item) {
  if (!item) return;
  state.previewItem = item;
  el.modalImage.src = item.webpUrl;
  el.modalImage.alt = item.title;
  el.modalTitle.textContent = item.title;
  el.modalMeta.textContent = `${formatMs(item.durationMs)} · ${formatBytes(item.bytes)}${frameRateLabel(item) ? ` · ${item.frames} quadros · ${frameRateLabel(item)} em média` : ''} · ${item.hasAudio ? 'com som' : 'sem som'}${item.packName ? ` · Nome: ${item.packName}` : ''}${item.publisher ? ` · Autor: ${item.publisher}` : ''}`;
  if (item.hasAudio && item.oggUrl) {
    el.modalAudio.src = item.oggUrl;
    el.modalAudio.hidden = false;
    el.modalAudio.currentTime = 0;
    el.modalAudio.play().catch(() => {});
  } else {
    el.modalAudio.pause();
    el.modalAudio.removeAttribute('src');
    el.modalAudio.load();
    el.modalAudio.hidden = true;
  }
  el.modalSelectBtn.textContent = state.selected.has(item.id) ? 'Remover' : 'Selecionar';
  el.modalSendBtn.disabled = !isConnected() || state.sending || !recipientAvailable();
  el.modalSendBtn.textContent = `Enviar para “${recipientName()}”`;
  el.modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  if (el.modal.getAttribute('aria-hidden') === 'true') return;
  el.modal.setAttribute('aria-hidden', 'true');
  el.modalAudio.pause();
  el.modalAudio.removeAttribute('src');
  el.modalImage.removeAttribute('src');
  state.previewItem = null;
  document.body.style.overflow = '';
}

// ------------------------------------------------------------------ conexão: ações
el.connectBtn.addEventListener('click', () => postStatus('/api/connect'));
el.cancelConnectBtn.addEventListener('click', () => postStatus('/api/disconnect'));
el.disconnectBtn.addEventListener('click', () => postStatus('/api/disconnect'));
el.logoutBtn.addEventListener('click', async () => {
  if (!window.confirm('Sair da conta? Você vai precisar escanear o QR code de novo.')) return;
  try {
    applyStatus(await api('/api/logout', { method: 'POST' }));
    toast('Conta desconectada deste programa.', 'info');
  } catch (error) { toast(error.message, 'error'); }
});
el.autoConnect.addEventListener('change', async () => {
  state.autoBusy = true;
  try {
    applyStatus(await api('/api/settings', { method: 'POST', body: { autoConnect: el.autoConnect.checked } }));
  } catch (error) {
    el.autoConnect.checked = !el.autoConnect.checked;
    toast(error.message, 'error');
  } finally {
    state.autoBusy = false;
  }
});
el.connPill.addEventListener('click', () => {
  el.connectionCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
});
el.openFolderBtn.addEventListener('click', async () => {
  try { await api('/api/open-folder', { method: 'POST' }); toast('Abrindo a pasta da biblioteca…', 'info', 2200); }
  catch (error) { toast(error.message, 'error'); }
});

// ------------------------------------------------------------------ biblioteca: eventos
el.refreshLibraryBtn.addEventListener('click', () => loadLibrary());
el.libraryGrid.addEventListener('click', event => {
  const card = event.target.closest('.sticker-card');
  if (!card) return;
  const item = findItem(card.dataset.id);
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'preview') { openPreview(item); return; }
  if (action === 'delete') { removeSticker(item); return; }
  toggleSelect(card.dataset.id);
});
el.libraryGrid.addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (event.target.closest('[data-action]')) return;
  const card = event.target.closest('.sticker-card');
  if (!card) return;
  event.preventDefault();
  toggleSelect(card.dataset.id);
});
el.selectedList.addEventListener('click', event => {
  const button = event.target.closest('[data-remove]');
  if (!button) return;
  state.selected.delete(button.dataset.remove);
  syncSelectionUI();
});
el.sendBtn.addEventListener('click', () => { void sendStickers([...state.selected]); });
el.recipientSelect.addEventListener('change', () => {
  state.recipient = el.recipientSelect.value || 'self';
  updateSendUI();
});
el.refreshRecipientsBtn.addEventListener('click', () => { void loadRecipients(true); });

// ------------------------------------------------------------------ modal: eventos
el.modalClose.addEventListener('click', closeModal);
el.modal.querySelector('[data-close]').addEventListener('click', closeModal);
el.modalSelectBtn.addEventListener('click', () => {
  if (!state.previewItem) return;
  toggleSelect(state.previewItem.id);
  el.modalSelectBtn.textContent = state.selected.has(state.previewItem.id) ? 'Remover' : 'Selecionar';
});
el.modalSendBtn.addEventListener('click', async () => {
  if (!state.previewItem) return;
  const sent = await sendStickers([state.previewItem.id]);
  if (sent) closeModal();
});
el.modalDeleteBtn.addEventListener('click', () => { if (state.previewItem) void removeSticker(state.previewItem); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
// ------------------------------------------------------------------ upload e editor
const BIG_VIDEO_BYTES = 16 * 1024 * 1024;

function setCreatorBusy(busy) {
  $$('button', el.creationTabs).forEach(button => { button.disabled = busy; });
}

function setCreationMode(mode) {
  if (state.uploading || state.creating) return;
  state.creationMode = mode === 'pair' ? 'pair' : 'video';
  const pair = state.creationMode === 'pair';
  el.videoMode.classList.toggle('hidden', pair);
  el.pairMode.classList.toggle('hidden', !pair);
  $$('[data-mode]', el.creationTabs).forEach(button => {
    const selected = button.dataset.mode === state.creationMode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  el.video.pause();
  el.pairAudio.pause();
  if (!pair) requestAnimationFrame(layoutStage);
}

function updateAdvancedMode() {
  const mode = el.advancedMode.value;
  const manual = mode === 'manual';
  el.advancedQuality.disabled = !manual;
  el.advancedAutoFit.disabled = !manual;
  el.advancedAutoFitRow.classList.toggle('hidden', !manual);
  el.advancedPriority.disabled = mode === 'lossless' || (manual && !el.advancedAutoFit.checked);
  el.advancedMinQuality.disabled = mode === 'lossless' || (manual && !el.advancedAutoFit.checked);
  el.advancedModeHint.textContent = mode === 'lossless'
    ? 'Usa WebP sem perda e mantém seus ajustes. Se o arquivo ficar grande demais, você escolhe o que mudar; a imagem não será degradada para caber.'
    : manual
      ? el.advancedAutoFit.checked
        ? 'Começa nos seus valores. Se não couber, pode ajustar a qualidade e a taxa de quadros para respeitar o tamanho máximo.'
        : 'Usa exatamente seus valores. Se não couber, mostra o resultado e pede um ajuste, sem reduzir a qualidade silenciosamente.'
      : 'O automático procura uma imagem boa dentro do tamanho escolhido. As amostras orientam a busca; o arquivo completo confirma o tamanho.';
}

function advancedOptions() {
  for (const input of $$('input:enabled, select:enabled', el.advancedPanel)) {
    if (!input.checkValidity()) { el.advancedPanel.open = true; input.reportValidity(); throw new Error('Confira os valores do modo avançado.'); }
  }
  const number = input => Number(input.value);
  const options = {
    mode: el.advancedMode.value, priority: el.advancedPriority.value,
    outputWidth: number(el.advancedOutputWidth), outputHeight: number(el.advancedOutputHeight),
    effort: number(el.advancedEffort), maxStickerBytes: number(el.advancedMaxBytes),
    audioBitrate: number(el.advancedAudioBitrate), audioChannels: number(el.advancedAudioChannels),
    audioVolume: number(el.advancedAudioVolume),
  };
  for (const [key, input] of [['inputWidth', el.advancedInputWidth], ['inputHeight', el.advancedInputHeight], ['fps', el.advancedFps]]) {
    if (number(input) > 0) options[key] = number(input);
  }
  if (options.mode === 'manual') {
    options.quality = number(el.advancedQuality);
    options.autoFit = el.advancedAutoFit.checked;
  }
  if (!el.advancedMinQuality.disabled && el.advancedMinQuality.value !== '') options.minQuality = number(el.advancedMinQuality);
  return options;
}

function defaultName(filename) {
  return filename.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function videoSize() {
  return {
    W: el.video.videoWidth || state.upload?.previewWidth || 1280,
    H: el.video.videoHeight || state.upload?.previewHeight || 720,
  };
}

function totalDuration() {
  const duration = el.video.duration;
  if (Number.isFinite(duration) && duration > 0) return duration;
  return state.upload?.durationSec || 30;
}

function layoutStage() {
  const { W, H } = videoSize();
  const available = el.stageWrap.clientWidth;
  if (!available || !W || !H) return;
  const maxHeight = Math.min(430, Math.max(280, window.innerHeight * 0.52));
  let width = available;
  let height = width * H / W;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * W / H;
  }
  el.stage.style.width = `${Math.round(width)}px`;
  el.stage.style.height = `${Math.round(height)}px`;
  el.stage.style.aspectRatio = `${W} / ${H}`;
  applyCropBox();
}

function resetCrop() {
  const { W, H } = videoSize();
  const side = Math.min(W, H);
  state.crop = { left: (W - side) / 2 / W, top: (H - side) / 2 / H, side: 1 };
  applyCropBox();
}

function applyCropBox() {
  const { W, H } = videoSize();
  if (!W || !H) return;
  const sidePx = state.crop.side * Math.min(W, H);
  const leftPx = state.crop.left * W;
  const topPx = state.crop.top * H;
  el.cropBox.style.left = `${leftPx / W * 100}%`;
  el.cropBox.style.top = `${topPx / H * 100}%`;
  el.cropBox.style.width = `${sidePx / W * 100}%`;
  el.cropBox.style.height = `${sidePx / H * 100}%`;
}

function beginCropDrag(event) {
  if (state.fit !== 'cortar' || !state.upload) return;
  const mode = event.target === el.cropHandle ? 'resize' : 'move';
  const { W, H } = videoSize();
  const rect = el.stage.getBoundingClientRect();
  const toVideo = (pointerEvent) => ({
    x: (pointerEvent.clientX - rect.left) / rect.width * W,
    y: (pointerEvent.clientY - rect.top) / rect.height * H,
  });
  const startPoint = toVideo(event);
  const side0 = state.crop.side * Math.min(W, H);
  const left0 = state.crop.left * W;
  const top0 = state.crop.top * H;

  const onMove = (moveEvent) => {
    const point = toVideo(moveEvent);
    if (mode === 'move') {
      state.crop.left = clamp(left0 + (point.x - startPoint.x), 0, W - side0) / W;
      state.crop.top = clamp(top0 + (point.y - startPoint.y), 0, H - side0) / H;
    } else {
      const minSide = Math.min(W, H) * 0.12;
      const maxSide = Math.max(4, Math.min(W - left0, H - top0));
      const side = clamp(Math.max(point.x - left0, point.y - top0), Math.min(minSide, maxSide), maxSide);
      state.crop.left = left0 / W;
      state.crop.top = top0 / H;
      state.crop.side = side / Math.min(W, H);
    }
    applyCropBox();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  event.preventDefault();
}

function setFit(mode) {
  state.fit = mode === 'inteiro' ? 'inteiro' : 'cortar';
  $$('button', el.fitToggle).forEach(button => button.classList.toggle('active', button.dataset.fit === state.fit));
  el.cropOverlay.classList.toggle('hidden', state.fit !== 'cortar');
  el.centerCropBtn.classList.toggle('hidden', state.fit !== 'cortar');
  el.cropHintText.textContent = state.fit === 'cortar'
    ? 'Arraste o quadrado para enquadrar ·'
    : 'O vídeo inteiro, com bordas transparentes.';
  if (state.fit === 'cortar') applyCropBox();
}

async function handleFile(file) {
  if (!file || state.uploading || state.creating) return;
  state.uploading = true;
  setCreatorBusy(true);
  el.uploadLoading.classList.remove('hidden');
  el.dropzone.classList.add('uploading');
  el.fileInput.value = '';
  try {
    const upload = await api(`/api/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' },
    });
    state.upload = upload;
    state.fit = 'cortar';
    state.clip = { start: 0, end: Math.min(upload.durationSec || 30, 30) };
    state.creating = false;
    el.dropzone.classList.add('hidden');
    el.editor.classList.remove('hidden');
    el.createError.classList.add('hidden');
    el.createProgress.classList.add('hidden');
    el.noAudioWarning.classList.toggle('hidden', !!upload.hasAudio);
    el.createBtn.disabled = !upload.hasAudio;
    el.stickerName.value = defaultName(file.name);
    const sourceWidth = upload.sourceWidth || upload.width;
    const sourceHeight = upload.sourceHeight || upload.height;
    const sourceInfo = sourceWidth && sourceHeight ? ` · ${sourceWidth} × ${sourceHeight} px` : '';
    const fpsInfo = upload.fps ? ` · ${Number(upload.fps.toFixed(3)).toLocaleString('pt-BR')} fps` : '';
    el.fileInfo.innerHTML = `${icon('video')}<span title="${esc(file.name + sourceInfo + fpsInfo)}">${esc(file.name)}${sourceInfo}${fpsInfo} · ${formatMs((upload.durationSec || 0) * 1000)} · ${formatBytes(upload.bytes)}</span><span class="${upload.hasAudio ? 'file-audio' : 'file-no-audio'}">${upload.hasAudio ? 'com som' : 'sem som'}</span>`;
    setFit('cortar');
    resetCrop();
    el.video.src = upload.previewUrl;
    el.video.load();
    el.video.currentTime = 0;
    state.clip.end = Math.min(upload.durationSec || 30, 30);
    renderTimeline();
    requestAnimationFrame(() => { layoutStage(); renderTimeline(); });
    toast(upload.bytes > BIG_VIDEO_BYTES
      ? 'Vídeo grande recebido. Vou comprimir só o necessário na criação.'
      : 'Vídeo pronto. Ajuste o trecho e o quadrado.', 'info', 3600);
  } catch (error) {
    toast(error.message, 'error', 6000);
  } finally {
    state.uploading = false;
    setCreatorBusy(false);
    el.uploadLoading.classList.add('hidden');
    el.dropzone.classList.remove('uploading');
  }
}

function resetEditor() {
  if (state.creating) return;
  el.video.pause();
  el.video.removeAttribute('src');
  el.video.load();
  state.upload = null;
  state.creating = false;
  state.uploading = false;
  state.clip = { start: 0, end: 0 };
  state.fit = 'cortar';
  el.editor.classList.add('hidden');
  el.dropzone.classList.remove('hidden');
  el.createProgress.classList.add('hidden');
  el.createError.classList.add('hidden');
  el.noAudioWarning.classList.add('hidden');
  el.uploadLoading.classList.add('hidden');
  el.dropzone.classList.remove('uploading');
  el.fileInput.value = '';
  el.stickerName.value = '';
  el.video.removeAttribute('poster');
  clearInterval(state.progressTimer);
  setButtonBusy(el.createBtn, false);
  el.resetBtn.disabled = false;
  el.stage.classList.remove('is-playing');
}

// ------------------------------------------------------------------ timeline
function updatePlayhead() {
  const total = totalDuration();
  if (!total) return;
  const percent = clamp((el.video.currentTime || 0) / total * 100, 0, 100);
  el.timelinePlayhead.style.left = `${percent}%`;
}

function renderTimeline() {
  const total = totalDuration();
  if (!total) return;
  if (state.upload) {
    state.clip.start = clamp(state.clip.start, 0, Math.max(0, total - 0.2));
    state.clip.end = clamp(state.clip.end || Math.min(total, 30), state.clip.start + 0.2, Math.min(total, state.clip.start + 30));
    if (state.clip.end <= state.clip.start) state.clip.end = Math.min(total, state.clip.start + 0.2);
  }
  const left = state.clip.start / total * 100;
  const width = Math.max(0.5, (state.clip.end - state.clip.start) / total * 100);
  el.timelineSelection.style.left = `${left}%`;
  el.timelineSelection.style.width = `${width}%`;
  el.startTime.textContent = formatTime(state.clip.start);
  el.endTime.textContent = formatTime(state.clip.end);
  el.clipLengthBadge.textContent = `${(state.clip.end - state.clip.start).toFixed(1).replace('.', ',')} s`;
  el.timelineHint.textContent = total > 30.5
    ? `O vídeo tem ${formatMs(total * 1000)}. O trecho pode ter até 30 segundos.`
    : 'Arraste as pontas para escolher o trecho. Máximo de 30 segundos.';
  updatePlayhead();
}

function timelineTime(event) {
  const rect = el.timeline.getBoundingClientRect();
  return clamp((event.clientX - rect.left) / rect.width, 0, 1) * totalDuration();
}

function beginTimelineDrag(event, mode) {
  if (!state.upload) return;
  const total = totalDuration();
  if (!total) return;
  const startTime = timelineTime(event);
  const initial = { ...state.clip };
  const onMove = (moveEvent) => {
    const time = timelineTime(moveEvent);
    if (mode === 'start') {
      state.clip.start = clamp(time, Math.max(0, state.clip.end - 30), state.clip.end - 0.2);
    } else if (mode === 'end') {
      state.clip.end = clamp(time, state.clip.start + 0.2, Math.min(total, state.clip.start + 30));
    } else {
      const shift = clamp(time - startTime, -initial.start, total - initial.end);
      state.clip.start = initial.start + shift;
      state.clip.end = initial.end + shift;
    }
    renderTimeline();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    el.timeline.classList.remove('is-scrubbing');
    el.timelineSelection.classList.remove('dragging');
    if (mode !== 'end') el.video.currentTime = state.clip.start;
    updatePlayhead();
  };
  el.timeline.classList.add('is-scrubbing');
  el.timelineSelection.classList.add('dragging');
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  event.preventDefault();
}

function togglePreview() {
  if (!state.upload) return;
  if (el.video.paused) {
    if (el.video.currentTime < state.clip.start || el.video.currentTime >= state.clip.end - 0.02) el.video.currentTime = state.clip.start;
    el.video.play().catch(() => toast('Não consegui tocar a prévia. Tente de novo.', 'info'));
  } else {
    el.video.pause();
  }
}

function buildCrop() {
  const { W, H } = videoSize();
  const sidePx = state.crop.side * Math.min(W, H);
  return {
    x: Number(state.crop.left.toFixed(6)),
    y: Number(state.crop.top.toFixed(6)),
    width: Number((sidePx / W).toFixed(6)),
    height: Number((sidePx / H).toFixed(6)),
  };
}

async function createSticker() {
  if (!state.upload || state.creating) return;
  if (!state.upload.hasAudio) {
    el.noAudioWarning.classList.remove('hidden');
    return;
  }
  const duration = state.clip.end - state.clip.start;
  if (duration < 0.2) {
    el.createError.textContent = 'O trecho é curto demais. Escolha pelo menos 0,2 segundo.';
    el.createError.classList.remove('hidden');
    return;
  }
  if (duration > 30.05) {
    el.createError.textContent = 'O trecho pode ter no máximo 30 segundos.';
    el.createError.classList.remove('hidden');
    return;
  }

  let advanced;
  try { advanced = advancedOptions(); }
  catch (error) {
    el.createError.textContent = error.message;
    el.createError.classList.remove('hidden');
    return;
  }
  state.creating = true;
  setCreatorBusy(true);
  setButtonBusy(el.createBtn, true);
  el.resetBtn.disabled = true;
  el.createError.classList.add('hidden');
  el.createProgress.classList.remove('hidden');
  el.progressText.textContent = advanced?.mode === 'manual' || advanced?.mode === 'lossless'
    ? 'Criando com os ajustes escolhidos…'
    : advanced?.priority === 'fps' ? 'Buscando a compressão para preservar a fluidez…' : 'Buscando a compressão para preservar os detalhes da imagem…';
  clearInterval(state.progressTimer);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 600_000);
  try {
    const body = {
      mediaId: state.upload.id,
      start: state.clip.start,
      end: state.clip.end,
      fit: state.fit,
      name: el.stickerName.value.trim(),
      packName: el.stickerPackName.value.trim(),
      publisher: el.stickerPublisher.value.trim(),
    };
    if (state.fit === 'cortar') body.crop = buildCrop();
    if (advanced) body.advanced = advanced;
    const result = await api('/api/create', { method: 'POST', body, signal: controller.signal });
    await loadLibrary();
    if (result.item) {
      state.selected.add(result.item.id);
      syncSelectionUI();
    }
    el.video.pause();
    if (result.warning) toast(result.warning, 'info', 6000);
    else toast(`Figurinha criada com ${result.item?.frames ?? 0} quadros! Já deixei ela selecionada.`, 'success', 4500);
    if (result.compression?.recovery) {
      toast('Usei uma compressão mais forte, conferindo cores e estrutura nas amostras. Veja e ouça a prévia antes de enviar.', 'info', 7000);
    } else if (result.compression?.attempts > 1) {
      toast(`Compressão ajustada automaticamente. A figurinha ficou com ${formatBytes(result.compression.stickerBytes)}.`, 'info', 6500);
    }
  } catch (error) {
    const message = error?.name === 'AbortError'
      ? 'A conversão demorou demais. Tente um trecho mais curto.'
      : (error.message || 'Não consegui criar a figurinha.');
    el.createError.textContent = message;
    el.createError.classList.remove('hidden');
    toast(message, 'error', 6000);
  } finally {
    clearTimeout(timeout);
    clearInterval(state.progressTimer);
    state.creating = false;
    setCreatorBusy(false);
    el.createProgress.classList.add('hidden');
    setButtonBusy(el.createBtn, false);
    el.createBtn.disabled = !state.upload?.hasAudio;
    el.resetBtn.disabled = false;
  }
}

// ------------------------------------------------------------------ WebP e OGG prontos
function updatePairUI() {
  const busy = state.creating;
  el.pairCreateBtn.disabled = busy || !state.pair.webp || !state.pair.audio;
  el.pairWebpInput.disabled = busy;
  el.pairAudioInput.disabled = busy;
  $$('input', el.pairMode).forEach(input => {
    if (input === el.pairPackName || input === el.pairPublisher) return;
    input.disabled = busy;
  });
  const preserve = el.pairPreserveMetadata.checked;
  el.pairPackName.disabled = busy || preserve;
  el.pairPublisher.disabled = busy || preserve;
  const audioPriority = $('input[name="pairPriority"]:checked').value === 'audio';
  el.pairDurationHint.textContent = audioPriority
    ? 'Exemplo: WebP de 20 s + áudio de 30 s → 20 s completos da animação + seus primeiros 10 s, sem recodificar as imagens.'
    : 'Exemplo: WebP de 20 s + áudio de 30 s → a figurinha define os 20 s e o áudio extra é cortado.';
}

function pairFileInfo(kind) {
  const file = state.pair[kind];
  if (!file) return;
  const detail = kind === 'webp' && state.pair.width
    ? ` · ${state.pair.width} × ${state.pair.height} px`
    : kind === 'audio' && state.pair.audioDuration ? ` · ${formatTime(state.pair.audioDuration)}` : '';
  (kind === 'webp' ? el.pairWebpInfo : el.pairAudioInfo).textContent = `${file.name} · ${formatBytes(file.size)}${detail}`;
}

function choosePairFile(kind, file) {
  if (!file || state.creating) return;
  const valid = kind === 'webp' ? /\.webp$/i.test(file.name) : /\.(ogg|opus)$/i.test(file.name);
  if (!valid) {
    el.pairError.textContent = kind === 'webp' ? 'Escolha um arquivo .webp.' : 'Escolha um áudio .ogg ou .opus em contêiner OGG.';
    el.pairError.classList.remove('hidden');
    return;
  }
  const urlKey = kind === 'webp' ? 'webpUrl' : 'audioUrl';
  if (state.pair[urlKey]) URL.revokeObjectURL(state.pair[urlKey]);
  state.pair[kind] = file;
  (kind === 'webp' ? el.pairWebpInput : el.pairAudioInput).value = '';
  delete state.pair.uploads[kind];
  state.pair[urlKey] = URL.createObjectURL(file);
  el.pairError.classList.add('hidden');
  if (kind === 'webp') {
    state.pair.width = 0; state.pair.height = 0;
    el.pairImage.src = state.pair.webpUrl;
    el.pairImageWrap.classList.remove('hidden');
    el.pairName.value = defaultName(file.name);
  } else {
    state.pair.audioDuration = 0;
    el.pairAudio.pause();
    el.pairAudio.src = state.pair.audioUrl;
    el.pairAudio.classList.remove('hidden');
    el.pairAudio.load();
  }
  pairFileInfo(kind);
  updatePairUI();
}

function uploadPairFile(kind, file) {
  if (state.pair.uploads[kind]) return Promise.resolve(state.pair.uploads[kind]);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/pair/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.timeout = 600_000;
    xhr.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      state.pair.uploadProgress[kind] = Math.round(event.loaded / event.total * 100);
      el.pairProgressText.textContent = `Enviando arquivos… WebP ${state.pair.uploadProgress.webp || 0}% · áudio ${state.pair.uploadProgress.audio || 0}%`;
    };
    const fail = message => { clientLog('error',message,{request:'/api/pair/upload',kind}); reject(new Error(message)); };
    xhr.onerror = () => fail('Não consegui enviar os arquivos para o criador. A janela dele ainda está aberta?');
    xhr.ontimeout = () => fail('O envio demorou demais. Tente selecionar os arquivos de novo.');
    xhr.onabort = () => fail('O envio dos arquivos foi interrompido.');
    xhr.onload = () => {
      let data;
      try { data = JSON.parse(xhr.responseText); } catch { /* resposta sem JSON */ }
      if (xhr.status < 200 || xhr.status >= 300 || !data?.id) {
        fail(data?.error || `Não consegui preparar o ${kind === 'webp' ? 'WebP' : 'áudio'} (erro ${xhr.status}).`);
        return;
      }
      state.pair.uploads[kind] = data;
      resolve(data);
    };
    xhr.send(file);
  });
}

async function createPairSticker() {
  if (!state.pair.webp || !state.pair.audio || state.creating || state.uploading) return;
  state.creating = true;
  setCreatorBusy(true);
  setButtonBusy(el.pairCreateBtn, true);
  updatePairUI();
  el.pairAudio.pause();
  el.pairError.classList.add('hidden');
  el.pairProgress.classList.remove('hidden');
  el.pairProgressText.textContent = 'Preparando os arquivos prontos, sem recomprimir a imagem…';
  state.pair.uploadProgress = {};
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 600_000);
  try {
    // As transferências são independentes. Esperar as duas terminarem também
    // mantém o formulário bloqueado se uma falhar antes da outra.
    const transfers = await Promise.allSettled([
      uploadPairFile('webp', state.pair.webp), uploadPairFile('audio', state.pair.audio),
    ]);
    for (const transfer of transfers) if (transfer.status === 'rejected') throw transfer.reason;
    const webp = transfers[0].value;
    const audio = transfers[1].value;
    el.pairProgressText.textContent = 'Ajustando a duração e conferindo os arquivos…';
    const body = {
      webpId: webp.id, audioId: audio.id,
      priority: $('input[name="pairPriority"]:checked').value,
      name: el.pairName.value.trim(), preserveMetadata: el.pairPreserveMetadata.checked,
      allowCompression: false,
    };
    if (!body.preserveMetadata) {
      body.packName = el.pairPackName.value.trim();
      body.publisher = el.pairPublisher.value.trim();
    }
    const result = await api('/api/pair/create', { method: 'POST', body, signal: controller.signal });
    await loadLibrary();
    if (result.item) { state.selected.add(result.item.id); syncSelectionUI(); }
    if (result.warning) toast(result.warning, 'info', 7000);
    else toast(result.imagePreserved
      ? 'Figurinha criada preservando as imagens originais do WebP.'
      : 'Figurinha criada! Veja e ouça a prévia na biblioteca.', 'success', 5500);
  } catch (error) {
    const message = error?.name === 'AbortError' ? 'A preparação demorou demais. Confira os arquivos e tente de novo.' : error.message;
    el.pairError.textContent = message || 'Não consegui juntar os arquivos.';
    el.pairError.classList.remove('hidden');
  } finally {
    clearTimeout(timeout);
    state.creating = false;
    el.pairProgress.classList.add('hidden');
    setButtonBusy(el.pairCreateBtn, false);
    setCreatorBusy(false);
    updatePairUI();
  }
}

// ------------------------------------------------------------------ eventos do editor
el.activityLog.addEventListener('toggle', openActivityLog);
el.activityLogClear.addEventListener('click', () => { void clearActivityLog(); });
el.activityLogCopy.addEventListener('click', () => { void copyActivityLog(); });
el.activityLogFollow.addEventListener('change', () => {
  if (el.activityLogFollow.checked) el.activityLogList.scrollTop = el.activityLogList.scrollHeight;
});
window.addEventListener('error', event => { if (event.message) clientLog('error', event.message); });
window.addEventListener('unhandledrejection', event => { clientLog('error', event.reason?.message || String(event.reason || 'Falha não tratada na interface.')); });
el.creationTabs.addEventListener('click', event => {
  const button = event.target.closest('button[data-mode]');
  if (button) setCreationMode(button.dataset.mode);
});
el.creationTabs.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || state.creating || state.uploading) return;
  event.preventDefault();
  const mode = event.key === 'Home' ? 'video' : event.key === 'End' ? 'pair' : state.creationMode === 'video' ? 'pair' : 'video';
  setCreationMode(mode);
  $(`[data-mode="${mode}"]`, el.creationTabs).focus();
});
el.advancedMode.addEventListener('change', updateAdvancedMode);
el.advancedAutoFit.addEventListener('change', updateAdvancedMode);
el.advancedReset.addEventListener('click', () => {
  for (const input of $$('input', el.advancedPanel)) {
    if (input.type === 'checkbox') input.checked = input.defaultChecked;
    else input.value = input.defaultValue;
  }
  for (const select of $$('select', el.advancedPanel)) select.value = [...select.options].find(option => option.defaultSelected)?.value ?? select.options[0].value;
  updateAdvancedMode();
  toast('Ajustes restaurados: automático com prioridade para a imagem.', 'info');
});
el.pairWebpInput.addEventListener('change', () => choosePairFile('webp', el.pairWebpInput.files?.[0]));
el.pairAudioInput.addEventListener('change', () => choosePairFile('audio', el.pairAudioInput.files?.[0]));
$$('.pair-file-picker').forEach(label => {
  label.tabIndex = 0;
  label.setAttribute('role', 'button');
  label.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $(`#${label.htmlFor}`).click(); }
  });
});
el.pairImage.addEventListener('load', () => {
  state.pair.width = el.pairImage.naturalWidth;
  state.pair.height = el.pairImage.naturalHeight;
  pairFileInfo('webp');
});
el.pairAudio.addEventListener('loadedmetadata', () => {
  state.pair.audioDuration = Number.isFinite(el.pairAudio.duration) ? el.pairAudio.duration : 0;
  pairFileInfo('audio');
});
el.pairPreserveMetadata.addEventListener('change', updatePairUI);
$$('input[name="pairPriority"]').forEach(input => input.addEventListener('change', updatePairUI));
el.pairPackName.addEventListener('input', () => { state.pair.metadataEdited.packName = true; });
el.pairPublisher.addEventListener('input', () => { state.pair.metadataEdited.publisher = true; });
el.pairCreateBtn.addEventListener('click', () => { void createPairSticker(); });
el.stickerPackName.addEventListener('input', () => { state.metadataEdited.packName = true; });
el.stickerPublisher.addEventListener('input', () => { state.metadataEdited.publisher = true; });
el.dropzone.addEventListener('click', () => { if (!state.uploading) el.fileInput.click(); });
el.dropzone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!state.uploading) el.fileInput.click(); }
});
el.fileInput.addEventListener('change', () => {
  const file = el.fileInput.files?.[0];
  if (file) void handleFile(file);
});
for (const eventName of ['dragenter', 'dragover']) {
  el.dropzone.addEventListener(eventName, event => {
    event.preventDefault();
    if (!state.uploading) el.dropzone.classList.add('dragover');
  });
}
for (const eventName of ['dragleave', 'dragend']) {
  el.dropzone.addEventListener(eventName, () => el.dropzone.classList.remove('dragover'));
}
el.dropzone.addEventListener('drop', event => {
  event.preventDefault();
  el.dropzone.classList.remove('dragover');
  const file = event.dataTransfer?.files?.[0];
  if (file) void handleFile(file);
});
el.resetBtn.addEventListener('click', resetEditor);
el.fitToggle.addEventListener('click', event => {
  const button = event.target.closest('button[data-fit]');
  if (button) setFit(button.dataset.fit);
});
el.centerCropBtn.addEventListener('click', resetCrop);
el.cropBox.addEventListener('pointerdown', beginCropDrag);
el.previewPlayBtn.addEventListener('click', togglePreview);
el.video.addEventListener('click', togglePreview);
el.video.addEventListener('play', () => el.stage.classList.add('is-playing'));
el.video.addEventListener('pause', () => el.stage.classList.remove('is-playing'));
el.video.addEventListener('loadedmetadata', () => {
  if (!state.upload) return;
  layoutStage();
  const total = el.video.duration;
  if (Number.isFinite(total) && total > 0) {
    state.upload.durationSec = total;
    state.clip.end = Math.min(state.clip.end || total, total, 30);
    if (state.clip.end <= state.clip.start) state.clip.end = Math.min(total, state.clip.start + 30);
    renderTimeline();
  }
  applyCropBox();
});
el.video.addEventListener('timeupdate', () => {
  if (!el.video.paused && state.clip.end > state.clip.start && el.video.currentTime >= state.clip.end - 0.03) {
    el.video.currentTime = state.clip.start;
  }
  updatePlayhead();
});
el.video.addEventListener('seeking', updatePlayhead);

el.tlStart.addEventListener('pointerdown', event => beginTimelineDrag(event, 'start'));
el.tlEnd.addEventListener('pointerdown', event => beginTimelineDrag(event, 'end'));
el.timelineSelection.addEventListener('pointerdown', event => {
  if (event.target.closest('.tl-handle')) return;
  beginTimelineDrag(event, 'move');
});
el.timeline.addEventListener('pointerdown', event => {
  if (!state.upload || event.target.closest('.timeline-selection')) return;
  const time = timelineTime(event);
  el.video.currentTime = clamp(time, 0, totalDuration());
  updatePlayhead();
});

el.createBtn.addEventListener('click', () => { void createSticker(); });

window.addEventListener('resize', () => {
  if (state.upload && !el.editor.classList.contains('hidden')) layoutStage();
});
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => {
    if (state.upload && !el.editor.classList.contains('hidden')) layoutStage();
  }).observe(el.stageWrap);
}

// ------------------------------------------------------------------ início
updateAdvancedMode();
updatePairUI();
void refreshStatus();
void loadLibrary();
setInterval(() => { void refreshStatus(); }, 2000);
setTimeout(() => { if (!state.libraryLoaded) void loadLibrary(); }, 4000);
