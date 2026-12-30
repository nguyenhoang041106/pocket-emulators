import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBTransaction } from 'fake-indexeddb';
import { createStore } from '../src/app/store.js';

const bytes = (...values) => new Uint8Array(values);

test('what is put in one visit is there in the next', async () => {
  const browser = new IDBFactory();
  const store = createStore(() => browser);
  assert.equal(await store.get('a'), null);
  await store.put('a', { bytes: bytes(1, 2), when: 5 });
  assert.equal(store.lasting, true);
  const later = createStore(() => browser);
  assert.deepEqual(await later.get('a'), { bytes: bytes(1, 2), when: 5 });
  assert.equal(await later.get('b'), null);
  assert.equal(later.lasting, true, 'reading alone shows that it works');
});

test('what is taken away is gone', async () => {
  const browser = new IDBFactory();
  const store = createStore(() => browser);
  await store.put('a', { when: 1 });
  await store.remove('a');
  assert.equal(await store.get('a'), null);
  assert.equal(await createStore(() => browser).get('a'), null);
});

test('later changes to the bytes do not reach what is kept', async () => {
  for (const place of [() => new IDBFactory(), () => { throw new Error('forbidden'); }]) {
    const store = createStore(place), own = bytes(1);
    const done = store.put('a', { bytes: own });
    own[0] = 9;
    await done;
    assert.deepEqual((await store.get('a')).bytes, bytes(1));
  }
});

const refused = {
  'forbids it': () => { throw new Error('forbidden'); },
  'has no such thing': () => undefined,
  'fails to open it': () => ({ open() { const request = {}; setTimeout(() => request.onerror?.({ preventDefault() {} })); return request; } }),
};
for (const [how, browser] of Object.entries(refused)) {
  test(`a browser that ${how}: everything still works until the page is closed`, async () => {
    const store = createStore(browser);
    assert.equal(await store.get('a'), null);
    assert.equal(store.lasting, false);
    await store.put('a', { when: 1 });
    assert.deepEqual(await store.get('a'), { when: 1 });
    await store.remove('a');
    assert.equal(await store.get('a'), null);
  });
}

test('when there is no room, it says so, keeps the new one for this visit, and recovers', async (t) => {
  const browser = new IDBFactory(), store = createStore(() => browser);
  await store.put('a', { when: 1 });
  // A browser that has no room undoes the whole write when it is closed.
  const full = t.mock.method(IDBTransaction.prototype, 'commit', function () { this.abort(); });
  await store.put('a', { when: 2 });
  assert.equal(store.lasting, false);
  assert.deepEqual(await store.get('a'), { when: 2 });
  full.mock.restore();
  await store.put('a', { when: 3 });
  assert.equal(store.lasting, true);
  assert.deepEqual(await createStore(() => browser).get('a'), { when: 3 });
});

test('a write is closed at once, so it is kept even if the page is closed right after', async (t) => {
  const browser = new IDBFactory(), store = createStore(() => browser);
  await store.get('a');
  const { commit } = IDBTransaction.prototype, closed = [];
  t.after(() => { IDBTransaction.prototype.commit = commit; });
  IDBTransaction.prototype.commit = function () { closed.push(this.mode); commit.call(this); };
  await store.put('a', { when: 1 });
  await store.get('a');
  await store.remove('a');
  assert.deepEqual(closed, ['readwrite', 'readwrite']);
  // An older browser closes it by itself, a little later.
  IDBTransaction.prototype.commit = undefined;
  await store.put('a', { when: 2 });
  assert.equal(store.lasting, true);
  assert.deepEqual(await createStore(() => browser).get('a'), { when: 2 });
});
