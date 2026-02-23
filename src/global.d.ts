import type { useAppStore } from "./state/store";

declare global {
  interface Window {
    __MNC_STORE__?: typeof useAppStore;
    __TAURI_INTERNALS__?: {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }
}

export {};
