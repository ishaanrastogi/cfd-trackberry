/**
 * What firestore.rules lets people do, tried against the local emulators as strangers, members and the owner.
 * Loads the real rules file with the owner set to "owner".
 */
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, inMemoryPersistence, initializeAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';

const PROJECT = 'demo-trackberry';
const AUTH = 'http://127.0.0.1:9099', STORE = 'http://127.0.0.1:8080';
const admin = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .then(async (r) => { if (!r.ok) throw new Error(`${url}: ${await r.text()}`); });

let n = 0;
async function as(uid: string | null): Promise<Firestore> {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT }, `app${n++}`);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  if (uid) {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    connectAuthEmulator(auth, AUTH, { disableWarnings: true });
    await signInWithEmailAndPassword(auth, `${uid}@example.com`, 'password1');
  }
  return db;
}
const denied = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 'permission-denied' });

function join(db: Firestore, uid: string, username: string, invite: string | null, opts: { skipInviteUse?: boolean; nameUid?: string } = {}) {
  const b = writeBatch(db);
  b.set(doc(db, 'usernames', username.toLowerCase()), { uid: opts.nameUid ?? uid });
  b.set(doc(db, 'users', uid), { username, cars: [], joinedAt: 1, ...(invite ? { invite } : {}) });
  if (invite && !opts.skipInviteUse) b.update(doc(db, 'invites', invite), { usedBy: uid });
  return b.commit();
}
const car = { id: 'car1', make: 'BMW', model: 'M340i', build: 'stage1', bhp: 450 };
const result = (uid: string, username: string, over: Record<string, unknown> = {}) =>
  ({ uid, username, board: 'test-0-100', timeS: 4.21, at: 1, quality: 'good', uncertaintyS: 0.05, slopePct: 0.2, car, closedVenue: true, sharedAt: 2, ...over });
const rid = (uid: string, board = 'test-0-100') => `${uid}_${board}_car1_stage1`;

const CODE = 'ABCDE23456', CODE2 = 'BCDEF23456';
let owner: Firestore, ann: Firestore, bob: Firestore, stranger: Firestore, anon: Firestore;

