import { afterEach, describe, expect, it, vi } from "vitest";
import { executeLanRpc } from "@/components/LanHostBridge";
import { acquireMaintenanceLock } from "@/lib/maintenanceLock";
import { isLanClient, lanRpc } from "@/lib/lanClient";

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelector('meta[name="stockat-lan"]')?.remove();
});

describe("lanClient & host bridge", () => {
  it("détecte le mode client LAN uniquement via la balise meta stockat-lan", () => {
    expect(isLanClient()).toBe(false);
    const meta = document.createElement("meta");
    meta.name = "stockat-lan";
    meta.content = "1";
    document.head.appendChild(meta);
    expect(isLanClient()).toBe(true);
  });

  it("envoie l'en-tête anti-CSRF X-Stockat-Lan: 1 sur lanRpc", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: "sale-1" }), { status: 200 }),
    );
    const result = await lanRpc<string>("saveSale", { lines: [] });
    expect(result).toBe("sale-1");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/lan/rpc",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-Stockat-Lan": "1" }),
      }),
    );
  });

  it("refuse les actions RPC hors liste blanche (importBackup / resetAll / arbitraire)", async () => {
    await expect(executeLanRpc("importBackup", {})).rejects.toThrow("non autorisée");
    await expect(executeLanRpc("resetAll", {})).rejects.toThrow("non autorisée");
    await expect(executeLanRpc("constructor", {})).rejects.toThrow("non autorisée");
  });

  it("renvoie 503 pendant un verrou de maintenance PC", async () => {
    const release = acquireMaintenanceLock("restauration de sauvegarde");
    try {
      await expect(executeLanRpc("saveSale", {})).rejects.toMatchObject({ status: 503 });
    } finally {
      release();
    }
  });
});
