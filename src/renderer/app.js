const $ = (id) => document.getElementById(id);

const transfers = new Map();
const pendingChallenges = [];
const selectedFileIds = new Set();
const PAGE_SIZE = 50;
let allFiles = [];
let visibleLimit = PAGE_SIZE;
let currentQrUrl = '';
let currentState = null;
let currentPreviewFile = null;
let selectedTheme = 'dark';
let shareLayout = localStorage.getItem('bd_layout') || 'grid';
let activeFilter = 'all';
let searchQuery = '';
let toastTimer = null;
let lastFilesSig = '';
let lastSessionsSig = '';
let lastTrustedSig = '';
let lastClipSig = '';
let lastIfacesSig = '';

function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function createSvgIcon(kind, cls = 'item-icon') {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', cls);

  const add = (tag, attrs) => {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.appendChild(el);
  };

  if (kind === 'folder') {
    add('path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' });
  } else if (kind === 'video') {
    add('path', { d: 'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5' });
    add('rect', { x: 2, y: 6, width: 14, height: 12, rx: 2 });
  } else if (kind === 'image') {
    add('rect', { width: 18, height: 18, x: 3, y: 3, rx: 2, ry: 2 });
    add('circle', { cx: 9, cy: 9, r: 2 });
    add('path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' });
  } else if (kind === 'audio') {
    add('path', { d: 'M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19' });
    add('circle', { cx: 18, cy: 16, r: 3 });
    add('circle', { cx: 6, cy: 19, r: 3 });
  } else {
    add('path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' });
    add('path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' });
    add('path', { d: 'M10 9H8' });
    add('path', { d: 'M16 13H8' });
    add('path', { d: 'M16 17H8' });
  }
  return svg;
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** i).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
}

const TEXT_EXT_RE = /\.(txt|md|log|json|csv|ya?ml|xml|js|mjs|cjs|ts|py|css|html?|sh|ps1|ini|conf|env)$/i;

function getFileKind(file) {
  if (file.isDirectory) return 'folder';
  if (file.mimeType.startsWith('video/')) return 'video';
  if (file.mimeType.startsWith('image/')) return 'image';
  if (file.mimeType.startsWith('audio/')) return 'audio';
  if (file.mimeType.startsWith('text/') || file.mimeType === 'application/json' || TEXT_EXT_RE.test(file.name)) return 'text';
  return 'file';
}

function getExtLabel(file) {
  if (file.isDirectory) return 'FOLDER';
  const dot = file.name.lastIndexOf('.');
  return dot > 0 ? file.name.slice(dot + 1, dot + 6).toUpperCase() : 'FILE';
}

function previewStreamUrl(file) {
  if (!currentState || !currentState.localBaseUrl) return '';
  return `${currentState.localBaseUrl}/api/files/${encodeURIComponent(file.id)}/stream?token=${encodeURIComponent(currentState.localPreviewToken)}`;
}

function applyTheme(theme) {
  selectedTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', selectedTheme);
  $('rail-theme-label').textContent = selectedTheme === 'dark' ? 'Light Mode' : 'Dark Mode';
  document.querySelectorAll('#theme-seg .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === selectedTheme);
  });
}

function applyShareLayout(layout) {
  shareLayout = layout === 'list' ? 'list' : 'grid';
  localStorage.setItem('bd_layout', shareLayout);
  document.querySelectorAll('#layout-seg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.layout === shareLayout);
  });
  const container = $('files-container');
  container.className = shareLayout === 'grid' ? 'gallery-grid' : 'item-list';
}

function switchView(viewName) {
  let activeBtn = null;
  document.querySelectorAll('.nav-item').forEach((n) => {
    const isMatch = n.dataset.view === viewName;
    n.classList.toggle('active', isMatch);
    if (isMatch) activeBtn = n;
  });
  const indicator = $('nav-indicator');
  if (indicator && activeBtn) {
    indicator.style.transform = `translateY(${activeBtn.offsetTop}px)`;
    indicator.style.height = `${activeBtn.offsetHeight}px`;
  }
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
}

const I18N = {
  en: { share: 'Share', connect: 'Connect', transfers: 'Transfers', clipboard: 'Text & Links', title: 'Shared Files', connectTitle: 'Connect Phone', transfersTitle: 'Transfer Queue', clipboardTitle: 'Text & Links', addFiles: '+ Add Files', addFolder: '+ Add Folder', clearAll: 'Clear All', ready: 'Ready', copyLink: 'Copy Link', newPin: 'New PIN', disconnectAll: 'Disconnect All', clearHistory: 'Clear History', pasteSend: 'Paste & Send', sendText: 'Send', dropTitle: 'Drop files or folders here', dropSub: 'Or click + Add Files to beam to your phone', filterAll: 'All', filterVideo: 'Videos', filterImage: 'Images', filterAudio: 'Audio', remove: 'Remove', push: 'Push' },
  es: { share: 'Compartir', connect: 'Conectar', transfers: 'Transferencias', clipboard: 'Texto y Enlaces', title: 'Archivos Compartidos', connectTitle: 'Conectar Teléfono', transfersTitle: 'Cola de Transferencias', clipboardTitle: 'Texto y Enlaces', addFiles: '+ Añadir Archivos', addFolder: '+ Añadir Carpeta', clearAll: 'Limpiar Todo', ready: 'Listo', copyLink: 'Copiar Enlace', newPin: 'Nuevo PIN', disconnectAll: 'Desconectar Todo', clearHistory: 'Limpiar Historial', pasteSend: 'Pegar y Enviar', sendText: 'Enviar', dropTitle: 'Suelta archivos o carpetas aquí', dropSub: 'O pulsa + Añadir Archivos para enviar', filterAll: 'Todo', filterVideo: 'Videos', filterImage: 'Imágenes', filterAudio: 'Audio', remove: 'Quitar', push: 'Enviar' },
  hi: { share: 'शेयर', connect: 'कनेक्ट', transfers: 'ट्रांसफर', clipboard: 'टेक्स्ट और लिंक', title: 'साझा फ़ाइलें', connectTitle: 'फ़ोन कनेक्ट करें', transfersTitle: 'ट्रांसफर कतार', clipboardTitle: 'टेक्स्ट और लिंक', addFiles: '+ फ़ाइलें जोड़ें', addFolder: '+ फ़ोल्डर जोड़ें', clearAll: 'सब हटाएं', ready: 'तैयार', copyLink: 'लिंक कॉपी करें', newPin: 'नया PIN', disconnectAll: 'सभी डिस्कनेक्ट करें', clearHistory: 'इतिहास साफ़ करें', pasteSend: 'पेस्ट और भेजें', sendText: 'भेजें', dropTitle: 'फ़ाइलें या फ़ोल्डर यहाँ छोड़ें', dropSub: 'या फ़ोन पर भेजने के लिए + फ़ाइलें जोड़ें दबाएं', filterAll: 'सभी', filterVideo: 'वीडियो', filterImage: 'फ़ोटो', filterAudio: 'ऑडियो', remove: 'हटाएं', push: 'पुश' },
  ar: { share: 'مشاركة', connect: 'اتصال', transfers: 'التحويلات', clipboard: 'النصوص والروابط', title: 'الملفات المشتركة', connectTitle: 'توصيل الهاتف', transfersTitle: 'قائمة التحويلات', clipboardTitle: 'النصوص والروابط', addFiles: '+ إضافة ملفات', addFolder: '+ إضافة مجلد', clearAll: 'مسح الكل', ready: 'جاهز', copyLink: 'نسخ الرابط', newPin: 'PIN جديد', disconnectAll: 'قطع الكل', clearHistory: 'مسح السجل', pasteSend: 'لصق وإرسال', sendText: 'إرسال', dropTitle: 'أسقط الملفات أو المجلدات هنا', dropSub: 'أو اضغط + إضافة ملفات للإرسال', filterAll: 'الكل', filterVideo: 'فيديو', filterImage: 'صور', filterAudio: 'صوت', remove: 'إزالة', push: 'بث' },
  fr: { share: 'Partager', connect: 'Connecter', transfers: 'Transferts', clipboard: 'Texte et Liens', title: 'Fichiers Partagés', connectTitle: 'Connecter le Téléphone', transfersTitle: 'File de Transferts', clipboardTitle: 'Texte et Liens', addFiles: '+ Ajouter Fichiers', addFolder: '+ Ajouter Dossier', clearAll: 'Tout Effacer', ready: 'Prêt', copyLink: 'Copier le Lien', newPin: 'Nouveau PIN', disconnectAll: 'Tout Déconnecter', clearHistory: 'Effacer Historique', pasteSend: 'Coller et Envoyer', sendText: 'Envoyer', dropTitle: 'Déposez des fichiers ou dossiers ici', dropSub: 'Ou cliquez sur + Ajouter Fichiers', filterAll: 'Tout', filterVideo: 'Vidéos', filterImage: 'Images', filterAudio: 'Audio', remove: 'Retirer', push: 'Pousser' },
  de: { share: 'Teilen', connect: 'Verbinden', transfers: 'Übertragungen', clipboard: 'Text & Links', title: 'Geteilte Dateien', connectTitle: 'Telefon Verbinden', transfersTitle: 'Warteschlange', clipboardTitle: 'Text & Links', addFiles: '+ Dateien', addFolder: '+ Ordner', clearAll: 'Alle Leeren', ready: 'Bereit', copyLink: 'Link Kopieren', newPin: 'Neuer PIN', disconnectAll: 'Alle Trennen', clearHistory: 'Verlauf Leeren', pasteSend: 'Einfügen & Senden', sendText: 'Senden', dropTitle: 'Dateien oder Ordner hier ablegen', dropSub: 'Oder auf + Dateien klicken', filterAll: 'Alle', filterVideo: 'Videos', filterImage: 'Bilder', filterAudio: 'Audio', remove: 'Entfernen', push: 'Push' },
  pt: { share: 'Compartilhar', connect: 'Conectar', transfers: 'Transferências', clipboard: 'Texto e Links', title: 'Arquivos Compartilhados', connectTitle: 'Conectar Celular', transfersTitle: 'Fila de Transferência', clipboardTitle: 'Texto e Links', addFiles: '+ Adicionar Arquivos', addFolder: '+ Adicionar Pasta', clearAll: 'Limpar Tudo', ready: 'Pronto', copyLink: 'Copiar Link', newPin: 'Novo PIN', disconnectAll: 'Desconectar Tudo', clearHistory: 'Limpar Histórico', pasteSend: 'Colar e Enviar', sendText: 'Enviar', dropTitle: 'Solte arquivos ou pastas aqui', dropSub: 'Ou clique em + Adicionar Arquivos', filterAll: 'Todos', filterVideo: 'Vídeos', filterImage: 'Imagens', filterAudio: 'Áudio', remove: 'Remover', push: 'Enviar' },
  ja: { share: '共有', connect: '接続', transfers: '転送', clipboard: 'テキスト・URL', title: '共有ファイル', connectTitle: 'スマホ接続', transfersTitle: '転送キュー', clipboardTitle: 'テキスト・URL', addFiles: '+ ファイル追加', addFolder: '+ フォルダ追加', clearAll: 'すべて削除', ready: '準備完了', copyLink: 'リンクをコピー', newPin: '新しいPIN', disconnectAll: 'すべて切断', clearHistory: '履歴を消去', pasteSend: '貼り付けて送信', sendText: '送信', dropTitle: 'ここにファイルやフォルダをドロップ', dropSub: 'または「+ ファイル追加」をクリック', filterAll: 'すべて', filterVideo: '動画', filterImage: '画像', filterAudio: '音声', remove: '削除', push: '配信' },
  ko: { share: '공유', connect: '연결', transfers: '전송', clipboard: '텍스트 및 링크', title: '공유된 파일', connectTitle: '휴대폰 연결', transfersTitle: '전송 대기열', clipboardTitle: '텍스트 및 링크', addFiles: '+ 파일 추가', addFolder: '+ 폴더 추가', clearAll: '모두 지우기', ready: '준비됨', copyLink: '링크 복사', newPin: '새 PIN', disconnectAll: '모두 연결 해제', clearHistory: '기록 지우기', pasteSend: '붙여넣기 및 전송', sendText: '보내기', dropTitle: '파일이나 폴더를 여기에 놓으세요', dropSub: '또는 + 파일 추가를 클릭하세요', filterAll: '전체', filterVideo: '동영상', filterImage: '이미지', filterAudio: '오디오', remove: '제거', push: '푸시' },
  zh: { share: '分享', connect: '连接', transfers: '传输', clipboard: '文本与链接', title: '已分享文件', connectTitle: '连接手机', transfersTitle: '传输队列', clipboardTitle: '文本与链接', addFiles: '+ 添加文件', addFolder: '+ 添加文件夹', clearAll: '全部清除', ready: '就绪', copyLink: '复制链接', newPin: '新 PIN', disconnectAll: '全部断开', clearHistory: '清除记录', pasteSend: '粘贴并发送', sendText: '发送', dropTitle: '将文件或文件夹拖放到此处', dropSub: '或点击 + 添加文件 立即传输', filterAll: '全部', filterVideo: '视频', filterImage: '图片', filterAudio: '音频', remove: '移除', push: '推送' },
  ru: { share: 'Обмен', connect: 'Подключение', transfers: 'Передачи', clipboard: 'Текст и Ссылки', title: 'Общие файлы', connectTitle: 'Подключить телефон', transfersTitle: 'Очередь передач', clipboardTitle: 'Текст и Ссылки', addFiles: '+ Добавить файлы', addFolder: '+ Добавить папку', clearAll: 'Очистить всё', ready: 'Готово', copyLink: 'Копировать', newPin: 'Новый PIN', disconnectAll: 'Отключить всех', clearHistory: 'Очистить историю', pasteSend: 'Вставить', sendText: 'Отправить', dropTitle: 'Перетащите файлы или папки сюда', dropSub: 'Или нажмите + Добавить файлы', filterAll: 'Все', filterVideo: 'Видео', filterImage: 'Фото', filterAudio: 'Аудио', remove: 'Удалить', push: 'Пуш' },
  id: { share: 'Bagikan', connect: 'Hubungkan', transfers: 'Transfer', clipboard: 'Teks & Tautan', title: 'File Dibagikan', connectTitle: 'Hubungkan Ponsel', transfersTitle: 'Antrean Transfer', clipboardTitle: 'Teks & Tautan', addFiles: '+ Tambah File', addFolder: '+ Tambah Folder', clearAll: 'Hapus Semua', ready: 'Siap', copyLink: 'Salin Tautan', newPin: 'PIN Baru', disconnectAll: 'Putus Semua', clearHistory: 'Hapus Riwayat', pasteSend: 'Tempel & Kirim', sendText: 'Kirim', dropTitle: 'Lepas file atau folder di sini', dropSub: 'Atau klik + Tambah File', filterAll: 'Semua', filterVideo: 'Video', filterImage: 'Gambar', filterAudio: 'Audio', remove: 'Hapus', push: 'Kirim' }
};

