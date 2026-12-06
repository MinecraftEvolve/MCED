/**
 * Hand-off between global search and the config editor: search records where the user wants to go,
 * the editor (which mounts after the navigation) picks it up once its configs are loaded.
 */
export interface GotoTarget {
  modId: string;
  configName: string;
  key: string;
}

let pending: GotoTarget | null = null;

export function requestGoto(target: GotoTarget): void {
  pending = target;
}

/** Returns (and clears) the pending target if it is meant for this mod. */
export function consumeGoto(modId: string): GotoTarget | null {
  if (pending && pending.modId === modId) {
    const t = pending;
    pending = null;
    return t;
  }
  return null;
}