beforeAll(async () => {
  const content = readFileSync('firestore.rules', 'utf8').replace(/uid\(\) == '\w+'/, "uid() == 'owner'");
  await admin(`${STORE}/emulator/v1/projects/${PROJECT}:securityRules`, 'PUT', { rules: { files: [{ name: 'firestore.rules', content }] } });
  await admin(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, 'DELETE');
  for (const id of ['owner', 'ann', 'bob', 'stranger']) await admin(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, 'POST', { localId: id, email: `${id}@example.com`, password: 'password1' });
  [owner, ann, bob, stranger, anon] = await Promise.all(['owner', 'ann', 'bob', 'stranger', null].map(as));
});
beforeEach(async () => {
  await admin(`${STORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, 'DELETE');
  await join(owner, 'owner', 'Boss', null);
  for (const c of [CODE, CODE2]) await setDoc(doc(owner, 'invites', c), { createdAt: 1, usedBy: null });
  await join(ann, 'ann', 'Ann_1', CODE);
});

describe('joining', () => {
  it('needs a real, unused invite that is used up in the same step', async () => {
    await denied(join(stranger, 'stranger', 'Sly', null));
    await denied(join(stranger, 'stranger', 'Sly', 'ZZZZZ99999'));
    await denied(join(stranger, 'stranger', 'Sly', CODE));
    await denied(join(stranger, 'stranger', 'Sly', CODE2, { skipInviteUse: true }));
    await join(bob, 'bob', 'Bob', CODE2);
    expect((await getDoc(doc(owner, 'invites', CODE2))).data()!.usedBy).toBe('bob');
  });
  it('keeps usernames unique, whatever the capitals, and well formed', async () => {
    await denied(join(bob, 'bob', 'ANN_1', CODE2));
    await denied(join(bob, 'bob', 'Bob', CODE2, { nameUid: 'ann' }));
    await denied(join(bob, 'bob', 'no spaces!', CODE2));
  });
  it("can't use up an invite without joining, or make or list invites", async () => {
    await denied(updateDoc(doc(stranger, 'invites', CODE2), { usedBy: 'stranger' }));
    await denied(updateDoc(doc(ann, 'invites', CODE2), { usedBy: 'ann' }));
    await denied(setDoc(doc(ann, 'invites', 'CCCCC22222'), { createdAt: 1, usedBy: null }));
    await denied(getDocs(collection(ann, 'invites')));
    expect((await getDocs(collection(owner, 'invites'))).size).toBe(2);
  });
  it('a removed member loses access and cannot reuse the old invite', async () => {
    const b = writeBatch(owner);
    b.delete(doc(owner, 'users', 'ann')); b.delete(doc(owner, 'usernames', 'ann_1'));
    await b.commit();
    await denied(getDocs(collection(ann, 'results')));
    await denied(join(ann, 'ann', 'Ann_1', CODE));
  });
});

describe('usernames', () => {
  it('stay reserved while the person is in the crew, and go when they leave', async () => {
    await denied(deleteDoc(doc(ann, 'usernames', 'ann_1')));
    await denied(deleteDoc(doc(owner, 'usernames', 'ann_1')));
    const b = writeBatch(ann);
    b.delete(doc(ann, 'photos', 'ann')); b.delete(doc(ann, 'usernames', 'ann_1')); b.delete(doc(ann, 'users', 'ann'));
    await b.commit();
    await join(bob, 'bob', 'Ann_1', CODE2);
  });
});

describe('reading', () => {
  it('is for members only', async () => {
    for (const db of [stranger, anon]) for (const c of ['users', 'results', 'tracks', 'invites', 'usernames']) await denied(getDocs(collection(db, c)));
    await denied(getDoc(doc(stranger, 'users', 'ann')));
    await denied(getDoc(doc(anon, 'invites', CODE2)));
    expect((await getDocs(collection(ann, 'users'))).size).toBe(2);
    await getDocs(collection(ann, 'results'));
  });
});

describe('profiles', () => {
  it('only the cars can change, only by their owner, and only sensibly', async () => {
    await updateDoc(doc(ann, 'users', 'ann'), { cars: [car] });
    for (const build of ['stage1plus', 'stage1half', 'stage4plus']) await updateDoc(doc(ann, 'users', 'ann'), { cars: [{ ...car, build }] });
    await denied(updateDoc(doc(ann, 'users', 'ann'), { username: 'Boss' }));
    await denied(updateDoc(doc(ann, 'users', 'owner'), { cars: [car] }));
    await denied(updateDoc(doc(ann, 'users', 'ann'), { cars: [{ ...car, build: 'stage9' }] }));
    await denied(updateDoc(doc(ann, 'users', 'ann'), { cars: [{ ...car, plate: 'XY 12' }] }));
    await denied(updateDoc(doc(ann, 'users', 'ann'), { cars: Array(6).fill(car) }));
    await denied(deleteDoc(doc(ann, 'users', 'owner')));
  });
});

describe('results', () => {
  it('members share, update and remove their own', async () => {
    await setDoc(doc(ann, 'results', rid('ann')), result('ann', 'Ann_1'));
    await setDoc(doc(ann, 'results', rid('ann')), result('ann', 'Ann_1', { timeS: 4.1, slopePct: null, uncertaintyS: null }));
    await deleteDoc(doc(ann, 'results', rid('ann')));
  });
  it('refuses made-up people, boards, venues and shapes', async () => {
    const put = (over: Record<string, unknown>, id = rid('ann')) => setDoc(doc(ann, 'results', id), result('ann', 'Ann_1', over));
    await denied(put({ username: 'Boss' }));
    await denied(put({ uid: 'owner' }));
    await denied(put({ uid: 'owner', username: 'Boss' }, rid('owner')));
    await denied(put({ closedVenue: false }));
    await denied(put({ quality: 'poor' }));
    await denied(put({ slopePct: -3 }));
    await denied(put({ timeS: -1 }));
    await denied(put({ timeS: 0.8 }));
    await denied(put({ at: 1.5 }));
    await denied(put({ lat: 1, lon: 2 }));
    await denied(put({ board: 'test-street' }, rid('ann', 'test-street')));
    await denied(put({ board: 'track-nope' }, rid('ann', 'track-nope')));
    await denied(put({}, 'ann_second-copy'));
    await denied(setDoc(doc(stranger, 'results', rid('stranger')), result('stranger', 'Sly')));
  });
  it("others can't change or delete one, the owner can delete", async () => {
    await setDoc(doc(ann, 'results', rid('ann')), result('ann', 'Ann_1'));
    await join(bob, 'bob', 'Bob', CODE2);
    await denied(deleteDoc(doc(bob, 'results', rid('ann'))));
    await denied(updateDoc(doc(bob, 'results', rid('ann')), { timeS: 99 }));
    await denied(updateDoc(doc(owner, 'results', rid('ann')), { timeS: 99 }));
    await deleteDoc(doc(owner, 'results', rid('ann')));
  });
  it('track boards exist only for tracks the owner approved', async () => {
    await denied(setDoc(doc(ann, 'tracks', 'T1'), { name: 'Mine' }));
    await setDoc(doc(owner, 'tracks', 'T1'), { name: 'Circuit' });
    await setDoc(doc(ann, 'results', rid('ann', 'track-T1')), result('ann', 'Ann_1', { board: 'track-T1', timeS: 92.4 }));
  });
});

describe('profile pictures', () => {
  const jpeg = `data:image/jpeg;base64,${'Ab+/'.repeat(10_000)}==`;
  it('are small JPEGs, set only by their own member and seen only by members', async () => {
    const put = (db: Firestore, id: string, d: unknown) => setDoc(doc(db, 'photos', id), d as object);
    await put(ann, 'ann', { jpeg });
    expect((await getDocs(collection(owner, 'photos'))).size).toBe(1);
    await denied(getDocs(collection(stranger, 'photos')));
    await denied(getDoc(doc(anon, 'photos', 'ann')));
    await denied(put(stranger, 'stranger', { jpeg }));
    await denied(put(ann, 'owner', { jpeg }));
    await denied(put(owner, 'ann', { jpeg }));
    await denied(put(ann, 'ann', { jpeg: `data:image/jpeg;base64,${'A'.repeat(60_000)}` }));
    await denied(put(ann, 'ann', { jpeg: 'https://example.com/me.jpg' }));
    await denied(put(ann, 'ann', { jpeg: 'data:image/svg+xml;base64,AAAA' }));
    await denied(put(ann, 'ann', { jpeg, note: 'x' }));
  });
  it('can be removed by that member or the owner, also when there is none', async () => {
    await setDoc(doc(ann, 'photos', 'ann'), { jpeg });
    await denied(deleteDoc(doc(stranger, 'photos', 'ann')));
    await deleteDoc(doc(owner, 'photos', 'ann'));
    await deleteDoc(doc(ann, 'photos', 'ann'));
  });
});

it('nothing else can be written', async () => {
  await denied(setDoc(doc(owner, 'other', 'x'), { a: 1 }));
  await deleteApp(owner.app);
});