function t(key) {
  const loc = currentState?.settings?.locale || 'en';
  return (I18N[loc] && I18N[loc][key]) || I18N.en[key] || key;
}

function applyLocale(locale = 'en') {
  const dict = I18N[locale] || I18N.en;
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = locale;
  const map = { share: dict.share, connect: dict.connect, transfers: dict.transfers, clipboard: dict.clipboard };
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const lbl = btn.querySelector('.nav-label');
    if (lbl && map[btn.dataset.view]) lbl.textContent = map[btn.dataset.view];
  });
  const titles = {
    '#view-share .drop-title': dict.title,
    '#view-connect .drop-title': dict.connectTitle,
    '#view-transfers .drop-title': dict.transfersTitle,
    '#view-clipboard .drop-title': dict.clipboardTitle
  };
  for (const [sel, text] of Object.entries(titles)) {
    const el = document.querySelector(sel);
    if (el) el.textContent = text;
  }
  const setText = (id, text) => { if ($(id)) $(id).textContent = text; };
  setText('btn-add-files', dict.addFiles);
  setText('btn-add-folder', dict.addFolder);
  setText('btn-clear-shared', dict.clearAll);
  setText('btn-copy-url', dict.copyLink);
  setText('btn-regen-pin', dict.newPin);
  setText('btn-revoke', dict.disconnectAll);
  setText('btn-clear-transfers', dict.clearHistory);
  setText('btn-paste-send', dict.pasteSend);
  setText('btn-send-clip', dict.sendText);
  if ($('lan-status-text') && $('lan-status-text').textContent === 'Ready') {
    $('lan-status-text').textContent = dict.ready;
  }
  const emptyH = document.querySelector('#empty-state h3');
  const emptyP = document.querySelector('#empty-state p');
  if (emptyH) emptyH.textContent = dict.dropTitle;
  if (emptyP) emptyP.textContent = dict.dropSub;
  const filterMap = { all: dict.filterAll, video: dict.filterVideo, image: dict.filterImage, audio: dict.filterAudio };
  document.querySelectorAll('#filter-pills .pill').forEach((p) => {
    if (filterMap[p.dataset.filter]) p.textContent = filterMap[p.dataset.filter];
  });
  const hdrDd = $('dd-header-locale');
  if (hdrDd) {
    const lbl = hdrDd.querySelector('.dd-label');
    if (lbl) lbl.textContent = String(locale || 'en').toUpperCase();
    hdrDd.querySelectorAll('.custom-select-opt').forEach((opt) => {
      opt.classList.toggle('active', opt.dataset.val === locale);
    });
  }
}

function announceSr(text) {
  const el = $('sr-live');
  if (el) el.textContent = text;
}

function renderPeers(peers = []) {
  const wrap = $('peers-wrap');
  const list = $('peers-list');
  const count = $('peers-count');
  if (!wrap || !list) return;
  if (!peers || peers.length === 0) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  if (count) count.textContent = String(peers.length);
  list.textContent = '';
  for (const p of peers) {
    const li = document.createElement('li');
    li.className = 'session-item';
    const label = document.createElement('span');
    label.className = 'session-name truncate';
    const ipText = currentState?.settings?.hideIp ? '•••.•••.•••.•••' : p.address;
    label.textContent = `${p.name} (${ipText}:${p.port})`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm';
    btn.textContent = 'Open';
    const peerUrl = `${p.https ? 'https' : 'http'}://${p.address}:${p.port}`;
    btn.addEventListener('click', () => window.beamdrop.openPeer?.(peerUrl));
    li.appendChild(label);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

let pinMasked = false;
let qrMasked = false;

function applyMaskUi() {
  const pinEl = $('pin-code');
  const pinBtn = $('btn-pin-eye');
  if (pinEl && currentState) {
    pinEl.textContent = currentState.disablePin ? 'QR Only' : (pinMasked ? '••••' : currentState.pin);
  }
  if (pinBtn) pinBtn.setAttribute('aria-pressed', String(pinMasked));

  const qrImg = $('qr-img');
  const qrLargeImg = $('qr-large-img');
  const qrBtn = $('btn-qr-eye');
  if (qrImg) qrImg.classList.toggle('qr-blurred', qrMasked);
  if (qrLargeImg) qrLargeImg.classList.toggle('qr-blurred', qrMasked);
  if (qrBtn) qrBtn.setAttribute('aria-pressed', String(qrMasked));
}

function renderState(state) {
  currentState = state;
  currentQrUrl = state.qrUrl || state.url;

  if (state.settings && state.settings.theme) {
    applyTheme(state.settings.theme);
  }
  if (state.settings) {
    applyPersonalization(state.settings.accentColor || 'blue', state.settings.uiDensity || 'comfortable');
  }
  applyLocale(state.settings?.locale || 'en');
  document.body.classList.toggle('streamer-mode', Boolean(state.settings?.streamerMode));
  const effectiveLayout = state.settings?.defaultShareLayout || shareLayout;
  applyShareLayout(effectiveLayout);

  const hideIp = Boolean(state.settings?.hideIp);
  const hideBtn = $('btn-hide-ip');
  if (hideBtn) {
    hideBtn.setAttribute('aria-pressed', String(hideIp));
    hideBtn.classList.toggle('active-privacy', hideIp);
    hideBtn.title = hideIp ? 'Show IP (Privacy Mode On)' : 'Hide IP (Privacy Mode)';
  }
  if ($('capture-shield-badge')) {
    $('capture-shield-badge').classList.toggle('hidden', !state.captureProtected);
  }
  if ($('about-version-label') && state.appVersion) {
    $('about-version-label').textContent = `BeamDrop v${state.appVersion}`;
  }
  const panicBanner = $('panic-unlock-banner');
  if (panicBanner) {
    panicBanner.textContent = '';
    if (state.panicLocked) {
      panicBanner.classList.remove('hidden');
      const span = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = 'Panic Lock Active';
      span.appendChild(strong);
      span.appendChild(document.createTextNode(' — Screen capture shield ON and guest access locked.'));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-panic-unlock';
      btn.className = 'btn btn-sm btn-primary';
      btn.textContent = 'Unlock';
      btn.addEventListener('click', () => window.beamdrop.panicUnlock());
      panicBanner.appendChild(span);
      panicBanner.appendChild(btn);
    } else {
      panicBanner.classList.add('hidden');
    }
  }
  const updBanner = $('update-confirm-banner');
  if (updBanner) {
    const seen = state.settings?.lastSeenVersion || '';
    const curVer = state.appVersion || '';
    if (!seen && curVer) {
      window.beamdrop.ackUpdateBanner?.();
    } else if (seen && curVer && seen !== curVer) {
      updBanner.classList.remove('hidden');
      updBanner.textContent = '';
      const span = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = `Updated to BeamDrop v${curVer}`;
      span.appendChild(strong);
      span.appendChild(document.createTextNode(' — Settings and trusted devices preserved.'));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-ack-update';
      btn.className = 'btn btn-sm';
      btn.textContent = 'Dismiss';
      btn.addEventListener('click', () => window.beamdrop.ackUpdateBanner());
      updBanner.appendChild(span);
      updBanner.appendChild(btn);
    } else {
      updBanner.classList.add('hidden');
    }
  }

  if (qrMode === 'beam' && $('qr-img').src !== state.qrDataUrl) {
    $('qr-img').src = state.qrDataUrl;
    $('qr-large-img').src = state.qrDataUrl;
  }

  const displayUrl = hideIp
    ? String(state.url || '').replace(/\/\/[^:/]+/, '//•••.•••.•••.•••')
    : state.url;
  $('server-url').textContent = displayUrl;
  $('qr-large-url').textContent = displayUrl;
  applyMaskUi();
  $('chk-approval').checked = state.requireApproval;
  $('chk-room-mode').checked = Boolean(state.roomMode);
  if ($('chk-read-only-room')) $('chk-read-only-room').checked = Boolean(state.readOnlyRoom);
  if ($('chk-disable-pin')) $('chk-disable-pin').checked = Boolean(state.disablePin);
  $('chk-one-time').checked = Boolean(state.oneTimeShare);
  if (state.peers) renderPeers(state.peers);
  $('save-dir-path').textContent = state.saveDir;
  $('rail-save-label').textContent = state.saveDir.split(/[/\\]/).pop() || 'Save Folder';

  const mdnsEl = $('mdns-pill');
  if (state.mdnsUrl) {
    mdnsEl.textContent = state.mdnsUrl;
    mdnsEl.classList.remove('hidden');
  } else {
    mdnsEl.classList.add('hidden');
  }

  const dot = $('lan-status-dot');
  const txt = $('lan-status-text');
  if (!state.lanReachable) {
    dot.classList.add('warn');
    txt.textContent = 'Check Firewall';
  } else if (state.wellbeing?.storage?.lowDisk) {
    dot.classList.add('warn');
    txt.textContent = 'Low Disk';
  } else {
    dot.classList.remove('warn');
    const count = Array.isArray(state.sessions) ? state.sessions.length : 0;
    if (count > 0) {
      txt.textContent = state.useHttps ? `Secured · ${count}` : `Connected · ${count}`;
    } else {
      txt.textContent = state.useHttps ? 'Secured' : 'Active';
    }
  }
  if (state.wellbeing) renderWellbeing(state.wellbeing);
  renderNetworkBanner(state);

  const ifacesSig = `${state.selectedAddress}|${JSON.stringify(state.interfaces)}`;
  if (ifacesSig !== lastIfacesSig) {
    lastIfacesSig = ifacesSig;
    const activeIface = state.interfaces.find((i) => i.address === state.selectedAddress);
    const fmtIface = (i) => `${i.isUsbTether ? '[USB] ' : ''}${i.name} (${hideIp ? '•••.•••.•••.•••' : i.address})`;
    $('iface-current').textContent = activeIface ? fmtIface(activeIface) : (hideIp ? '•••.•••.•••.•••' : state.selectedAddress);

    const menu = $('iface-menu');
    menu.textContent = '';
    for (const iface of state.interfaces) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `custom-select-opt${iface.address === state.selectedAddress ? ' active' : ''}`;
      btn.textContent = fmtIface(iface);
      btn.addEventListener('click', () => {
        menu.classList.add('hidden');
        window.beamdrop.selectInterface(iface.address);
      });
      menu.appendChild(btn);
    }
  }

  renderFiles(state.files);
  renderSessions(state.sessions);
  renderTrusted(state.trustedDevices || []);
  renderClipboard(state.clipboard);
}

let networkBannerDismissed = false;
function renderNetworkBanner(state) {
  const banner = $('network-alert-banner');
  if (!banner) return;
  const altIface = Array.isArray(state.interfaces)
    ? state.interfaces.find((i) => i.address !== state.selectedAddress && i.score > 0)
    : null;
  const vpnWarn = Boolean(state.vpnDetected && /vpn|tailscale|zerotier|wireguard/i.test(state.selectedName || ''));
  if ((state.lanReachable && !vpnWarn) || networkBannerDismissed) {
    banner.classList.add('hidden');
    banner.textContent = '';
    return;
  }
  banner.classList.remove('hidden');
  banner.textContent = '';

  const msg = document.createElement('span');
  if (!state.lanReachable) {
    msg.textContent = state.platform === 'win32'
      ? `Local Wi-Fi port ${state.port} looks blocked. Phones may not connect until Firewall or Hotspot is enabled.`
      : `Local Wi-Fi port ${state.port} looks unreachable. Allow port ${state.port} in your firewall or switch adapters.`;
  } else {
    const vpnLabel = (state.vpnNames && state.vpnNames[0]) || 'VPN';
    msg.textContent = `VPN adapter (${vpnLabel}) detected. Switch to local Wi-Fi/USB IP if phones time out.`;
  }

  const actions = document.createElement('div');
  actions.className = 'btn-row';

  if (altIface) {
    const swBtn = document.createElement('button');
    swBtn.className = 'btn btn-primary btn-sm';
    swBtn.textContent = `Switch to ${altIface.isUsbTether ? 'USB' : altIface.name}`;
    swBtn.addEventListener('click', () => window.beamdrop.selectInterface(altIface.address));
    actions.appendChild(swBtn);
  }

  if (state.platform === 'win32') {
    const fwBtn = document.createElement('button');
    fwBtn.className = 'btn btn-primary btn-sm';
    fwBtn.textContent = 'Fix Firewall';
    fwBtn.addEventListener('click', async () => {
      const ok = await window.beamdrop.fixFirewall();
      showToast(ok ? 'Firewall rule added' : 'Firewall prompt cancelled');
      await window.beamdrop.refreshNetwork();
    });
    actions.appendChild(fwBtn);

    const hsBtn = document.createElement('button');
    hsBtn.className = 'btn btn-sm';
    hsBtn.textContent = 'Hotspot';
    hsBtn.addEventListener('click', () => window.beamdrop.openHotspot());
    actions.appendChild(hsBtn);
  } else if (state.platform === 'linux' && state.linuxFirewallCmd) {
    const ufwBtn = document.createElement('button');
    ufwBtn.className = 'btn btn-primary btn-sm';
    ufwBtn.textContent = `Copy: ${state.linuxFirewallCmd}`;
    ufwBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(state.linuxFirewallCmd);
      showToast('Firewall command copied');
    });
    actions.appendChild(ufwBtn);
  }

  const dismissBtn = document.createElement('button');
  dismissBtn.className = 'btn btn-sm';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.addEventListener('click', () => {
    networkBannerDismissed = true;
    banner.classList.add('hidden');
  });
  actions.appendChild(dismissBtn);

  banner.appendChild(msg);
  banner.appendChild(actions);
}

