/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GEMINI_API_KEY?: string;
  readonly VITE_GEMINI_MODEL?: string;
  readonly VITE_GEMINI_VOICE?: string;
  readonly VITE_FALLBACK_VENDOR?: string;
  readonly VITE_FALLBACK_API_KEY?: string;
  readonly VITE_FALLBACK_MODEL?: string;
  readonly VITE_NVIDIA_API_KEY?: string;
  readonly VITE_NVIDIA_MODEL?: string;
  readonly VITE_TAVILY_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
