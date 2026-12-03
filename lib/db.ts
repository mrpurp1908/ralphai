export type Msg = { id: string; role: 'user' | 'assistant'; content: string; ts: number; images?: string[]; ocr?: string };
export type Chat = { id: string; title: string; messages: Msg[]; updated: number };
const open = (): Promise<IDBDatabase> => new Promise((res, rej) => {
  const r = indexedDB.open('ai-ni-ralph', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('chats', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<any> => {
  const db = await open();
  return new Promise((res, rej) => {
    const q = fn(db.transaction('chats', mode).objectStore('chats'));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
};
export const listChats = async (): Promise<Chat[]> =>
  ((await tx('readonly', (s) => s.getAll())) as Chat[]).sort((a, b) => b.updated - a.updated);
export const saveChat = (c: Chat) => tx('readwrite', (s) => s.put(c));
export const removeChat = (id: string) => tx('readwrite', (s) => s.delete(id));
export const clearChats = () => tx('readwrite', (s) => s.clear());