function updatePcBatchBar() {
  const bar = $('pc-batch-bar');
  if (selectedFileIds.size === 0) {
    bar.classList.add('hidden');
  } else {
    bar.classList.remove('hidden');
    $('pc-sel-count').textContent = `${selectedFileIds.size} selected`;
  }
}

async function openMediaPreview(file) {
  if (file.isDirectory) return;
  const kind = getFileKind(file);
  if (!['video', 'image', 'audio', 'text'].includes(kind)) return;

  currentPreviewFile = file;
  $('media-title').textContent = file.name;
  const videoEl = $('pc-video-player');
  const imgEl = $('pc-image-player');
  const audioEl = $('pc-audio-player');
  const textEl = $('pc-text-player');
  const statusEl = $('media-status');
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.classList.add('hidden');
  }
  const url = previewStreamUrl(file);

  videoEl.onerror = null;
  videoEl.pause();
  videoEl.classList.add('hidden');
  videoEl.removeAttribute('src');
  videoEl.querySelectorAll('track').forEach((t) => t.remove());
  imgEl.classList.add('hidden');
  imgEl.removeAttribute('src');
  audioEl.pause();
  audioEl.classList.add('hidden');
  audioEl.removeAttribute('src');
  textEl.classList.add('hidden');
  textEl.textContent = '';

  if (kind === 'video') {
    let triedTranscode = false;
    videoEl.classList.remove('hidden');
    videoEl.onerror = () => {
      if (!triedTranscode && currentState?.localBaseUrl && currentState?.localPreviewToken) {
        triedTranscode = true;
        if (statusEl) {
          statusEl.textContent = 'Transcoding video for in-app playback...';
          statusEl.classList.remove('hidden');
        }
        videoEl.src = `${currentState.localBaseUrl}/api/files/${encodeURIComponent(file.id)}/remux?transcode=1&token=${encodeURIComponent(currentState.localPreviewToken)}`;
        videoEl.load();
        videoEl.play().catch(() => {});
        return;
      }
      if (statusEl) {
        statusEl.textContent = 'Cannot decode this video in-app. Click "Open in Player" above.';
        statusEl.classList.remove('hidden');
      }
    };
    videoEl.onloadeddata = () => {
      if (statusEl) statusEl.classList.add('hidden');
    };
    videoEl.src = url;
    if (currentState?.localBaseUrl && currentState?.localPreviewToken) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.srclang = 'en';
      track.label = 'Subtitles';
      track.default = true;
      track.src = `${currentState.localBaseUrl}/api/files/${encodeURIComponent(file.id)}/subtitles?token=${encodeURIComponent(currentState.localPreviewToken)}`;
      videoEl.appendChild(track);
    }
    videoEl.load();
    videoEl.play().catch(() => {});
  } else if (kind === 'image') {
    imgEl.classList.remove('hidden');
    imgEl.src = url;
  } else if (kind === 'audio') {
    audioEl.classList.remove('hidden');
    audioEl.src = url;
  } else if (kind === 'text') {
    textEl.textContent = 'Loading preview...';
    textEl.classList.remove('hidden');
    try {
      const res = await fetch(url, { headers: { Range: 'bytes=0-2097151' } });
      const txt = await res.text();
      textEl.textContent = file.size > 2097152 ? `${txt}\n\n... (preview capped at 2 MB)` : txt;
    } catch {
      textEl.textContent = 'Could not load text preview.';
    }
  }
  $('media-modal').classList.remove('hidden');
}

