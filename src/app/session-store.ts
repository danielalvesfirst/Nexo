import { store, syncService } from '../lib/app.ts';
import { getUser, guessDeviceName, login, logout } from '../services/session.ts';
import type { SessionUser } from '../services/session.ts';

export interface SessionState {
  ready: boolean;
  user: SessionUser | null;
}

let state: SessionState = { ready: false, user: null };
const listeners = new Set<() => void>();
const set = (next: SessionState) => {
  state = next;
  listeners.forEach((l) => l());
};

export const subscribeSession = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getSessionState = () => state;

/** Pede ao navegador para não apagar os dados locais por falta de espaço. */
const protectStorage = () => void navigator.storage?.persist?.();

export async function loadSession(): Promise<void> {
  const user = await getUser(store);
  set({ ready: true, user });
  if (user) {
    syncService.start();
    protectStorage();
  }
}

export async function signIn(email: string, password: string): Promise<void> {
  const user = await login(store, email, password, guessDeviceName(navigator.userAgent));
  set({ ready: true, user });
  syncService.start();
  protectStorage();
}

/** Encerra a sessão. Os dados continuam neste aparelho. */
export async function signOut(): Promise<void> {
  syncService.stop();
  await logout(store);
  set({ ready: true, user: null });
}
