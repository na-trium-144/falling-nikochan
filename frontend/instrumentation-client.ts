import { APIError } from "@/common/apiError";
import * as Sentry from "@sentry/nextjs";
import { isTauri } from "@tauri-apps/api/core";
import { getStore, Store } from "@tauri-apps/plugin-store";
import { isbot } from "isbot";

if (isTauri()) {
  class TauriSyncStorage implements Storage {
    #cache = new Map<string, string>();
    #store: Store | null = null;
    pInit: Promise<void>;
    constructor() {
      this.pInit = getStore("store.json").then(async (store) => {
        if (!store) {
          throw new Error("Store is not initialized");
        }
        store.onChange((key, newValue) => {
          const oldValue = this.#cache.get(key);
          if (oldValue !== newValue) {
            if (newValue === undefined) {
              this.#cache.delete(key);
            } else {
              this.#cache.set(key, String(newValue));
            }
            window.dispatchEvent(
              new StorageEvent("storage", {
                key,
                newValue: String(newValue),
                oldValue,
              })
            );
          }
        });
        for (const [key, value] of await store.entries()) {
          this.#cache.set(key, String(value));
          window.dispatchEvent(
            new StorageEvent("storage", {
              key,
              newValue: String(value),
            })
          );
        }
        this.#store = store;
      });
    }
    get length() {
      return this.#cache.size;
    }
    key(index: number) {
      return Array.from(this.#cache.keys()).at(index) ?? null;
    }
    getItem(key: string) {
      return this.#cache.get(key) ?? null;
    }
    setItem(key: string, value: string) {
      this.#cache.set(key, value);
      if (this.#store) {
        this.#store.set(key, String(value));
      } else {
        console.warn(`tauriStorage.setItem(${key}): Store is not initialized`);
      }
    }
    removeItem(key: string) {
      this.#cache.delete(key);
      if (this.#store) {
        this.#store.delete(key);
      } else {
        console.warn(
          `tauriStorage.removeItem(${key}): Store is not initialized`
        );
      }
    }
    clear() {
      this.#cache.clear();
      if (this.#store) {
        this.#store.clear();
      } else {
        console.warn(`tauriStorage.clear(): Store is not initialized`);
      }
    }
  }
  const tauriStorage = new TauriSyncStorage();
  Object.defineProperty(window, "localStorage", {
    value: tauriStorage,
    enumerable: true,
  });
}

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  tunnel: process.env.SENTRY_TUNNEL || undefined,
  release: process.env.SENTRY_RELEASE,
  environment: (process.env.TITLE_SUFFIX || "production").toLowerCase(),
  sendDefaultPii: false,
  normalizeDepth: 11,
  integrations: [Sentry.extraErrorDataIntegration({ depth: 10 })],
  transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
  transportOptions: {
    dbName: "sentry-offline-main",
    flushAtStartup: true,
    // transportOptions type is not recognized correctly: https://github.com/getsentry/sentry-javascript/issues/13548
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any,
  // disable Baggage and Sentry-Trace header
  tracePropagationTargets: [],
  enabled: !isbot(navigator?.userAgent),
  ignoreErrors: [
    "Minified React error #418", // hydration failed
    // "ChunkLoadError:",
    "AbortError:",
  ],
  beforeSend(event, hint) {
    if (
      hint.originalException instanceof Error &&
      hint.originalException.name === "ChunkLoadError"
    ) {
      event.fingerprint = ["ChunkLoadError"];
    }
    if (hint.originalException instanceof APIError) {
      if (hint.originalException.expected) {
        return null;
      }
      event.fingerprint = hint.originalException.fingerprint;
    }
    if (event.transaction && /^\/share\/\d+$/.test(event.transaction)) {
      event.transaction = "/share/:cid";
    }
    if (location.pathname === "/embed-play") {
      return null;
    }
    return event;
  },
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
