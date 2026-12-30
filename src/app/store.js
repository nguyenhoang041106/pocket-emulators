// Keeps what is saved in the browser, from one visit to the next.

const NAME = 'pocket-emulators', PART = 'kept';

const answer = (request) => new Promise((done, failed) => {
  request.onsuccess = () => done(request.result);
  request.onerror = () => failed(request.error);
});

/**
 * `browser` gives the indexedDB of the page. If that is missing, forbidden or
 * full, everything is kept until the page is closed, and `lasting` tells so.
 */
export function createStore(browser) {
  const here = new Map(); // what the browser did not take; null for what it did not delete
  let database = null, lasting = true;

  function open() {
    const request = browser().open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PART);
    return answer(request);
  }
  /** Reads or writes; a write counts only when the browser has finished it. */
  async function use(mode, action) {
    try {
      database ??= await open();
      const transaction = database.transaction(PART, mode);
      const finished = new Promise((done, failed) => { transaction.oncomplete = done; transaction.onabort = failed; });
      const asked = answer(action(transaction.objectStore(PART)));
      if (mode === 'readwrite') transaction.commit?.(); // at once, or it is lost when the page is closed right now
      const [result] = await Promise.all([asked, finished]);
      return { result };
    } catch {
      database = null; // to be opened again next time
      lasting = false;
      return null;
    }
  }
  async function change(key, value, action) {
    here.set(key, value);
    if (!await use('readwrite', action) || here.get(key) !== value) return;
    here.delete(key);
    lasting = here.size === 0;
  }
  return {
    get lasting() { return lasting; },
    async get(key) {
      if (here.has(key)) return here.get(key);
      return (await use('readonly', (part) => part.get(key)))?.result ?? null;
    },
    /** The value is copied at once. */
    put(key, value) {
      const copy = structuredClone(value);
      return change(key, copy, (part) => part.put(copy, key));
    },
    remove: (key) => change(key, null, (part) => part.delete(key)),
  };
}
