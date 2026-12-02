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
    throw new Error('Não consegui falar com o Criador de Figurinhas. A janela dele ainda está aberta?');
  }
  let data = null;
  try { data = await response.json(); } catch { /* resposta sem JSON */ }
  if (!response.ok) throw new Error(data?.error || `O programa respondeu com erro ${response.status}.`);
  return data;
}

const findItem = (id) => state.library.find(item => item.id === id);

// ------------------------------------------------------------------ conexão
function applyStickerDefaults(defaults) {
  if (!defaults || typeof defaults !== 'object') return;
  for (const [key, input] of [['packName', el.stickerPackName], ['publisher', el.stickerPublisher]]) {
    if (!state.metadataEdited[key] && document.activeElement !== input && typeof defaults[key] === 'string') {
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
    el.fileInfo.innerHTML = `${icon('video')}<span title="${esc(file.name)}">${esc(file.name)} · ${formatMs((upload.durationSec || 0) * 1000)} · ${formatBytes(upload.bytes)}</span><span class="${upload.hasAudio ? 'file-audio' : 'file-no-audio'}">${upload.hasAudio ? 'com som' : 'sem som'}</span>`;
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

  state.creating = true;
  setButtonBusy(el.createBtn, true);
  el.resetBtn.disabled = true;
  el.createError.classList.add('hidden');
  el.createProgress.classList.remove('hidden');
  el.progressText.textContent = 'Buscando a compressão mínima para preservar a fluidez…';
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
    el.createProgress.classList.add('hidden');
    setButtonBusy(el.createBtn, false);
    el.createBtn.disabled = !state.upload?.hasAudio;
    el.resetBtn.disabled = false;
  }
}

// ------------------------------------------------------------------ eventos do editor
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
void refreshStatus();
void loadLibrary();
setInterval(() => { void refreshStatus(); }, 2000);
setTimeout(() => { if (!state.libraryLoaded) void loadLibrary(); }, 4000);
