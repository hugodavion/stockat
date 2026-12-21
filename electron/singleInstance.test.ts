import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { acquireSingleInstanceLockWithRetry, shouldTakeover } = require("./singleInstance.cjs");

describe("singleInstance", () => {
  it("détecte les drapeaux de reprise sécurisée", () => {
    expect(shouldTakeover(["Stockat.exe"])).toBe(false);
    expect(shouldTakeover(["Stockat.exe", "--updated"])).toBe(true);
    expect(shouldTakeover(["Stockat.exe", "--force-run"])).toBe(true);
    expect(shouldTakeover(["Stockat.exe", "--takeover"])).toBe(true);
  });

  it("attend que l'ancienne instance libère le verrou lors d'un takeover", async () => {
    let calls = 0;
    const fakeApp = {
      requestSingleInstanceLock: () => {
        calls += 1;
        return calls >= 3;
      },
    };
    const acquired = await acquireSingleInstanceLockWithRetry(fakeApp, {
      takeover: true,
      retries: 5,
      delayMs: 1,
      sleepImpl: async () => undefined,
    });
    expect(acquired).toBe(true);
    expect(calls).toBe(3);

    const immediateFail = await acquireSingleInstanceLockWithRetry(
      { requestSingleInstanceLock: () => false },
      { takeover: false, retries: 5, delayMs: 1, sleepImpl: async () => undefined },
    );
    expect(immediateFail).toBe(false);
  });
});
