// BeamDrop Service Worker — Strictly network-only on /api/* & /ws; queues Android Share Target files safely until auth completes.
const DB_NAME = 'beamdrop-share-queue';
const STORE_NAME = 'pendingShares';

function openQueueDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueueShare(payload) {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).add(payload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Handle Android Web Share Target POST -> queue in origin IDB, redirect to /?shared=1
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const files = formData.getAll('files').filter((f) => f && typeof f.arrayBuffer === 'function' && f.size >= 0);
          const sharedText = [formData.get('title'), formData.get('text'), formData.get('url')]
            .filter((v) => typeof v === 'string' && v.trim())
            .join('\n')
            .trim();
          if (files.length > 0 || sharedText) {
            await enqueueShare({ files, text: sharedText, createdAt: Date.now() });
          }
        } catch {
          // ignore malformed share payload
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
    return;
  }

  // Strictly bypass cache for authenticated API & WebSocket traffic
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') {
    event.respondWith(fetch(event.request));
  }
});
