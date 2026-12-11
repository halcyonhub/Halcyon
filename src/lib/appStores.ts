import { useSyncExternalStore } from "react";
import type { LightboxItem } from "../components/ImageLightbox";
import type { AppNotification } from "../components/NotificationTray";
import type { LogSession, PowerCountdownEvent } from "./tauri";
import type { GameId } from "./utils";

/* ===========================
   GENERIC EXTERNAL STORE
=========================== */

interface ExternalStore<T> {
  get: () => T;
  set: (next: T) => void;
  update: (updater: (prev: T) => T) => void;
  subscribe: (listener: () => void) => () => void;
}

function createExternalStore<T>(initialValue: T): ExternalStore<T> {
  let value = initialValue;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    get: () => value,
    set: (next: T) => {
      if (Object.is(value, next)) return;
      value = next;
      emit();
    },
    update: (updater: (prev: T) => T) => {
      const next = updater(value);
      if (Object.is(value, next)) return;
      value = next;
      emit();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/* ===========================
   NOTIFICATIONS STORE
=========================== */

export interface NotificationTraySnapshot {
  items: AppNotification[];
  open: boolean;
  everOpened: boolean;
  unreadCount: number;
}

const notificationStore = createExternalStore<NotificationTraySnapshot>({
  items: [],
  open: false,
  everOpened: false,
  unreadCount: 0,
});

function countUnread(items: AppNotification[]): number {
  let count = 0;
  for (let i = 0; i < items.length; i++) {
    if (!items[i].read) count += 1;
  }
  return count;
}

export function pushAppNotification(entry: AppNotification): void {
  notificationStore.update((prev) => {
    const items = [entry, ...prev.items].slice(0, 50);
    return {
      ...prev,
      items,
      unreadCount: countUnread(items),
    };
  });
}

export function toggleNotificationTray(): void {
  notificationStore.update((prev) => {
    const nextOpen = !prev.open;
    if (!nextOpen) {
      return { ...prev, open: false };
    }
    const hasUnread = prev.unreadCount > 0;
    const items = hasUnread
      ? prev.items.map((n) => (n.read ? n : { ...n, read: true }))
      : prev.items;
    return {
      items,
      open: true,
      everOpened: true,
      unreadCount: 0,
    };
  });
}

export function closeNotificationTray(): void {
  notificationStore.update((prev) =>
    prev.open ? { ...prev, open: false } : prev
  );
}

export function clearAppNotifications(): void {
  notificationStore.update((prev) =>
    prev.items.length === 0
      ? prev
      : { ...prev, items: [], unreadCount: 0 }
  );
}

export function dismissAppNotification(id: string): void {
  notificationStore.update((prev) => {
    const items = prev.items.filter((n) => n.id !== id);
    if (items.length === prev.items.length) return prev;
    return {
      ...prev,
      items,
      unreadCount: countUnread(items),
    };
  });
}

export function useNotificationTrayState(): NotificationTraySnapshot {
  return useSyncExternalStore(
    notificationStore.subscribe,
    notificationStore.get,
    notificationStore.get
  );
}

export function useUnreadNotificationCount(): number {
  return useSyncExternalStore(
    notificationStore.subscribe,
    () => notificationStore.get().unreadCount,
    () => notificationStore.get().unreadCount
  );
}

export function useNotificationTrayOpen(): boolean {
  return useSyncExternalStore(
    notificationStore.subscribe,
    () => notificationStore.get().open,
    () => notificationStore.get().open
  );
}

/* ===========================
   OVERLAY & MODAL STORES
=========================== */

export interface LightboxState {
  src: string;
  label: string;
  filePath?: string | null;
  items?: LightboxItem[];
  initialIndex?: number;
  isLiveScreen?: boolean;
}

export interface LogModalState {
  title: string;
  path: string;
  content: string;
  loading: boolean;
  gameId?: GameId;
  runFile?: string;
  sessions?: LogSession[];
  initialSessionId?: string;
}

const commandPaletteOpenStore = createExternalStore<boolean>(false);
const shortcutsModalOpenStore = createExternalStore<boolean>(false);
const liveRunDrawerOpenStore = createExternalStore<boolean>(false);
const peekingScreenStore = createExternalStore<boolean>(false);
const powerCountdownStore = createExternalStore<PowerCountdownEvent | null>(null);
const lightboxStore = createExternalStore<LightboxState | null>(null);
const logModalStore = createExternalStore<LogModalState | null>(null);

export function getCommandPaletteOpen(): boolean {
  return commandPaletteOpenStore.get();
}
export function setCommandPaletteOpen(open: boolean): void {
  commandPaletteOpenStore.set(open);
}
export function toggleCommandPalette(): void {
  commandPaletteOpenStore.update((o) => !o);
}
export function useCommandPaletteOpen(): boolean {
  return useSyncExternalStore(
    commandPaletteOpenStore.subscribe,
    commandPaletteOpenStore.get,
    commandPaletteOpenStore.get
  );
}

export function getShortcutsModalOpen(): boolean {
  return shortcutsModalOpenStore.get();
}
export function setShortcutsModalOpen(open: boolean): void {
  shortcutsModalOpenStore.set(open);
}
export function useShortcutsModalOpen(): boolean {
  return useSyncExternalStore(
    shortcutsModalOpenStore.subscribe,
    shortcutsModalOpenStore.get,
    shortcutsModalOpenStore.get
  );
}

export function setLiveRunDrawerOpen(open: boolean): void {
  liveRunDrawerOpenStore.set(open);
}
export function useLiveRunDrawerOpen(): boolean {
  return useSyncExternalStore(
    liveRunDrawerOpenStore.subscribe,
    liveRunDrawerOpenStore.get,
    liveRunDrawerOpenStore.get
  );
}

export function getPeekingScreen(): boolean {
  return peekingScreenStore.get();
}
export function setPeekingScreenState(peeking: boolean): void {
  peekingScreenStore.set(peeking);
}
export function usePeekingScreen(): boolean {
  return useSyncExternalStore(
    peekingScreenStore.subscribe,
    peekingScreenStore.get,
    peekingScreenStore.get
  );
}

export function setPowerCountdownState(ev: PowerCountdownEvent | null): void {
  powerCountdownStore.set(ev);
}
export function usePowerCountdownState(): PowerCountdownEvent | null {
  return useSyncExternalStore(
    powerCountdownStore.subscribe,
    powerCountdownStore.get,
    powerCountdownStore.get
  );
}

export function setLightboxState(next: LightboxState | null): void {
  lightboxStore.set(next);
}
export function useLightboxState(): LightboxState | null {
  return useSyncExternalStore(
    lightboxStore.subscribe,
    lightboxStore.get,
    lightboxStore.get
  );
}

export function getLogModalState(): LogModalState | null {
  return logModalStore.get();
}
export function setLogModalState(next: LogModalState | null): void {
  logModalStore.set(next);
}
export function useLogModalState(): LogModalState | null {
  return useSyncExternalStore(
    logModalStore.subscribe,
    logModalStore.get,
    logModalStore.get
  );
}
