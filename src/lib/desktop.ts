export type BackupInfo = {
  dir: string;
  extraDir: string | null;
  lastPath: string | null;
  lastAt: string | null;
};

export type UpdateState = {
  status: "idle" | "unsupported" | "checking" | "up-to-date" | "downloading" | "ready" | "error";
  version: string | null;
  error: string | null;
  /** Download percentage (0 to 100) while downloading; absent from older main processes. */
  progress?: number | null;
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
  previewPrint?: () => Promise<string>;
  printDocument?: () => Promise<boolean>;
  backupPhotoIndex?: () => Promise<string[]>;
  backupPhoto?: (id: string, dataUrl: string) => Promise<boolean>;
  readBackupPhoto?: (id: string) => Promise<string | null>;
  archiveRegister?: (csv: string, reason: "courant" | "avant-effacement" | "avant-restauration") => Promise<boolean>;
  archiveReceipts?: (
    bookCsv: string,
    closuresCsv: string,
    reason: "courant" | "avant-effacement" | "avant-restauration",
  ) => Promise<boolean>;
  setZoom?: (factor: number) => Promise<number>;
  getUpdateState?: () => Promise<UpdateState>;
  checkForUpdate?: () => Promise<UpdateState>;
  installUpdate?: () => Promise<boolean>;
  onUpdateState?: (callback: (state: UpdateState) => void) => () => void;
  photoLanStart?: () => Promise<PhotoLanSession>;
  photoLanStop?: () => Promise<void>;
  onPhotoLanRequest?: (
    handler: (message: { id: string; channel: string; payload: PhotoLanPayload | null }) => Promise<unknown> | unknown,
  ) => () => void;
  onPhotoLanSaved?: (handler: (payload: { reference: string; name: string }) => void) => () => void;
};

export type PhotoLanSession = {
  port: number;
  code: string;
  addresses: string[];
  urls: string[];
};

export type PhotoLanPayload = {
  id?: string;
  type?: string;
  data?: string;
};

declare global {
  interface Window {
    stockat?: StockatDesktop;
  }
}

export function isDesktop() {
  return typeof window !== "undefined" && Boolean(window.stockat);
}
