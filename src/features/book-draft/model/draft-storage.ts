import type { DraftRecord } from './draft-model';
export interface DraftStorage {
    read(key: string): Promise<unknown>;
    write(key: string, value: DraftRecord): Promise<void>;
    remove(key: string): Promise<void>;
    /** Synchronous best-effort write for pagehide/unload when IndexedDB is already open. */
    writeImmediate?(key: string, value: DraftRecord): boolean;
    /** Synchronous best-effort remove for pagehide/unload when IndexedDB is already open. */
    removeImmediate?(key: string): boolean;
}
let connection: Promise<IDBDatabase> | undefined;
let cachedDb: IDBDatabase | undefined;
function open() {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('bookaria-studio-drafts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('books');
        request.onerror = () => {
            connection = undefined;
            cachedDb = undefined;
            reject(request.error);
        };
        request.onblocked = () => {
            connection = undefined;
            cachedDb = undefined;
            reject(new Error('Kho bản nháp đang bận.'));
        };
        request.onsuccess = () => {
            const db = request.result;
            cachedDb = db;
            db.onversionchange = () => {
                db.close();
                connection = undefined;
                if (cachedDb === db) cachedDb = undefined;
            };
            db.onclose = () => {
                if (cachedDb === db) cachedDb = undefined;
                connection = undefined;
            };
            resolve(db);
        };
    });
    return connection;
}
async function transaction<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('books', mode),
            request = action(tx.objectStore('books'));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}
export const draftStorage: DraftStorage = {
    read: (key) => transaction('readonly', (store) => store.get(key)),
    async write(key, value) {
        await transaction('readwrite', (store) => store.put(value, key));
    },
    async remove(key) {
        await transaction('readwrite', (store) => store.delete(key));
    },
    writeImmediate(key, value) {
        if (!cachedDb) return false;
        try {
            const tx = cachedDb.transaction('books', 'readwrite');
            tx.objectStore('books').put(value, key);
            return true;
        } catch {
            return false;
        }
    },
    removeImmediate(key) {
        if (!cachedDb) return false;
        try {
            const tx = cachedDb.transaction('books', 'readwrite');
            tx.objectStore('books').delete(key);
            return true;
        } catch {
            return false;
        }
    },
};
