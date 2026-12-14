import { useSyncExternalStore } from 'react';
import { syncService } from '../lib/app.ts';
import { getToasts, subscribeToasts } from '../lib/toast.ts';
import { getThemePreference, subscribeTheme } from '../lib/theme.ts';
import { getSessionState, subscribeSession } from './session-store.ts';

export const useSyncStatus = () => useSyncExternalStore(syncService.subscribe, syncService.getSnapshot);
export const useSession = () => useSyncExternalStore(subscribeSession, getSessionState);
export const useToasts = () => useSyncExternalStore(subscribeToasts, getToasts);
export const useThemePreference = () => useSyncExternalStore(subscribeTheme, getThemePreference);
