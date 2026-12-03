"use client";

import { useEffect, useState } from "react";
import type { UpdateState } from "@/lib/desktop";

/** Live updater state from the Electron main process (null in the browser or before the first answer). */
export function useUpdateState(): [UpdateState | null, (state: UpdateState) => void] {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const desktop = window.stockat;
    if (!desktop?.onUpdateState || !desktop.getUpdateState) return;
    // Subscribe first, then read the current state, so a change in between is not lost.
    const unsubscribe = desktop.onUpdateState(setState);
    void desktop.getUpdateState().then(setState).catch(() => undefined);
    return unsubscribe;
  }, []);
  return [state, setState];
}
