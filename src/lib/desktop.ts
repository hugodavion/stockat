export type BackupInfo = {
  dir: string;
  extraDir: string | null;
  lastPath: string | null;
  lastAt: string | null;
};

type StockatDesktop = {
  saveBackup: (json: string) => Promise<{ path: string; dir: string }>;
  chooseBackupDir: () => Promise<string | null>;
  clearExtraDir: () => Promise<void>;
  getBackupInfo: () => Promise<BackupInfo>;
  openBackupFolder: () => Promise<string | null>;
  readLatestBackup: () => Promise<string>;
  reportCloseBackupFailure: (message: string) => Promise<void>;
  saveFile: (filename: string, content: string) => Promise<string | null>;
  completeLocal?: (prompt: string) => Promise<string>;
  localLlmReady?: () => Promise<boolean>;
};

declare global {
  interface Window {
    stockat?: StockatDesktop;
  }
}

export function isDesktop() {
  return typeof window !== "undefined" && Boolean(window.stockat);
}