function renderFiles(files, force = false) {
  const sig = JSON.stringify(files);
  if (!force && sig === lastFilesSig) return;
  lastFilesSig = sig;
  allFiles = files;

  const totalBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);
  $('nav-files-count').textContent = String(files.length);
  $('share-summary').textContent = `${files.length} item${files.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)} · Up to 1 TB per file`;

  const container = $('files-container');
  container.textContent = '';

  const filtered = files.filter((file) => {
    const kind = getFileKind(file);
    if (activeFilter !== 'all' && kind !== activeFilter) return false;
    if (searchQuery && !file.name.toLowerCase().includes(searchQuery)) return false;
    return true;
  });

  if (filtered.length === 0) {
    if (files.length === 0) {
      const card = document.createElement('div');
      card.className = 'onboarding-card';
      const h = document.createElement('strong');
      h.textContent = 'Ready to share';
      const steps = document.createElement('div');
      steps.className = 'onboarding-steps';
      [
        ['01', 'Drop Files or Folders', 'Drag videos, photos, or folders anywhere on this window.'],
        ['02', 'Connect Phone', 'Open the Connect tab to scan the QR code or copy the link.'],
        ['03', 'Stream or Download', 'Play videos or download files directly on your phone.']
      ].forEach(([num, title, desc]) => {
        const b = document.createElement('div');
        b.className = 'step-box';
        const n = document.createElement('div');
        n.className = 'step-num';
        n.textContent = num;
        const t = document.createElement('strong');
        t.textContent = title;
        const p = document.createElement('p');
        p.textContent = desc;
        b.appendChild(n);
        b.appendChild(t);
        b.appendChild(p);
        steps.appendChild(b);
      });
      card.appendChild(h);
      card.appendChild(steps);
      container.appendChild(card);
    } else {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No files match the current filter.';
      container.appendChild(empty);
    }
    updatePcBatchBar();
    return;
  }

  const slice = filtered.slice(0, visibleLimit);
  for (const file of slice) {
    const kind = getFileKind(file);
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = shareLayout === 'grid' ? 'custom-chk card-chk' : 'custom-chk';
    chk.checked = selectedFileIds.has(file.id);
    chk.addEventListener('change', () => {
      if (chk.checked) selectedFileIds.add(file.id);
      else selectedFileIds.delete(file.id);
      updatePcBatchBar();
    });

    if (shareLayout === 'grid') {
      const card = document.createElement('div');
      card.className = 'gallery-card';
      card.tabIndex = 0;

      const thumbBox = document.createElement('div');
      thumbBox.className = 'gallery-thumb-box';
      thumbBox.appendChild(chk);

      if (kind === 'image' && currentState?.localPreviewToken) {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.src = previewStreamUrl(file);
        img.alt = file.name;
        thumbBox.appendChild(img);
      } else if (kind === 'video' && currentState?.localPreviewToken && !currentState?.settings?.lowMemoryMode && files.length <= 30) {
        const vid = document.createElement('video');
        vid.preload = 'metadata';
        vid.muted = true;
        vid.src = `${previewStreamUrl(file)}#t=0.5`;
        thumbBox.appendChild(vid);
      } else {
        thumbBox.appendChild(createSvgIcon(kind, 'gallery-placeholder'));
      }

      const extBadge = document.createElement('span');
      extBadge.className = 'ext-badge';
      extBadge.textContent = getExtLabel(file);
      thumbBox.appendChild(extBadge);
      thumbBox.addEventListener('click', (e) => {
        if (e.target !== chk) openMediaPreview(file);
      });

      const body = document.createElement('div');
      body.className = 'gallery-body';

      const nameEl = document.createElement('div');
      nameEl.className = 'item-name';
      nameEl.textContent = file.name;
      if (file.isRisky) {
        const riskPill = document.createElement('span');
        riskPill.className = 'risky-badge';
        riskPill.textContent = 'Executable';
        nameEl.appendChild(riskPill);
      }

      const subEl = document.createElement('div');
      subEl.className = 'item-sub';
      subEl.textContent = file.isDirectory ? `Folder (.zip) · ${file.source.toUpperCase()}` : `${formatBytes(file.size)} · ${file.source.toUpperCase()}`;

      const actions = document.createElement('div');
      actions.className = 'gallery-actions';
      if (['video', 'image', 'audio', 'text'].includes(kind)) {
        const prevBtn = document.createElement('button');
        prevBtn.className = 'btn btn-sm';
        prevBtn.textContent = kind === 'video' ? 'Play' : kind === 'audio' ? 'Listen' : kind === 'text' ? 'Read' : 'View';
        prevBtn.addEventListener('click', () => openMediaPreview(file));
        actions.appendChild(prevBtn);
      } else {
        const spacer = document.createElement('span');
        actions.appendChild(spacer);
      }

      const pushBtn = document.createElement('button');
      pushBtn.className = 'btn btn-sm';
      pushBtn.textContent = t('push');
      pushBtn.addEventListener('click', async () => {
        const res = await window.beamdrop.pushRoom({ fileId: file.id, title: file.name });
        showToast(res?.ok ? `Pushed "${file.name}" to Room` : 'Push failed');
      });
      actions.appendChild(pushBtn);

      const remBtn = document.createElement('button');
      remBtn.className = 'btn btn-sm';
      remBtn.textContent = t('remove');
      remBtn.addEventListener('click', () => window.beamdrop.removeSharedItem(file.id));
      actions.appendChild(remBtn);

      body.appendChild(nameEl);
      body.appendChild(subEl);
      body.appendChild(actions);
      card.appendChild(thumbBox);
      card.appendChild(body);
      if (!file.isDirectory && file.filePath && window.beamdrop.dragOutFile) {
        card.draggable = true;
        card.addEventListener('dragstart', (ev) => {
          ev.preventDefault();
          window.beamdrop.dragOutFile(file.filePath);
        });
      }
      container.appendChild(card);
    } else {
      const row = document.createElement('div');
      row.className = 'item-row';
      if (!file.isDirectory && file.filePath && window.beamdrop.dragOutFile) {
        row.draggable = true;
        row.addEventListener('dragstart', (ev) => {
          ev.preventDefault();
          window.beamdrop.dragOutFile(file.filePath);
        });
      }
      row.appendChild(chk);
      row.appendChild(createSvgIcon(kind));

      const meta = document.createElement('div');
      meta.className = 'item-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'item-name';
      nameEl.textContent = file.name;
      if (file.isRisky) {
        const riskPill = document.createElement('span');
        riskPill.className = 'risky-badge';
        riskPill.textContent = 'Executable';
        nameEl.appendChild(riskPill);
      }
      const subEl = document.createElement('div');
      subEl.className = 'item-sub';
      subEl.textContent = file.isDirectory
        ? `Folder (.zip) · From ${file.source.toUpperCase()}`
        : `${getExtLabel(file)} · ${formatBytes(file.size)} · From ${file.source.toUpperCase()}`;
      meta.appendChild(nameEl);
      meta.appendChild(subEl);
      row.appendChild(meta);

      const btns = document.createElement('div');
      btns.className = 'btn-row';
      if (kind === 'video' || kind === 'image') {
        const prevBtn = document.createElement('button');
        prevBtn.className = 'btn btn-sm';
        prevBtn.textContent = kind === 'video' ? 'Play' : 'View';
        prevBtn.addEventListener('click', () => openMediaPreview(file));
        btns.appendChild(prevBtn);
      }
      const pushBtn = document.createElement('button');
      pushBtn.className = 'btn btn-sm';
      pushBtn.textContent = t('push');
      pushBtn.addEventListener('click', async () => {
        const res = await window.beamdrop.pushRoom({ fileId: file.id, title: file.name });
        showToast(res?.ok ? `Pushed "${file.name}" to Room` : 'Push failed');
      });
      btns.appendChild(pushBtn);

      const remBtn = document.createElement('button');
      remBtn.className = 'btn btn-sm';
      remBtn.textContent = t('remove');
      remBtn.addEventListener('click', () => window.beamdrop.removeSharedItem(file.id));
      btns.appendChild(remBtn);

      row.appendChild(btns);
      container.appendChild(row);
    }
  }

  if (filtered.length > visibleLimit) {
    const moreBtn = document.createElement('button');
    moreBtn.className = 'btn btn-sm';
    moreBtn.textContent = `Show More (${filtered.length - visibleLimit} remaining)`;
    moreBtn.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      renderFiles(allFiles, true);
    });
    container.appendChild(moreBtn);
  }
  updatePcBatchBar();
}

