import { useState } from "react";
import { saveSettings } from "@/lib/db";
import type { Settings } from "@/lib/types";

/**
 * Saves one or more settings right away and reports it: settings save on their own
 * (on leaving a field, or on a click), so nothing is lost by forgetting a button.
 */
export function useSettingsSaver(onSaved: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(partial: Partial<Settings>, message = "Enregistré.") {
    setBusy(true);
    setError("");
    try {
      await saveSettings(partial);
      onSaved(message);
    } catch {
      setError("Impossible d’enregistrer ce réglage. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return { save, busy, error, setError };
}
