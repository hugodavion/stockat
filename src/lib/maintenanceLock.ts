/**
 * Shared exclusive lock preventing LAN mutations from racing with PC-side
 * backup restore, full reset, or closing snapshot operations.
 */
let activeReason: string | null = null;

export function acquireMaintenanceLock(reason: string): () => void {
  if (activeReason) {
    throw new Error(`Opération déjà en cours (${activeReason}). Réessayez dans un instant.`);
  }
  activeReason = reason;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (activeReason === reason) activeReason = null;
  };
}

export function isMaintenanceLocked(): string | null {
  return activeReason;
}

export async function withMaintenanceLock<T>(reason: string, fn: () => Promise<T>): Promise<T> {
  const release = acquireMaintenanceLock(reason);
  try {
    return await fn();
  } finally {
    release();
  }
}
