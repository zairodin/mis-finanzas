// Envoltura mínima de IndexedDB. Todo se guarda localmente en el dispositivo.
const DB_NAME = 'mis-finanzas';
const DB_VERSION = 2;
export const STORES = ['cards', 'installments', 'products', 'services', 'goals', 'gustos', 'kv', 'images'];

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) {
          db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const getAll = (store) => tx(store, 'readonly', (s) => wrap(s.getAll()));
export const get = (store, id) => tx(store, 'readonly', (s) => wrap(s.get(id)));
export const put = (store, obj) => tx(store, 'readwrite', (s) => { s.put(obj); });
export const del = (store, id) => tx(store, 'readwrite', (s) => { s.delete(id); });
export const clear = (store) => tx(store, 'readwrite', (s) => { s.clear(); });
export const putMany = (store, arr) => tx(store, 'readwrite', (s) => { arr.forEach((o) => s.put(o)); });
