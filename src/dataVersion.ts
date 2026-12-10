import { useSyncExternalStore } from 'react';

// Bumped whenever data arrives from outside a screen (the cloud inbox), so open
// screens reload without the user leaving and returning.
let version = 0;
const listeners = new Set<() => void>();

export function bumpDataVersion(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function useDataVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => version,
  );
}