function renderTransfers() {
  const items = Array.from(transfers.values());
  const active = items.filter((t) => t.status === 'active');
  const speedSum = active.reduce((acc, t) => acc + (t.speedBps || 0), 0);
  $('nav-transfers-count').textContent = String(active.length || items.length);
  $('transfers-summary').textContent = active.length > 0
    ? `${active.length} active · ${(speedSum / (1024 * 1024)).toFixed(1)} MB/s`
    : `${items.length} recent transfer${items.length === 1 ? '' : 's'}`;

  const list = $('transfers-list');
  list.textContent = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No active or recent transfers.';
    list.appendChild(empty);
    return;
  }

  for (const t of items.reverse()) {
    const row = document.createElement('div');
    row.className = 'item-row';

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const nameEl = document.createElement('div');
    nameEl.className = 'item-name';

    const badge = document.createElement('span');
    const isDownload = t.direction === 'download';
    badge.className = `dir-badge ${isDownload ? 'dir-down' : 'dir-up'}`;
    badge.textContent = isDownload ? 'PC -> DEVICE' : 'DEVICE -> PC';

    nameEl.appendChild(badge);
    nameEl.appendChild(document.createTextNode(t.filename));

    const subEl = document.createElement('div');
    subEl.className = 'item-sub';
    if (t.status === 'completed') {
      subEl.textContent = `Completed · ${formatBytes(t.totalSize)}`;
    } else if (t.status === 'cancelled') {
      subEl.textContent = 'Cancelled';
    } else if (t.status === 'error') {
      subEl.textContent = 'Transfer interrupted';
    } else {
      const total = Number(t.totalSize) || 0;
      const pct = Math.min(100, Math.max(0, Number(t.percent) || 0));
      const received = Number.isFinite(Number(t.receivedBytes))
        ? Number(t.receivedBytes)
        : (total > 0 && pct > 0 ? Math.round((pct / 100) * total) : 0);
      const speed = Number(t.speedBps) || 0;
      const mbps = (speed / (1024 * 1024)).toFixed(1);
      const etaVal = Number.isFinite(Number(t.etaSec))
        ? Math.max(0, Math.round(Number(t.etaSec)))
        : (speed > 0 && total > received ? Math.max(0, Math.round((total - received) / speed)) : null);
      const etaText = etaVal !== null ? ` · ETA ${etaVal}s` : '';
      subEl.textContent = `${pct}% · ${formatBytes(received)} / ${formatBytes(total)} · ${mbps} MB/s${etaText}`;
    }

    const bar = document.createElement('div');
    bar.className = 'progress-bar';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${t.percent || 0}%`;
    bar.appendChild(fill);

    meta.appendChild(nameEl);
    meta.appendChild(subEl);
    meta.appendChild(bar);
    row.appendChild(meta);

    if (t.status === 'completed' && t.filePath) {
      const revealBtn = document.createElement('button');
      revealBtn.className = 'btn btn-sm';
      revealBtn.textContent = 'Show in Folder';
      revealBtn.addEventListener('click', () => window.beamdrop.showInFolder(t.filePath));
      row.appendChild(revealBtn);
    }

    list.appendChild(row);
  }
}

function renderSessions(sessions) {
  const sig = JSON.stringify(sessions);
  if (sig === lastSessionsSig) return;
  lastSessionsSig = sig;
  $('session-count').textContent = String(sessions.length);
  $('nav-devices-count').textContent = String(sessions.length);
  const list = $('sessions-list');
  list.textContent = '';

  if (sessions.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No connected devices';
    list.appendChild(li);
    return;
  }

  for (const s of sessions) {
    const li = document.createElement('li');
    li.className = 'session-item';
    const label = document.createElement('span');
    label.className = 'truncate';
    label.textContent = `${s.deviceName} — ${currentState?.settings?.hideIp ? '•••.•••.•••.•••' : s.ip}`;
    const kickBtn = document.createElement('button');
    kickBtn.className = 'btn-link danger';
    kickBtn.textContent = 'Kick';
    kickBtn.addEventListener('click', () => {
      window.beamdrop.revokeSession(s.id);
      showToast(`Disconnected ${s.deviceName}`);
    });
    li.appendChild(label);
    li.appendChild(kickBtn);
    list.appendChild(li);
  }
}

function renderTrusted(trusted) {
  const sig = JSON.stringify(trusted);
  if (sig === lastTrustedSig) return;
  lastTrustedSig = sig;
  const wrap = $('trusted-wrap');
  const list = $('trusted-list');
  $('trusted-count').textContent = String(trusted.length);
  list.textContent = '';
  if (trusted.length === 0) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  for (const td of trusted) {
    const li = document.createElement('li');
    li.className = 'session-item';
    const label = document.createElement('span');
    label.className = 'truncate';
    label.textContent = td.deviceName;
    const forgetBtn = document.createElement('button');
    forgetBtn.className = 'btn-link danger';
    forgetBtn.textContent = 'Forget';
    forgetBtn.addEventListener('click', () => {
      window.beamdrop.revokeTrusted(td.id);
      showToast(`Forgot ${td.deviceName}`);
    });
    li.appendChild(label);
    li.appendChild(forgetBtn);
    list.appendChild(li);
  }
}

function renderClipboard(entries) {
  const sig = JSON.stringify(entries);
  if (sig === lastClipSig) return;
  lastClipSig = sig;
  const list = $('clip-list');
  list.textContent = '';
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'item-row';
    const meta = document.createElement('div');
    meta.className = 'item-meta';
    const textEl = document.createElement('div');
    textEl.className = 'item-name';
    let revealed = !entry.expiresAt;
    const syncClipText = () => {
      textEl.textContent = revealed ? entry.text : '•••••••••••• (Protected secret)';
    };
    syncClipText();
    const subEl = document.createElement('div');
    subEl.className = 'item-sub';
    subEl.textContent = `From ${entry.from} · ${new Date(entry.timestamp).toLocaleTimeString()}${entry.expiresAt ? ' · Burn 60s' : ''}`;
    meta.appendChild(textEl);
    meta.appendChild(subEl);

    const btns = document.createElement('div');
    btns.className = 'btn-row';
    const eyeBtn = document.createElement('button');
    eyeBtn.className = 'btn btn-sm';
    eyeBtn.textContent = revealed ? 'Hide' : 'Reveal';
    eyeBtn.addEventListener('click', () => {
      revealed = !revealed;
      eyeBtn.textContent = revealed ? 'Hide' : 'Reveal';
      syncClipText();
    });
    btns.appendChild(eyeBtn);
    if (isSafeHttpUrl(entry.text)) {
      const openLink = document.createElement('a');
      openLink.className = 'btn btn-sm';
      openLink.href = entry.text.trim();
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = 'Open';
      btns.appendChild(openLink);
    }
    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn btn-sm';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(entry.text);
      showToast('Copied');
    });
    btns.appendChild(copyBtn);

    row.appendChild(meta);
    row.appendChild(btns);
    list.appendChild(row);
  }
}

function renderApprovalBanner() {
  const banner = $('approval-banner');
  banner.textContent = '';
  if (pendingChallenges.length === 0) {
    banner.classList.add('hidden');
    return;
  }
  const ch = pendingChallenges[0];
  banner.classList.remove('hidden');

  const msg = document.createElement('span');
  msg.textContent = `${ch.deviceName} (${ch.ip}) wants to connect.`;
  const actions = document.createElement('div');
  actions.className = 'btn-row';

  const allowBtn = document.createElement('button');
  allowBtn.className = 'btn btn-primary btn-sm';
  allowBtn.textContent = 'Allow';
  allowBtn.addEventListener('click', async () => {
    await window.beamdrop.approveChallenge(ch.id, true, false);
    pendingChallenges.shift();
    renderApprovalBanner();
    showToast(`${ch.deviceName} connected`);
  });

  const trustBtn = document.createElement('button');
  trustBtn.className = 'btn btn-sm';
  trustBtn.textContent = 'Allow & Remember';
  trustBtn.addEventListener('click', async () => {
    await window.beamdrop.approveChallenge(ch.id, true, true);
    pendingChallenges.shift();
    renderApprovalBanner();
    showToast(`${ch.deviceName} remembered`);
  });

  const blockBtn = document.createElement('button');
  blockBtn.className = 'btn btn-sm danger';
  blockBtn.textContent = 'Block';
  blockBtn.addEventListener('click', async () => {
    await window.beamdrop.approveChallenge(ch.id, false, false);
    pendingChallenges.shift();
    renderApprovalBanner();
  });

  actions.appendChild(allowBtn);
  actions.appendChild(trustBtn);
  actions.appendChild(blockBtn);
  banner.appendChild(msg);
  banner.appendChild(actions);
}

// Window Controls & Nav Rail
$('win-min').addEventListener('click', () => window.beamdrop.minimizeWindow());
$('win-max').addEventListener('click', () => window.beamdrop.maximizeWindow());
$('win-close').addEventListener('click', () => window.beamdrop.closeWindow());

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

$('btn-rail-save').addEventListener('click', () => window.beamdrop.openSaveDir());
$('btn-rail-theme').addEventListener('click', async () => {
  const next = selectedTheme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  await window.beamdrop.updateSettings({ theme: next });
});

// Layout & Filter Controls
document.querySelectorAll('#layout-seg .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyShareLayout(btn.dataset.layout);
    renderFiles(allFiles, true);
  });
});

document.querySelectorAll('.pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    activeFilter = pill.dataset.filter;
    renderFiles(allFiles, true);
  });
});

$('file-search').addEventListener('input', (e) => {
  searchQuery = e.target.value.trim().toLowerCase();
  $('btn-clear-search').classList.toggle('hidden', !searchQuery);
  renderFiles(allFiles, true);
});
$('btn-clear-search').addEventListener('click', () => {
  $('file-search').value = '';
  searchQuery = '';
  $('btn-clear-search').classList.add('hidden');
  renderFiles(allFiles, true);
});

// Batch controls on PC
$('btn-pc-sel-all').addEventListener('click', () => {
  for (const f of allFiles) selectedFileIds.add(f.id);
  renderFiles(allFiles, true);
});
$('btn-pc-clear-sel').addEventListener('click', () => {
  selectedFileIds.clear();
  renderFiles(allFiles, true);
});
$('btn-pc-batch-remove').addEventListener('click', async () => {
  for (const id of Array.from(selectedFileIds)) {
    await window.beamdrop.removeSharedItem(id);
    selectedFileIds.delete(id);
  }
  updatePcBatchBar();
  showToast('Removed selected files');
});

// Adapter Dropdown & Connect View
$('iface-trigger').addEventListener('click', (e) => {
  e.stopPropagation();
  $('iface-menu').classList.toggle('hidden');
});
document.addEventListener('click', () => $('iface-menu').classList.add('hidden'));

$('btn-refresh-net').addEventListener('click', async () => {
  await window.beamdrop.refreshNetwork();
  showToast('Networks refreshed');
});
$('btn-copy-url').addEventListener('click', () => {
  navigator.clipboard.writeText($('server-url').textContent);
  showToast('Address copied');
});
$('btn-copy-invite').addEventListener('click', () => {
  if (!currentQrUrl) return;
  navigator.clipboard.writeText(currentQrUrl);
  showToast('One-tap link copied');
});
$('btn-regen-pin').addEventListener('click', () => {
  window.beamdrop.regeneratePin();
  showToast('New PIN generated');
});
$('btn-pin-eye')?.addEventListener('click', () => {
  pinMasked = !pinMasked;
  applyMaskUi();
});
$('btn-qr-eye')?.addEventListener('click', () => {
  qrMasked = !qrMasked;
  applyMaskUi();
});
$('btn-panic-lock')?.addEventListener('click', async () => {
  if (window.beamdrop.panicLock) {
    await window.beamdrop.panicLock();
    showToast('Panic Lock: All guests disconnected, PIN & QR rotated');
  }
});
window.beamdrop.onWindowBlur?.(() => {
  pinMasked = true;
  qrMasked = true;
  applyMaskUi();
});
$('chk-approval').addEventListener('change', (e) => window.beamdrop.setRequireApproval(e.target.checked));
$('chk-room-mode').addEventListener('change', (e) => window.beamdrop.setRoomMode(e.target.checked));
$('chk-one-time').addEventListener('change', (e) => window.beamdrop.setOneTimeShare(e.target.checked));
$('btn-change-save').addEventListener('click', () => openP4inzPicker('saveDir'));
$('btn-open-save').addEventListener('click', () => window.beamdrop.openSaveDir());
$('btn-revoke').addEventListener('click', () => {
  window.beamdrop.revokeSessions();
  showToast('All devices disconnected');
});
$('btn-pick-files').addEventListener('click', () => openP4inzPicker('files'));
$('btn-pick-folder').addEventListener('click', () => openP4inzPicker('folder'));
$('btn-clear-files').addEventListener('click', async () => {
  selectedFileIds.clear();
  await window.beamdrop.clearSharedItems();
  showToast('Shared list cleared');
});
$('btn-clear-transfers').addEventListener('click', () => {
  const now = Date.now();
  let removed = 0;
  for (const [id, t] of Array.from(transfers.entries())) {
    const isLive = t.status === 'active' && t._updatedAt && (now - t._updatedAt) < 15_000;
    if (!isLive) {
      transfers.delete(id);
      removed += 1;
    }
  }
  clearTimeout(transferRenderTimer);
  transferRenderTimer = null;
  renderTransfers();
  showToast(removed > 0 ? 'Transfer history cleared' : 'No completed transfers to clear');
});
$('btn-paste-send').addEventListener('click', async () => {
  const entry = await window.beamdrop.pasteAndSendClipboard();
  if (entry) showToast('Clipboard sent');
  else showToast('Clipboard is empty');
});

const sendClipboardText = async () => {
  const val = $('clip-input').value.trim();
  if (!val) return;
  const burnAfterSec = $('chk-burn-clip')?.checked ? 60 : 0;
  await window.beamdrop.sendClipboard(val, burnAfterSec);
  $('clip-input').value = '';
  showToast(burnAfterSec ? 'Sent (auto-burns in 60s)' : 'Sent');
};
$('btn-send-clip').addEventListener('click', sendClipboardText);
$('clip-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendClipboardText();
  }
});

// Full-window Drag & Drop
const dropBar = $('drop-zone');
document.body.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('window-drag');
  dropBar.classList.add('drag-over');
});
document.body.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) {
    document.body.classList.remove('window-drag');
    dropBar.classList.remove('drag-over');
  }
});
document.body.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('window-drag');
  dropBar.classList.remove('drag-over');
  const paths = [];
  for (const file of e.dataTransfer.files) {
    const p = window.beamdrop.getDroppedFilePath(file);
    if (p) paths.push(p);
  }
  if (paths.length > 0) {
    await window.beamdrop.addPaths(paths);
    switchView('share');
    showToast(`Added ${paths.length} item(s)`);
  }
});

// Modals: Media, QR, Help, Settings, Auto-Updater
function closeMediaModal() {
  const v = $('pc-video-player');
  v.pause();
  v.removeAttribute('src');
  v.querySelectorAll('track').forEach((t) => t.remove());
  v.load();
  const a = $('pc-audio-player');
  a.pause();
  a.removeAttribute('src');
  a.load();
  $('pc-image-player').removeAttribute('src');
  $('pc-text-player').textContent = '';
  $('media-modal').classList.add('hidden');
}

$('btn-close-media').addEventListener('click', closeMediaModal);
if ($('btn-media-open-external')) {
  $('btn-media-open-external').addEventListener('click', () => {
    if (currentPreviewFile?.filePath && window.beamdrop?.openFile) {
      window.beamdrop.openFile(currentPreviewFile.filePath);
    }
  });
}

document.querySelectorAll('.modal').forEach((modalEl) => {
  modalEl.addEventListener('click', (e) => {
    if (e.target !== modalEl) return;
    if (modalEl.id === 'media-modal') closeMediaModal();
    else modalEl.classList.add('hidden');
  });
});
$('btn-media-reveal').addEventListener('click', () => {
  if (currentPreviewFile) {
    window.beamdrop.openSaveDir();
  }
});

$('qr-img').addEventListener('click', () => $('qr-modal').classList.remove('hidden'));
$('btn-close-qr').addEventListener('click', () => $('qr-modal').classList.add('hidden'));

$('btn-open-help').addEventListener('click', () => $('help-modal').classList.remove('hidden'));
$('btn-close-help').addEventListener('click', () => $('help-modal').classList.add('hidden'));

document.querySelectorAll('#help-tabs .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.helpTab;
    document.querySelectorAll('#help-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.help-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `help-pane-${target}`));
  });
});

document.querySelectorAll('#theme-seg .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.themeVal));
});

$('btn-port-dec').addEventListener('click', () => {
  $('set-port').value = String(Math.max(1024, (Number($('set-port').value) || 5050) - 1));
});
$('btn-port-inc').addEventListener('click', () => {
  $('set-port').value = String(Math.min(65535, (Number($('set-port').value) || 5050) + 1));
});

let selectedDefaultLayout = 'grid';

function syncDefaultLayoutSeg(val) {
  selectedDefaultLayout = val === 'list' ? 'list' : 'grid';
  document.querySelectorAll('#layout-default-seg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.layoutVal === selectedDefaultLayout);
  });
}

document.querySelectorAll('#layout-default-seg .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => syncDefaultLayoutSeg(btn.dataset.layoutVal));
});

$('btn-hide-ip')?.addEventListener('click', async () => {
  const next = !Boolean(currentState?.settings?.hideIp);
  const state = await window.beamdrop.updateSettings({ hideIp: next });
  if (state) renderState(state);
  showToast(next ? 'IP hidden (Privacy Mode)' : 'IP visible');
});

$('chk-read-only-room')?.addEventListener('change', (e) => {
  window.beamdrop.setReadOnlyRoom?.(e.target.checked);
});
$('chk-disable-pin')?.addEventListener('change', (e) => {
  window.beamdrop.setDisablePin?.(e.target.checked);
});
$('btn-ephemeral-preset')?.addEventListener('click', async () => {
  await window.beamdrop.setOneTimeShare(true);
  await window.beamdrop.updateSettings({ oneTimeShare: true, clearOnQuit: true, shareExpiryMinutes: 15 });
  if ($('set-clear-quit')) $('set-clear-quit').checked = true;
  if ($('set-share-expiry')) $('set-share-expiry').value = '15';
  showToast('Ephemeral Session active (15 min + One-Time + Clear on Quit)');
});

let activeSettingsCat = 'all';

function filterSettingsView(cat, query) {
  activeSettingsCat = cat || 'all';
  const q = (query || '').trim().toLowerCase();
  const sections = document.querySelectorAll('#settings-modal .settings-section');
  const tabs = document.querySelectorAll('#settings-cat-tabs .seg-btn');
  tabs.forEach((btn) => {
    const isMatch = !q && btn.dataset.scat === activeSettingsCat;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
  });
  sections.forEach((sec) => {
    const rows = sec.querySelectorAll('.setting-row');
    if (q) {
      let anyRowVisible = false;
      rows.forEach((row) => {
        const text = (row.textContent || '').toLowerCase();
        const nextEl = row.nextElementSibling;
        const helpText = nextEl && nextEl.classList.contains('setting-help') ? (nextEl.textContent || '').toLowerCase() : '';
        const match = text.includes(q) || helpText.includes(q) || (sec.querySelector('.settings-group-label')?.textContent || '').toLowerCase().includes(q);
        row.style.display = match ? '' : 'none';
        if (nextEl && nextEl.classList.contains('setting-help')) {
          nextEl.style.display = match ? '' : 'none';
        }
        if (match) anyRowVisible = true;
      });
      sec.style.display = anyRowVisible ? '' : 'none';
    } else {
      rows.forEach((row) => {
        row.style.display = '';
        const nextEl = row.nextElementSibling;
        if (nextEl && nextEl.classList.contains('setting-help')) {
          nextEl.style.display = '';
        }
      });
      const showSec = activeSettingsCat === 'all' || sec.dataset.scat === activeSettingsCat;
      sec.style.display = showSec ? '' : 'none';
    }
  });
}

if ($('settings-cat-tabs')) {
  $('settings-cat-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    if ($('settings-search')) $('settings-search').value = '';
    filterSettingsView(btn.dataset.scat || 'all', '');
  });
}

if ($('settings-search')) {
  $('settings-search').addEventListener('input', (e) => {
    filterSettingsView(activeSettingsCat, e.target.value);
  });
}

const ACCENT_HEX = {
  blue: '#3b82f6',
  emerald: '#10b981',
  violet: '#8b5cf6',
  amber: '#f59e0b',
  rose: '#f43f5e'
};
let selectedAccent = 'blue';
let selectedDensity = 'comfortable';

function applyPersonalization(accent, density) {
  selectedAccent = ACCENT_HEX[accent] ? accent : 'blue';
  selectedDensity = density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.setAttribute('data-accent', selectedAccent);
  document.documentElement.setAttribute('data-density', selectedDensity);
  document.querySelectorAll('#accent-swatches .accent-swatch').forEach((b) => {
    b.classList.toggle('active', b.dataset.accent === selectedAccent);
  });
  document.querySelectorAll('#density-seg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.densityVal === selectedDensity);
  });
}

document.querySelectorAll('#accent-swatches .accent-swatch').forEach((btn) => {
  btn.addEventListener('click', () => applyPersonalization(btn.dataset.accent, selectedDensity));
});
document.querySelectorAll('#density-seg .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyPersonalization(selectedAccent, btn.dataset.densityVal));
});

$('btn-open-settings').addEventListener('click', () => {
  if ($('settings-search')) {
    $('settings-search').value = '';
    filterSettingsView('all', '');
  }
  if (currentState && currentState.settings) {
    const s = currentState.settings;
    applyTheme(s.theme || 'dark');
    syncDefaultLayoutSeg(s.defaultShareLayout || 'grid');
    $('set-hide-ip').checked = Boolean(s.hideIp);
    if ($('set-streamer-mode')) $('set-streamer-mode').checked = Boolean(s.streamerMode);
    if ($('set-capture-shield')) $('set-capture-shield').checked = Boolean(s.captureShield);
    if ($('set-allow-capture')) $('set-allow-capture').checked = Boolean(s.allowScreenCapture);
    if ($('set-low-memory')) $('set-low-memory').checked = Boolean(s.lowMemoryMode);
    if ($('set-locale')) syncCustomSelect?.('dd-locale', 'set-locale', s.locale || 'en');
    $('set-device-name').value = s.deviceName || '';
    if ($('set-room-title')) $('set-room-title').value = s.roomTitle || '';
    if ($('set-custom-slug')) $('set-custom-slug').value = s.customSlug || '';
    const linkRows = document.querySelectorAll('#set-creator-links .creator-link-row');
    const savedLinks = Array.isArray(s.creatorLinks) ? s.creatorLinks : [];
    linkRows.forEach((row, idx) => {
      const l = savedLinks[idx] || {};
      row.querySelector('.cl-label').value = l.label || '';
      row.querySelector('.cl-url').value = l.url || '';
    });
    if ($('set-speed-limit')) syncCustomSelect?.('dd-speed-limit', 'set-speed-limit', String(s.transferSpeedLimit || 0));
    $('set-port').value = String(s.port);
    $('set-mdns').checked = Boolean(s.enableMdns);
    $('set-https').checked = Boolean(s.useHttps);
    if ($('set-airgap-mode')) $('set-airgap-mode').checked = Boolean(s.airgapMode);
    if ($('set-share-expiry')) syncCustomSelect?.('dd-share-expiry', 'set-share-expiry', String(s.shareExpiryMinutes || 0));
    $('set-autoupdate').checked = s.checkUpdatesOnStartup !== false;
    $('set-login').checked = Boolean(s.launchAtLogin);
    $('set-remux').checked = Boolean(s.ffmpegRemux);
    $('set-remux').disabled = !currentState.ffmpegAvailable;
    $('set-clear-quit').checked = Boolean(s.clearOnQuit);
    if ($('set-collect-mode')) $('set-collect-mode').checked = Boolean(s.collectMode);
    if ($('set-max-downloads')) syncCustomSelect?.('dd-max-downloads', 'set-max-downloads', String(s.maxDownloads || 0));
    $('set-context-menu').checked = Boolean(s.contextMenu);
    if ($('set-watch-sync')) $('set-watch-sync').checked = Boolean(s.watchSyncMode);
    if ($('set-duplicate-policy')) syncCustomSelect?.('dd-duplicate-policy', 'set-duplicate-policy', s.duplicatePolicy || 'rename');
    if ($('set-instant-open')) $('set-instant-open').checked = Boolean(s.instantOpen);
    if ($('set-global-hotkey')) $('set-global-hotkey').checked = s.globalHotkey !== false;
    if ($('set-auto-mask')) $('set-auto-mask').checked = Boolean(s.autoMaskOnBlur);
    $('set-minimize-tray').checked = s.minimizeToTray !== false;
    $('set-notify-complete').checked = s.notifyOnComplete !== false;
    applyPersonalization(s.accentColor || 'blue', s.uiDensity || 'comfortable');
    $('row-context-menu').classList.toggle('hidden', currentState.platform !== 'win32');
    $('watch-dir-label').textContent = s.watchDir || 'Off';
  }
  $('settings-modal').classList.remove('hidden');
});
$('btn-close-settings').addEventListener('click', () => $('settings-modal').classList.add('hidden'));

$('btn-pick-watch').addEventListener('click', () => openP4inzPicker('watchDir'));
$('btn-clear-watch').addEventListener('click', async () => {
  await window.beamdrop.clearWatchDir();
  $('watch-dir-label').textContent = 'Off';
  showToast('Watch folder cleared');
});

let qrMode = 'beam';
let wifiQrDataUrl = '';

document.querySelectorAll('#qr-mode-seg .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    qrMode = btn.dataset.qrMode === 'wifi' ? 'wifi' : 'beam';
    document.querySelectorAll('#qr-mode-seg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    $('wifi-qr-form').classList.toggle('hidden', qrMode !== 'wifi');
    if (qrMode === 'beam' && currentState?.qrDataUrl) {
      $('qr-img').src = currentState.qrDataUrl;
      $('qr-large-img').src = currentState.qrDataUrl;
    } else if (qrMode === 'wifi' && wifiQrDataUrl) {
      $('qr-img').src = wifiQrDataUrl;
      $('qr-large-img').src = wifiQrDataUrl;
    }
  });
});

$('btn-gen-wifi-qr').addEventListener('click', async () => {
  const ssid = $('wifi-ssid').value.trim();
  const password = $('wifi-pass').value;
  if (!ssid) {
    showToast('Enter Wi-Fi / Hotspot name');
    return;
  }
  const res = await window.beamdrop.getWifiQr(ssid, password);
  if (res?.ok && res.dataUrl) {
    wifiQrDataUrl = res.dataUrl;
    $('qr-img').src = res.dataUrl;
    $('qr-large-img').src = res.dataUrl;
    showToast(`Wi-Fi QR ready for ${ssid}`);
  }
});

$('btn-save-settings').addEventListener('click', async () => {
  const port = Number($('set-port').value);
  await window.beamdrop.updateSettings({
    theme: selectedTheme,
    accentColor: selectedAccent,
    uiDensity: selectedDensity,
    defaultShareLayout: selectedDefaultLayout,
    hideIp: $('set-hide-ip').checked,
    streamerMode: Boolean($('set-streamer-mode')?.checked),
    captureShield: Boolean($('set-capture-shield')?.checked),
    allowScreenCapture: Boolean($('set-allow-capture')?.checked),
    lowMemoryMode: Boolean($('set-low-memory')?.checked),
    locale: $('set-locale')?.value || 'en',
    deviceName: $('set-device-name').value.trim(),
    roomTitle: $('set-room-title')?.value.trim() || '',
    customSlug: $('set-custom-slug')?.value.trim() || '',
    creatorLinks: Array.from(document.querySelectorAll('#set-creator-links .creator-link-row')).map((row) => ({
      label: row.querySelector('.cl-label')?.value.trim() || '',
      url: row.querySelector('.cl-url')?.value.trim() || ''
    })).filter((x) => x.label && x.url),
    transferSpeedLimit: Number($('set-speed-limit')?.value || 0),
    port,
    enableMdns: $('set-mdns').checked,
    useHttps: $('set-https').checked,
    airgapMode: Boolean($('set-airgap-mode')?.checked),
    shareExpiryMinutes: Number($('set-share-expiry')?.value || 0),
    checkUpdatesOnStartup: $('set-autoupdate').checked,
    launchAtLogin: $('set-login').checked,
    ffmpegRemux: $('set-remux').checked,
    clearOnQuit: $('set-clear-quit').checked,
    collectMode: Boolean($('set-collect-mode')?.checked),
    maxDownloads: Number($('set-max-downloads')?.value || 0),
    contextMenu: $('set-context-menu').checked,
    watchSyncMode: Boolean($('set-watch-sync')?.checked),
    duplicatePolicy: $('set-duplicate-policy')?.value || 'rename',
    instantOpen: Boolean($('set-instant-open')?.checked),
    globalHotkey: Boolean($('set-global-hotkey')?.checked),
    autoMaskOnBlur: Boolean($('set-auto-mask')?.checked),
    minimizeToTray: $('set-minimize-tray').checked,
    notifyOnComplete: $('set-notify-complete').checked
  });
  $('settings-modal').classList.add('hidden');
  showToast('Settings saved');
});

$('btn-reset-settings')?.addEventListener('click', async () => {
  if (window.beamdrop.resetSettings) {
    await window.beamdrop.resetSettings();
    $('settings-modal').classList.add('hidden');
    showToast('Settings reset to defaults');
  }
});

$('btn-copy-diag').addEventListener('click', async () => {
  const report = await window.beamdrop.getDiagnostics();
  navigator.clipboard.writeText(report);
  showToast('Support info copied');
});

$('btn-fix-fw').addEventListener('click', async () => {
  const ok = await window.beamdrop.fixFirewall();
  showToast(ok ? 'Firewall rule added' : 'Firewall prompt cancelled');
});
$('btn-open-hotspot').addEventListener('click', () => window.beamdrop.openHotspot());
$('btn-adb-turbo')?.addEventListener('click', async () => {
  const res = await window.beamdrop.adbTurbo(true);
  showToast(res?.ok ? res.message : (res?.error || 'ADB USB Turbo failed'));
});
document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const id = btn.getAttribute('data-preset');
    await window.beamdrop.applyPreset(id);
    document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('btn-primary', b === btn));
    showToast(`Applied ${btn.textContent} preset`);
  });
});
$('btn-copy-obs-dock')?.addEventListener('click', () => {
  const dockUrl = currentState?.obsDockUrl || `http://127.0.0.1:${currentState?.port || 5050}/dock`;
  navigator.clipboard.writeText(dockUrl);
  showToast(`Copied OBS Dock URL: ${dockUrl}`);
});
$('btn-obs-replays')?.addEventListener('click', async () => {
  const dir = await window.beamdrop.pickObsReplays();
  if (dir) showToast(`Auto-beaming OBS Replays from ${dir}`);
});

