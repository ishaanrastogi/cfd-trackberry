/** Talks to Firebase: sign-in, profiles, invites, approved tracks and shared results. See firestore.rules. */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  EmailAuthProvider, browserLocalPersistence, connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, reauthenticateWithCredential,
  sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type Auth, type User,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, initializeFirestore, onSnapshot,
  persistentLocalCache, persistentMultipleTabManager, query, setDoc, terminate, updateDoc, where, writeBatch,
  type DocumentData, type Firestore, type Query,
} from 'firebase/firestore';
import { CREW } from './config';
import { cleanInvite, newInviteCode, resultId, usernameProblem, type CrewCar, type CrewMember, type CrewProfile, type CrewResult, type CrewTrack } from '../utils/crew';

let services: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;
function fb() {
  if (!CREW) throw new Error('Crew accounts are not set up');
  if (services) return services;
  const app = initializeApp(CREW.firebase);
  // Not getAuth(): that also loads Google's pop-up sign-in scripts, which this app doesn't use.
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  // Rankings and unsent results are kept on the phone, so the tab works without signal.
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (CREW.emulator) {
    connectAuthEmulator(auth, `http://${CREW.emulator}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, CREW.emulator, 8080);
  }
  services = { app, auth, db };
  return services;
}

/** An error whose message can be shown as it is. */
export class CrewError extends Error {}

const AUTH_MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/invalid-email': "That email address doesn't look right.",
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Choose a longer password (at least 8 characters).',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/user-disabled': 'This account has been turned off.',
};
export function crewMessage(e: unknown): string {
  if (e instanceof CrewError) return e.message;
  const code = (e as { code?: string })?.code ?? '';
  if (AUTH_MESSAGES[code]) return AUTH_MESSAGES[code];
  if (code === 'unavailable') return AUTH_MESSAGES['auth/network-request-failed'];
  if (code === 'permission-denied') return "The crew's settings didn't allow that. Ask the crew owner.";
  return 'Something went wrong. Try again in a moment.';
}

export const watchUser = (cb: (u: User | null) => void) => onAuthStateChanged(fb().auth, cb);

/** `profile` is null when there is none. `sure` is false until the server has confirmed it (saved copy, or a write still on its way). */
export function watchProfile(uid: string, cb: (profile: CrewProfile | null, sure: boolean) => void, onError: (e: Error) => void) {
  return onSnapshot(doc(fb().db, 'users', uid), { includeMetadataChanges: true },
    (s) => cb((s.data() as CrewProfile | undefined) ?? null, !s.metadata.fromCache && !s.metadata.hasPendingWrites), onError);
}

export async function signIn(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(fb().auth, email.trim(), password);
}
export async function createLogin(email: string, password: string): Promise<void> {
  if (password.length < 8) throw new CrewError(AUTH_MESSAGES['auth/weak-password']);
  await createUserWithEmailAndPassword(fb().auth, email.trim(), password);
}
export async function sendReset(email: string): Promise<void> {
  if (!email.trim()) throw new CrewError('Enter your email first.');
  try { await sendPasswordResetEmail(fb().auth, email.trim()); } catch (e) {
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e; // don't reveal who has an account
  }
}

/** Turns a login into a crew member. The profile, the username and the used invite are saved together or not at all. */
export async function joinCrew(username: string, inviteRaw: string): Promise<void> {
  const { auth, db } = fb();
  const uid = auth.currentUser?.uid;
  if (!uid) throw new CrewError('Sign in first.');
  const problem = usernameProblem(username);
  if (problem) throw new CrewError(problem);
  const isOwner = uid === CREW!.ownerUid;
  const invite = cleanInvite(inviteRaw);
  if (!isOwner) {
    if (invite.length !== 10) throw new CrewError('Check the invite code. It has 10 letters and numbers.');
    const inv = await getDoc(doc(db, 'invites', invite));
    if (!inv.exists()) throw new CrewError("That invite code isn't valid. Ask the crew owner for a new one.");
    if (inv.data().usedBy) throw new CrewError('That invite code has already been used. Ask the crew owner for a new one.');
  }
  const nameRef = doc(db, 'usernames', username.toLowerCase());
  if ((await getDoc(nameRef)).exists()) throw new CrewError('That username is taken. Try another one.');
  const batch = writeBatch(db);
  batch.set(nameRef, { uid });
  batch.set(doc(db, 'users', uid), { username, cars: [], joinedAt: Date.now(), ...(isOwner ? {} : { invite }) });
  if (!isOwner) batch.update(doc(db, 'invites', invite), { usedBy: uid });
  await batch.commit();
}

/** Signs out and removes the crew's data from this phone. Trips, runs and laps are not touched. */
export async function leavePhone(): Promise<void> {
  const { auth, db } = fb();
  await signOut(auth);
  await terminate(db);
  await clearIndexedDbPersistence(db).catch(() => undefined); // another tab still has it open
  window.location.reload();
}

async function removeCrewData(uid: string, username: string) {
  const { db } = fb();
  const results = await getDocs(query(collection(db, 'results'), where('uid', '==', uid)));
  // Batches hold 500 writes.
  for (let i = 0; i < results.docs.length; i += 400) {
    const b = writeBatch(db);
    results.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  const last = writeBatch(db);
  last.delete(doc(db, 'photos', uid));
  last.delete(doc(db, 'usernames', username.toLowerCase()));
  last.delete(doc(db, 'users', uid));
  await last.commit();
}
export async function deleteMyAccount(password: string, username: string): Promise<void> {
  const user = fb().auth.currentUser;
  if (!user?.email) throw new CrewError('Sign in first.');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  await removeCrewData(user.uid, username);
  await deleteUser(user);
  await leavePhone();
}
/** Owner only: the person loses access straight away. Their login stays in Firebase but opens nothing. */
export const removeMember = (m: CrewMember) => removeCrewData(m.uid, m.username);

export const saveCars = (uid: string, cars: CrewCar[]) => updateDoc(doc(fb().db, 'users', uid), { cars });

// Pictures are small enough for the database: Firebase's file storage needs a paid plan. They have their own
// documents, so profiles stay light.
export const savePhoto = (uid: string, jpeg: string) => setDoc(doc(fb().db, 'photos', uid), { jpeg });
export const removePhoto = (uid: string) => deleteDoc(doc(fb().db, 'photos', uid));

export async function createInvite(): Promise<string> {
  const code = newInviteCode();
  await setDoc(doc(fb().db, 'invites', code), { createdAt: Date.now(), usedBy: null });
  return code;
}
export const cancelInvite = (code: string) => deleteDoc(doc(fb().db, 'invites', code));

export interface Live<T> { rows: T[]; /** From this phone's saved copy, not checked with the server yet. */ saved: boolean }
function live<T>(q: Query<DocumentData>, map: (id: string, d: DocumentData, pending: boolean) => T, cb: (v: Live<T>) => void, onError: (e: Error) => void) {
  return onSnapshot(q, { includeMetadataChanges: true },
    (s) => cb({ rows: s.docs.map((d) => map(d.id, d.data(), d.metadata.hasPendingWrites)), saved: s.metadata.fromCache }), onError);
}
export type LiveResult = CrewResult & { pending: boolean };
const toResult = (_id: string, d: DocumentData, pending: boolean) => ({ ...(d as CrewResult), pending });

export const watchBoard = (board: string, cb: (v: Live<LiveResult>) => void, err: (e: Error) => void) =>
  live(query(collection(fb().db, 'results'), where('board', '==', board)), toResult, cb, err);
export const watchResultsOf = (uid: string, cb: (v: Live<LiveResult>) => void, err: (e: Error) => void) =>
  live(query(collection(fb().db, 'results'), where('uid', '==', uid)), toResult, cb, err);
export const watchMembers = (cb: (v: Live<CrewMember>) => void, err: (e: Error) => void) =>
  live(collection(fb().db, 'users'), (uid, d) => ({ ...(d as CrewProfile), uid }), cb, err);
export const watchPhotos = (cb: (v: Live<{ uid: string; jpeg: string }>) => void, err: (e: Error) => void) =>
  live(collection(fb().db, 'photos'), (uid, d) => ({ uid, jpeg: String(d.jpeg) }), cb, err);
export const watchTracks = (cb: (v: Live<CrewTrack>) => void, err: (e: Error) => void) =>
  live(collection(fb().db, 'tracks'), (id, d) => ({ ...(d as Omit<CrewTrack, 'id'>), id }), cb, err);
export interface Invite { code: string; createdAt: number; usedBy: string | null }
export const watchInvites = (cb: (v: Live<Invite>) => void, err: (e: Error) => void) =>
  live(collection(fb().db, 'invites'), (code, d) => ({ ...(d as Omit<Invite, 'code'>), code }), cb, err);

// Without signal these are queued on the phone and never settle until it is back, so callers don't wait for them.
/** `replaces` are older entries of the same run under another car, removed in the same step. */
export function shareResult(r: CrewResult, replaces: CrewResult[] = []): Promise<void> {
  const { db } = fb();
  const b = writeBatch(db);
  replaces.forEach((x) => b.delete(doc(db, 'results', resultId(x))));
  b.set(doc(db, 'results', resultId(r)), r);
  return b.commit();
}
export const unshareResult = (r: CrewResult) => deleteDoc(doc(fb().db, 'results', resultId(r)));
export function approveTrack(t: Omit<CrewTrack, 'id'>): Promise<void> {
  // Firestore's own ids are letters and digits only, which the rules rely on.
  // Firestore refuses undefined, which optional fields such as anyDirection can be.
  return setDoc(doc(collection(fb().db, 'tracks')), JSON.parse(JSON.stringify(t)) as typeof t);
}
export async function removeTrack(id: string): Promise<void> {
  const { db } = fb();
  const results = await getDocs(query(collection(db, 'results'), where('board', '==', `track-${id}`)));
  const b = writeBatch(db);
  results.docs.slice(0, 490).forEach((d) => b.delete(d.ref));
  b.delete(doc(db, 'tracks', id));
  await b.commit();
}
