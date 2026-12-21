export type BackupInfo = {
  dir: string;
  extraDir: string | null;
  lastPath: string | null;
  lastAt: string | null;
};

/** A USB key or external disk found by the desktop app. `fresh`: plugged in after the copy window opened. */
export type ExternalDrive = { letter: string; label: string; type: number; free: number; fresh: boolean };

export type UpdateState = {
  status: "idle" | "unsupported" | "checking" | "up-to-date" | "downloading" | "ready" | "error";
  version: string | null;
  error: string | null;
  /** Download percentage (0 to 100) while downloading; absent from older main processes. */
  progress?: number | null;
};

type StockatDesktop = {
  saveBackup: (json: string, options?: { closing?: boolean }) => Promise<{ path: string; dir: string; extraError?: string }>;
  chooseBackupDir: () => Promise<string | null>;
  clearExtraDir: () => Promise<void>;
  getBackupInfo: () => Promise<BackupInfo>;
  openBackupFolder: () => Promise<string | null>;
  readLatestBackup: () => Promise<string>;
  getExternalCopyState?: () => Promise<{ lastAt: string | null; snoozedUntil: string | null }>;
  snoozeExternalCopy?: (until: string) => Promise<void>;
  beginExternalCopy?: () => Promise<void>;
  scanExternalDrives?: () => Promise<ExternalDrive[]>;
  copyToExternalDrive?: (letter: string, json: string) => Promise<{ at: string; dir: string }>;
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
  webSyncGetConfig?: () => Promise<WebSyncConfig>;
  webSyncSaveConfig?: (input: WebSyncSaveConfigInput) => Promise<WebSyncConfig>;
  webSyncClearConfig?: () => Promise<WebSyncConfig>;
  webSyncTest?: () => Promise<{ ok: boolean; protocolVersion?: number; siteName?: string; error?: string }>;
  webSyncRequest?: (req: WebSyncIpcRequest) => Promise<{ ok: boolean; status: number; data?: unknown; error?: string }>;
  webSyncSetPausedAfterRestore?: (paused: boolean) => Promise<WebSyncConfig>;
  webSyncSaveStatus?: (status: { lastSyncAt?: string; lastSyncError?: string }) => Promise<WebSyncConfig>;
  lanGetState?: () => Promise<LanAccessState>;
  lanStart?: () => Promise<LanAccessState>;
  lanStop?: () => Promise<LanAccessState>;
  lanSetAutoStart?: (autoStart: boolean) => Promise<LanAccessState>;
  lanSetPreventSleep?: (preventSleep: boolean) => Promise<LanAccessState>;
  lanCreatePairing?: () => Promise<LanPairingInfo>;
  lanRevokeDevice?: (id: string) => Promise<LanAccessState>;
  lanRevokeAll?: () => Promise<LanAccessState>;
  lanNotifyChange?: () => Promise<void>;
  onLanRequest?: (
    handler: (message: { id: string; channel: string; payload: unknown }) => Promise<unknown> | unknown,
  ) => () => void;
};

export type LanDeviceInfo = {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
};

export type LanAccessState = {
  enabled: boolean;
  autoStart: boolean;
  preventSleep?: boolean;
  running: boolean;
  port: number;
  portFallback?: boolean;
  addresses: string[];
  urls: string[];
  devices: LanDeviceInfo[];
  activeConnections: number;
};

export type LanPairingInfo = {
  pin: string;
  token: string;
  expiresAt: string;
  port: number;
  addresses: string[];
  urls: string[];
};

export type WebSyncConfig = {
  enabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  autoSyncMinutes: number;
  pausedAfterRestore: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
};

export type WebSyncSaveConfigInput = {
  enabled: boolean;
  baseUrl: string;
  apiKey?: string;
  autoSyncMinutes?: number;
};

export type WebSyncIpcRequest =
  | { action: "status" }
  | { action: "fetchOrders" }
  | { action: "pushCatalog"; catalog: unknown }
  | { action: "uploadPhoto"; photoId: string; productId: string; dataUrl: string }
  | { action: "ackOrder"; externalOrderId: string; body: unknown };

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