// System Wellbeing UI
function renderWellbeing(wb) {
  const grid = $('wellbeing-grid');
  if (!grid || !wb) return;
  grid.textContent = '';

  const freeText = wb.storage?.freeBytes != null ? formatBytes(wb.storage.freeBytes) : 'Unknown';
  const rows = [
    {
      name: 'Transfer Server',
      level: wb.server?.ok ? 'ok' : 'bad',
      val: wb.server?.ok
        ? `Online · Port ${wb.server.port}${wb.server.https ? ' (HTTPS)' : ''} · ${wb.server.activeSessions}/${wb.server.maxSessions} devices`
        : 'Offline'
    },
    {
      name: 'LAN & Firewall',
      level: wb.lanReachable ? (wb.vpnDetected ? 'warn' : 'ok') : 'bad',
      val: wb.lanReachable
        ? (wb.vpnDetected ? 'Reachable (VPN active)' : 'Reachable on local Wi-Fi')
        : 'Blocked — click Fix Firewall'
    },
    {
      name: 'Save Folder Storage',
      level: wb.storage?.ok ? 'ok' : (wb.storage?.writable ? 'warn' : 'bad'),
      val: !wb.storage?.writable
        ? 'Folder not writable'
        : wb.storage?.lowDisk
          ? `Low space (${freeText} free)`
          : `Writable · ${freeText} free`
    },
    {
      name: 'Upload Pipeline',
      level: wb.uploads?.ok ? 'ok' : 'warn',
      val: `${wb.uploads?.active || 0} / ${wb.uploads?.max || 16} active uploads`
    },
    {
      name: 'Discovery & Remux',
      level: wb.mdnsEnabled ? 'ok' : 'warn',
      val: `mDNS ${wb.mdnsEnabled ? 'On' : 'Off'} · FFmpeg ${wb.ffmpeg?.available ? 'Ready' : 'Not installed'}`
    },
    {
      name: 'Process Memory',
      level: (wb.memory?.rssMb || 0) < 512 ? 'ok' : 'warn',
      val: `${wb.memory?.rssMb || 0} MB RSS`
    }
  ];

  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'wellbeing-row';
    const left = document.createElement('div');
    left.className = 'wellbeing-left';
    const dot = document.createElement('span');
    dot.className = `wellbeing-dot${r.level === 'ok' ? '' : ` ${r.level}`}`;
    const name = document.createElement('span');
    name.className = 'wellbeing-name';
    name.textContent = r.name;
    left.appendChild(dot);
    left.appendChild(name);

    const val = document.createElement('span');
    val.className = 'wellbeing-val';
    val.textContent = r.val;

    row.appendChild(left);
    row.appendChild(val);
    grid.appendChild(row);
  }
  if (wb.timestamp) {
    $('wellbeing-checked-at').textContent = `Checked at ${new Date(wb.timestamp).toLocaleTimeString()}`;
  }
}

