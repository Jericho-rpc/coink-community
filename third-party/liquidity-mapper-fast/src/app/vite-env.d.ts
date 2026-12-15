/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HISTORY_BASE?: string;
  readonly VITE_LIQ_LEVELS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
