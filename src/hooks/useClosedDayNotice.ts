"use client";

import { useEffect, useState } from "react";
import { closedDayNotice } from "@/lib/closuresStore";
import { fromDateInput } from "@/lib/format";

/**
 * Warning shown under the date of a sale form when that day is closed (optional
 * setting): the sale will be recorded today. Shown before saving because the
 * forms close as soon as the sale is saved.
 */
export function useClosedDayNotice(dateInput: string, active = true): string {
  const [notice, setNotice] = useState({ key: "", text: "" });
  const key = active ? dateInput : "";
  useEffect(() => {
    if (!key) return;
    let live = true;
    void closedDayNotice(fromDateInput(key)).then((text) => {
      if (live) setNotice({ key, text });
    });
    return () => {
      live = false;
    };
  }, [key]);
  // A notice computed for another date is never shown.
  return notice.key === key ? notice.text : "";
}