$('lan-status-badge').addEventListener('click', async () => {
  $('wellbeing-modal').classList.remove('hidden');
  if (window.beamdrop.getWellbeing) {
    const wb = await window.beamdrop.getWellbeing();
    renderWellbeing(wb);
  }
});
$('btn-close-wellbeing').addEventListener('click', () => $('wellbeing-modal').classList.add('hidden'));
$('btn-recheck-wellbeing').addEventListener('click', async () => {
  if (!window.beamdrop.getWellbeing) return;
  const wb = await window.beamdrop.getWellbeing();
  renderWellbeing(wb);
  showToast(wb.ok && wb.lanReachable ? 'All systems healthy' : 'Check warnings above');
});

// Auto-Updater UI
async function runUpdateCheck() {
  $('btn-updater-check').disabled = true;
  $('updater-status-text').textContent = 'Checking GitHub Releases...';
  $('updater-meta-row').classList.add('hidden');
  $('updater-verify-pill').classList.add('hidden');
  $('updater-notes').classList.add('hidden');
  $('updater-progress-wrap').classList.add('hidden');
  $('btn-updater-download').classList.add('hidden');
  $('btn-updater-now').classList.add('hidden');
  $('btn-updater-quit').classList.add('hidden');
  $('btn-updater-open-release')?.classList.add('hidden');
  try {
    await window.beamdrop.checkUpdates();
    $('updater-checked-at').textContent = `Last checked: ${new Date().toLocaleTimeString()}`;
    $('updater-checked-at').classList.remove('hidden');
  } catch (err) {
    $('updater-status-text').textContent = `Could not check automatically (${err.message}). Open the release page to download manually.`;
    $('btn-updater-open-release')?.classList.remove('hidden');
  } finally {
    $('btn-updater-check').disabled = false;
  }
}

$('btn-open-updater').addEventListener('click', () => {
  $('updater-modal').classList.remove('hidden');
  runUpdateCheck();
});
$('btn-close-updater').addEventListener('click', () => $('updater-modal').classList.add('hidden'));
$('btn-updater-check').addEventListener('click', runUpdateCheck);

let selectedTargetVersion = '';
let updaterAvailableList = [];

function applyUpdaterTargetRelease(rel, currentVer) {
  if (!rel) return;
  selectedTargetVersion = rel.version || rel.latestVersion || '';
  $('updater-version-pill').textContent = `v${currentVer} → v${selectedTargetVersion}`;
  if (rel.installer?.size) {
    $('updater-size-pill').textContent = formatBytes(rel.installer.size);
    $('updater-size-pill').classList.remove('hidden');
  } else {
    $('updater-size-pill').classList.add('hidden');
  }
  $('updater-status-text').textContent = `BeamDrop v${selectedTargetVersion} is ready to download.`;
  if (rel.notes) {
    $('updater-notes').textContent = rel.notes;
    $('updater-notes').classList.remove('hidden');
  }
  if (rel.installer || (rel.fallbackInstallers && rel.fallbackInstallers.length > 0)) {
    $('btn-updater-download').classList.remove('hidden');
  }
}

$('dd-updater-trigger')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('updater-version-menu');
  document.querySelectorAll('.custom-select-menu').forEach((m) => {
    if (m !== menu) m.classList.add('hidden');
  });
  menu?.classList.toggle('hidden');
});

$('btn-visual-guide')?.addEventListener('click', () => {
  window.beamdrop.openVisualGuide?.();
});

$('btn-updater-download').addEventListener('click', async () => {
  $('btn-updater-download').classList.add('hidden');
  $('btn-updater-check').disabled = true;
  $('btn-updater-cancel').classList.remove('hidden');
  $('updater-progress-wrap').classList.remove('hidden');
  $('updater-progress-fill').style.width = '0%';
  $('updater-status-text').textContent = 'Downloading update package...';
  try {
    await window.beamdrop.downloadUpdate(selectedTargetVersion);
  } catch (err) {
    $('updater-status-text').textContent = `Auto-download failed (${err.message}). You can open the release page to download manually.`;
    $('btn-updater-cancel').classList.add('hidden');
    $('btn-updater-download').classList.remove('hidden');
    $('btn-updater-open-release')?.classList.remove('hidden');
  } finally {
    $('btn-updater-check').disabled = false;
  }
});

$('btn-updater-open-release')?.addEventListener('click', () => {
  window.beamdrop.openReleasePage?.();
});

$('btn-updater-cancel').addEventListener('click', () => window.beamdrop.cancelUpdate());
$('btn-updater-now').addEventListener('click', () => window.beamdrop.installUpdateNow());
$('btn-updater-quit').addEventListener('click', () => {
  window.beamdrop.installUpdateOnQuit();
  $('updater-modal').classList.add('hidden');
  showToast('Update will install when you quit');
});

window.beamdrop.onUpdaterStatus((st) => {
  if (st.state === 'available' && st.release) {
    $('updater-dot').classList.remove('hidden');
    $('updater-rail-label').textContent = `Update v${st.release.latestVersion}`;
    $('updater-meta-row').classList.remove('hidden');
    const list = Array.isArray(st.release.availableReleases) && st.release.availableReleases.length > 0
      ? st.release.availableReleases
      : [st.release];
    updaterAvailableList = list;
    const dd = $('dd-updater-version');
    const menu = $('updater-version-menu');
    const lbl = $('updater-version-label');
    if (dd && menu && lbl) {
      menu.textContent = '';
      // Show newest at top, plus mark Next Step vs Latest
      const newestVer = list[list.length - 1].version || st.release.latestVersion;
      const nextVer = list[0].version;
      const ordered = [...list].reverse();
      ordered.forEach((rel) => {
        const ver = rel.version || rel.latestVersion;
        const tag = ver === newestVer && list.length > 1 ? ' (Latest)' : (ver === nextVer && list.length > 1 ? ' (Next Step)' : '');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `custom-select-opt${ver === newestVer ? ' active' : ''}`;
        btn.textContent = `v${ver}${tag}`;
        btn.addEventListener('click', () => {
          menu.querySelectorAll('.custom-select-opt').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          lbl.textContent = `Target: v${ver}${tag}`;
          menu.classList.add('hidden');
          applyUpdaterTargetRelease(rel, st.release.currentVersion);
        });
        menu.appendChild(btn);
      });
      lbl.textContent = `Target: v${newestVer}${list.length > 1 ? ' (Latest)' : ''}`;
      dd.classList.remove('hidden');
    }
    applyUpdaterTargetRelease(list[list.length - 1], st.release.currentVersion);
  } else if (st.state === 'up-to-date' && st.release) {
    $('updater-dot').classList.add('hidden');
    $('updater-rail-label').textContent = 'Up to Date';
    $('updater-version-pill').textContent = `v${st.release.currentVersion}`;
    $('updater-size-pill').classList.add('hidden');
    $('updater-meta-row').classList.remove('hidden');
    $('updater-status-text').textContent = `You are running the latest version of BeamDrop.`;
  } else if (st.state === 'downloaded') {
    $('btn-updater-cancel').classList.add('hidden');
    $('btn-updater-now').classList.remove('hidden');
    $('btn-updater-quit').classList.remove('hidden');
    if (st.sha256Verified) $('updater-verify-pill').classList.remove('hidden');
    $('updater-dot')?.classList.remove('hidden');
    $('updater-rail-label').textContent = 'Ready · Apply on Quit';
    $('btn-open-updater')?.classList.add('update-ready');
    $('updater-status-text').textContent = st.sha256Verified
      ? 'Download complete and SHA-256 verified. Staged quietly for quit.'
      : 'Download complete. Staged quietly for quit.';
  } else if (st.state === 'cancelled') {
    $('btn-updater-cancel').classList.add('hidden');
    $('btn-updater-download').classList.remove('hidden');
    $('updater-progress-wrap').classList.add('hidden');
    $('updater-status-text').textContent = 'Download cancelled.';
  }
});

window.beamdrop.onUpdaterProgress((pr) => {
  $('updater-progress-fill').style.width = `${pr.percent}%`;
  const dlMb = (pr.downloadedBytes / (1024 * 1024)).toFixed(1);
  const totMb = pr.totalBytes ? (pr.totalBytes / (1024 * 1024)).toFixed(1) : '?';
  const mbps = (pr.speedBps / (1024 * 1024)).toFixed(1);
  const remBytes = pr.totalBytes ? Math.max(0, pr.totalBytes - pr.downloadedBytes) : 0;
  const eta = pr.speedBps > 0 && remBytes > 0 ? ` · ${Math.ceil(remBytes / pr.speedBps)}s left` : '';
  $('updater-progress-meta').textContent = `${pr.percent}% · ${dlMb} / ${totMb} MB · ${mbps} MB/s${eta}`;
});

// Keyboard shortcuts, Roving Gallery Navigation, & Ctrl+V Image Clipboard Beam
window.beamdrop.onPeersChanged?.((peers) => renderPeers(peers));

document.addEventListener('paste', async (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const res = await window.beamdrop.pasteImageClipboard?.();
  if (res?.ok) {
    showToast('Clipboard screenshot staged for sharing');
    announceSr('Clipboard screenshot staged for sharing');
  }
});

$('files-container').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const cards = Array.from($('files-container').querySelectorAll('.gallery-card, .list-row'));
  const idx = cards.indexOf(document.activeElement);
  if (idx === -1) return;
  e.preventDefault();
  const next = cards[(idx + (e.key === 'ArrowRight' ? 1 : -1) + cards.length) % cards.length];
  next?.focus();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('media-modal').classList.add('hidden');
    const v = $('pc-video-player');
    v.pause();
    v.removeAttribute('src');
    v.load();
    $('qr-modal').classList.add('hidden');
    $('settings-modal').classList.add('hidden');
    $('help-modal').classList.add('hidden');
    $('updater-modal').classList.add('hidden');
    $('wellbeing-modal').classList.add('hidden');
    $('iface-menu').classList.add('hidden');
  } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    openP4inzPicker('folder');
  } else if (e.ctrlKey && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    openP4inzPicker('files');
  } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    switchView('share');
    $('file-search').focus();
  }
});

// Events
window.beamdrop.onStateChanged?.(renderState);
window.beamdrop.onFilesChanged?.((files) => renderFiles(files));
window.beamdrop.onSessionsChanged?.(renderSessions);
window.beamdrop.onClipboardChanged?.(renderClipboard);
let transferRenderTimer = null;
function scheduleRenderTransfers() {
  if (transferRenderTimer) return;
  transferRenderTimer = setTimeout(() => {
    transferRenderTimer = null;
    renderTransfers();
  }, 120);
}

function showDesktopSpeedReceipt(t) {
  const el = $('desktop-speed-receipt');
  if (!el) return;
  const mbps = t.speedBps ? `${(t.speedBps / (1024 * 1024)).toFixed(1)} MB/s` : 'LAN speed';
  const text = `Beamed ${formatBytes(t.totalSize)} at ${mbps} · 0 bytes touched the cloud`;
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = text;
  const actions = document.createElement('div');
  actions.className = 'btn-row';
  const copyBtn = document.createElement('button');
  copyBtn.className = 'btn btn-primary btn-sm';
  copyBtn.textContent = 'Copy Flex Stats';
  copyBtn.addEventListener('click', () => {
    navigator.clipboard?.writeText(text);
    showToast('Speed receipt copied');
  });
  const hideBtn = document.createElement('button');
  hideBtn.className = 'btn btn-sm';
  hideBtn.textContent = 'Dismiss';
  hideBtn.addEventListener('click', () => el.classList.add('hidden'));
  actions.appendChild(copyBtn);
  actions.appendChild(hideBtn);
  el.appendChild(span);
  el.appendChild(actions);
  el.classList.remove('hidden');
}

window.beamdrop.onTransferUpdate?.((t) => {
  transfers.set(t.id, { ...t, _updatedAt: Date.now() });
  if (transfers.size > 100) {
    const oldest = transfers.keys().next().value;
    if (oldest) transfers.delete(oldest);
  }
  if (t.status === 'completed' && t.totalSize >= 500 * 1024 * 1024) {
    showDesktopSpeedReceipt(t);
  }
  if (t.status !== 'active') {
    clearTimeout(transferRenderTimer);
    transferRenderTimer = null;
    renderTransfers();
  } else {
    scheduleRenderTransfers();
  }
});
window.beamdrop.onAuthChallenge?.((ch) => {
  pendingChallenges.push(ch);
  renderApprovalBanner();
});

function openP4inzPicker(mode = 'files') {
  const modal = $('modal-p4inz-picker');
  if (!modal || !window.beamdrop.pickerPlaces) {
    if (mode === 'files') return window.beamdrop.pickFiles();
    if (mode === 'folder') return window.beamdrop.pickFolder();
    if (mode === 'saveDir') return window.beamdrop.pickSaveDir();
    return window.beamdrop.pickWatchDir();
  }
  const titles = {
    files: 'Add Files (P4inz Picker)',
    folder: 'Add Folder (P4inz Picker)',
    saveDir: 'Choose Save Folder',
    watchDir: 'Choose Auto-Beam Watch Folder'
  };
  $('picker-modal-title').textContent = titles[mode] || 'Select Path';
  modal.classList.remove('hidden');

  let cwd = '';
  let parentDir = null;
  let page = 0;
  const selected = new Set();
  const foldersOnly = mode === 'saveDir' || mode === 'watchDir';

  const updateStatus = () => {
    $('picker-status').textContent = selected.size
      ? `${selected.size} selected`
      : (foldersOnly ? `Current folder: ${cwd}` : 'Select files or double-click folders');
  };

  const renderDir = async (dirPath, nextPage = 0, append = false) => {
    const res = await window.beamdrop.pickerList({
      dir: dirPath || undefined,
      page: nextPage,
      query: $('picker-search-input').value,
      foldersOnly
    });
    cwd = res.cwd;
    parentDir = res.parent;
    page = res.page;
    $('picker-path-input').value = cwd;
    $('btn-picker-more').classList.toggle('hidden', !res.hasMore);
    const list = $('picker-entries');
    if (!append) list.textContent = '';
    for (const item of res.items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `picker-row${selected.has(item.path) ? ' selected' : ''}`;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.isDirectory ? `[DIR] ${item.name}` : item.name;
      btn.appendChild(nameSpan);
      btn.addEventListener('click', () => {
        if (item.isDirectory && mode === 'files') {
          selected.clear();
          renderDir(item.path, 0, false);
          return;
        }
        if (selected.has(item.path)) selected.delete(item.path);
        else {
          if (foldersOnly) selected.clear();
          selected.add(item.path);
        }
        btn.classList.toggle('selected', selected.has(item.path));
        updateStatus();
      });
      btn.addEventListener('dblclick', () => {
        if (item.isDirectory) {
          selected.clear();
          renderDir(item.path, 0, false);
        }
      });
      list.appendChild(btn);
    }
    updateStatus();
  };

  window.beamdrop.pickerPlaces().then((places) => {
    const side = $('picker-places');
    side.textContent = '';
    for (const p of places) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'picker-row';
      b.textContent = p.label;
      b.addEventListener('click', () => { selected.clear(); renderDir(p.path, 0, false); });
      side.appendChild(b);
    }
    renderDir(places[0]?.path, 0, false);
  });

  const close = () => modal.classList.add('hidden');
  $('btn-picker-close').onclick = close;
  $('btn-picker-cancel').onclick = close;
  $('btn-picker-up').onclick = () => { if (parentDir) { selected.clear(); renderDir(parentDir, 0, false); } };
  $('btn-picker-more').onclick = () => renderDir(cwd, page + 1, true);
  $('picker-search-input').oninput = () => renderDir(cwd, 0, false);
  $('picker-path-input').onkeydown = (e) => {
    if (e.key === 'Enter') { selected.clear(); renderDir($('picker-path-input').value, 0, false); }
  };
  $('btn-picker-mkdir').onclick = async () => {
    const name = $('picker-search-input').value.trim() || `Beam_${Date.now()}`;
    await window.beamdrop.pickerMkdir(cwd, name);
    $('picker-search-input').value = '';
    renderDir(cwd, 0, false);
  };
  $('btn-picker-confirm').onclick = async () => {
    const picks = Array.from(selected);
    close();
    if (mode === 'saveDir') {
      await window.beamdrop.setSaveDirPath(picks[0] || cwd);
    } else if (mode === 'watchDir') {
      const dir = await window.beamdrop.setWatchDirPath(picks[0] || cwd);
      $('watch-dir-label').textContent = dir || 'Off';
    } else if (picks.length > 0) {
      await window.beamdrop.addPaths(picks);
    }
  };
}

// Init
window.beamdrop.getState().then(renderState);


// P4INZ_RULES: Custom Dropdowns & Custom Non-OS Hover Tooltips
function syncCustomSelect(ddId, inputId, val) {
  const input = $(inputId);
  const dd = $(ddId);
  if (!input || !dd) return;
  input.value = String(val);
  const label = dd.querySelector('.dd-label');
  dd.querySelectorAll('.custom-select-opt').forEach((opt) => {
    const active = opt.dataset.val === String(val);
    opt.classList.toggle('active', active);
    if (active && label) label.textContent = opt.textContent;
  });
}

[
  ['dd-locale', 'set-locale'],
  ['dd-share-expiry', 'set-share-expiry'],
  ['dd-duplicate-policy', 'set-duplicate-policy'],
  ['dd-speed-limit', 'set-speed-limit'],
  ['dd-max-downloads', 'set-max-downloads']
].forEach(([ddId, inputId]) => {
  const dd = $(ddId);
  if (!dd) return;
  const trigger = dd.querySelector('.custom-select-trigger');
  const menu = dd.querySelector('.custom-select-menu');
  trigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.custom-select-menu').forEach((m) => {
      if (m !== menu) m.classList.add('hidden');
    });
    menu?.classList.toggle('hidden');
  });
  dd.querySelectorAll('.custom-select-opt').forEach((opt) => {
    opt.addEventListener('click', () => {
      syncCustomSelect(ddId, inputId, opt.dataset.val);
      menu?.classList.add('hidden');
    });
  });
  document.addEventListener('click', () => menu?.classList.add('hidden'));
});

(function initHeaderLocaleDropdown() {
  const dd = $('dd-header-locale');
  if (!dd) return;
  const trigger = dd.querySelector('.custom-select-trigger');
  const menu = dd.querySelector('.custom-select-menu');
  trigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.custom-select-menu').forEach((m) => {
      if (m !== menu) m.classList.add('hidden');
    });
    menu?.classList.toggle('hidden');
  });
  dd.querySelectorAll('.custom-select-opt').forEach((opt) => {
    opt.addEventListener('click', async () => {
      const val = opt.dataset.val || 'en';
      menu?.classList.add('hidden');
      await window.beamdrop.updateSettings({ locale: val });
    });
  });
  document.addEventListener('click', () => menu?.classList.add('hidden'));
})();

window.addEventListener('error', (ev) => {
  window.beamdrop?.logClientError?.({ message: ev.message, source: `${ev.filename || 'ui'}:${ev.lineno || 0}` });
});
window.addEventListener('unhandledrejection', (ev) => {
  window.beamdrop?.logClientError?.({ message: String(ev.reason?.message || ev.reason || 'Unhandled promise rejection'), source: 'promise' });
});

(function initCustomTooltips() {
  const tip = document.createElement('div');
  tip.className = 'bd-tooltip';
  document.body.appendChild(tip);

  const upgradeTitles = () => {
    document.querySelectorAll('[title]').forEach((el) => {
      const t = el.getAttribute('title');
      if (t) {
        el.setAttribute('data-tip', t);
        el.removeAttribute('title');
      }
    });
  };
  upgradeTitles();
  new MutationObserver(upgradeTitles).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });

  document.addEventListener('mouseover', (e) => {
    const target = e.target.closest?.('[data-tip]');
    if (!target) return;
    const text = target.getAttribute('data-tip');
    if (!text) return;
    tip.textContent = text;
    const rect = target.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 200, rect.left))}px`;
    tip.style.top = `${rect.bottom + 6}px`;
    tip.classList.add('show');
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target.closest?.('[data-tip]')) tip.classList.remove('show');
  });
})();
