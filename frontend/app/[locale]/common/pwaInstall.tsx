"use client";

import clsx from "clsx/lite";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import Button from "./button";
import { hasTouch } from "@/scale";
import { Box, WarningBox } from "./box";
import { SlimeSVG } from "./slime";
import ProgressBar from "./progressBar";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { isTauri } from "@tauri-apps/api/core";

const SW_ALLOWED_ORIGINS = ["https://nikochan.utcode.net"];

export function isElectron(): boolean {
  return (
    typeof window !== "undefined" && Boolean(window.electronAPI?.isElectron)
  );
}
export function useTauriDetector() {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => setState(isTauri()), []);
  return state;
}
export function useElectronDetector() {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => setState(isElectron()), []);
  return state;
}
/**
 * Electronで複数ウィンドウを開いておりその中で最前面でない場合trueを返す。
 * trueの場合、canvasの更新頻度を落としたりYouTube埋め込みを画面外に移動したりして負荷を減らす。
 *
 * Electron以外ではfalse
 */
export function useElectronBackground() {
  const [isElectronBackground, setIsElectronBackground] = useState(false);
  useEffect(() => {
    if (isElectron()) {
      const update = () => {
        window
          .electronAPI!.isLastFocusedWindow()
          .then((result) => setIsElectronBackground(!result));
      };
      update();
      return window.electronAPI!.onLastFocusedWindowChanged(update);
    }
  }, []);
  return isElectronBackground;
}
export function useStandaloneDetector() {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => setState(isStandalone()), []);
  return state;
}
export function isStandalone(): boolean {
  return (
    new URLSearchParams(location.search).get("utm_source") === "homescreen" ||
    new URLSearchParams(location.search).get("utm_source") === "nikochan.twa" ||
    !!sessionStorage.getItem("fromHomeScreen") ||
    window.matchMedia("(display-mode: standalone)").matches ||
    !!(navigator as any).standalone ||
    document.referrer.includes("android-app://")
  );
}
export function useAndroidTWADetector() {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => setState(isAndroidTWA()), []);
  return state;
}
export function isAndroidTWA(): boolean {
  return (
    detectOS() === "android" &&
    (new URLSearchParams(location.search).get("utm_source") ===
      "nikochan.twa" ||
      !!sessionStorage.getItem("fromAndroidTWA") ||
      document.referrer.includes("android-app://net.utcode.nikochan.twa/"))
  );
}
export function isInsideFrame() {
  // webviewも含む
  return (
    window.self !== window.top ||
    (detectOS() === "android" && /;\s*wv\b/.test(navigator.userAgent)) ||
    (detectOS() === "ios" && !/safari/i.test(navigator.userAgent))
  );
}
export function useInsideFrameDetector() {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => setState(isInsideFrame()), []);
  return state;
}

export function updatePlayCountForReview() {
  localStorage.setItem(
    "playCountForReview",
    (Number(localStorage.getItem("playCountForReview") || "0") + 1).toString()
  );
  localStorage.setItem("lastPlayedDate", Date.now().toString());
}
export function requestReview(): boolean {
  if (isAndroidTWA()) {
    // ユーザーのインタラクションによってトリガーしないといけない
    // 当初全てのページのpopstateに仕込もうとしていたが、うまくいかなかったので、
    // 現在はトップページおよびfooterのナビゲーションと、ほぼすべてのhistory.back()に仕込んでいる
    // 戻るボタン・戻るジェスチャーを使う人には効かない...
    if (localStorage.getItem("firstOpenDate") === null) {
      localStorage.setItem("firstOpenDate", Date.now().toString());
    }
    const firstOpenDate = Number(localStorage.getItem("firstOpenDate")!);
    const lastReviewDate: number | null = JSON.parse(
      localStorage.getItem("lastReviewDate") || "null"
    );
    const playCount = Number(localStorage.getItem("playCountForReview") || "0");
    const lastPlayedDate: number | null = JSON.parse(
      localStorage.getItem("lastPlayedDate") || "null"
    );
    // インストールから3日以上、lastReviewDateから45日以上、プレイ回数が5回以上、最後のプレイから2h以内で、play,editページ以外の場合
    if (
      Date.now() - firstOpenDate > 3 * 24 * 60 * 60 * 1000 &&
      (lastReviewDate === null ||
        Date.now() - lastReviewDate > 45 * 24 * 60 * 60 * 1000) &&
      playCount >= 5 &&
      lastPlayedDate !== null &&
      Date.now() - lastPlayedDate < 2 * 60 * 60 * 1000
    ) {
      localStorage.setItem("lastReviewDate", Date.now().toString());
      localStorage.removeItem("playCountForReview");
      forceRequestReview();
      return true;
    }
  }
  return false;
}
export function forceRequestReview() {
  console.log("Requesting in-app review");
  location.href = "nikochan-in-app-review://review";
}
export function historyBackWithReview() {
  if (requestReview()) {
    // 短すぎると、in-app-reviewがキャンセルされる?
    setTimeout(() => history.back(), 250);
  } else {
    history.back();
  }
}
export function historyBackWithForceReview() {
  forceRequestReview();
  setTimeout(() => history.back(), 250);
}

interface LinkProps {
  href: string;
  className?: string;
  children: ReactNode;
}
export function LinkWithReview(props: LinkProps) {
  const isAndroidTWA = useAndroidTWADetector();
  const router = useRouter();
  return isAndroidTWA ? (
    <button
      className={clsx(props.className)}
      onClick={() => {
        requestReview();
        router.push(props.href);
      }}
    >
      {props.children}
    </button>
  ) : (
    <Link {...props} prefetch={process.env.PREFETCH as "auto"}>
      {props.children}
    </Link>
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PWAStates {
  dismissed: boolean | null;
  dismiss: () => void;
  deferredPrompt: BeforeInstallPromptEvent | null;
  install: () => void;
}
const PWAContext = createContext<PWAStates>({
  dismissed: null,
  dismiss: () => undefined,
  deferredPrompt: null,
  install: () => undefined,
});
const usePWAInstall = () => useContext(PWAContext);

export function detectOS(): "android" | "ios" | null {
  const userAgent = (
    navigator.userAgent ||
    navigator.vendor ||
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).opera
  ).toLowerCase();
  if (userAgent.includes("android")) {
    return "android";
  } else if (
    (userAgent.match(/iphone|ipad|ipod/) ||
      (userAgent.includes("macintosh") && hasTouch())) &&
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    !(window as any).MSStream
  ) {
    return "ios";
  }
  return null;
}
export function useOSDetector() {
  // undefined: 未検出、null: PCなど、"android" | "ios": 各OS
  const [os, setOS] = useState<"android" | "ios" | null | undefined>(undefined);
  const [iOS27OrLater, setiOS27OrLater] = useState<boolean>(false);
  useEffect(() => {
    setiOS27OrLater(detectiOS27OrLater());
    setOS(detectOS());
  }, []);
  return { os, iOS27OrLater };
}
export function detectSafari() {
  return detectOS() === "ios" || navigator.vendor.includes("Apple");
}
export function detectiOS27OrLater() {
  // https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes の一番上にあったので
  return "ariaNotify" in Element.prototype;
}
export function useSafariDetector() {
  const [isSafari, setIsSafari] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    setIsSafari(detectSafari());
  }, []);
  return isSafari;
}

function isLowSpeed(): boolean {
  const connection =
    (navigator as any).connection ||
    (navigator as any).mozConnection ||
    (navigator as any).webkitConnection;
  if (!connection) {
    return false;
  }
  if (connection.saveData) {
    console.warn(
      "skipping service worker update because of connection.saveData"
    );
    return true;
  }
  if (connection.type && ["ethernet", "wifi"].includes(connection.type)) {
    return false;
  }
  if (
    connection.effectiveType &&
    ["slow-2g", "2g", "3g"].includes(connection.effectiveType)
  ) {
    console.warn(
      `skipping service worker update because of connection.effectiveType=${connection.effectiveType} and type=${connection.type}`
    );
    return true;
  }
  return false;
}

interface InitAssetsState {
  type?: "initAssets";
  state: InitAssetsResult;
  progressNum?: number;
  totalNum?: number;
  progressSize?: number;
}
type InitAssetsResult =
  "done" | "failed" | "updating" | "noUpdate" | "inProgress";
export function PWAInstallProvider(props: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const dismiss = useCallback(() => {
    localStorage.setItem("PWADismissed", "1");
    setDismissed(true);
  }, []);
  useEffect(() => {
    if (isStandalone()) {
      sessionStorage.setItem("fromHomeScreen", "1");
    }
    if (isAndroidTWA()) {
      sessionStorage.setItem("fromAndroidTWA", "1");
    }
    Sentry.setContext("pwaInstall.mode", {
      standalone: isStandalone(),
      tauri: isTauri(),
      electron: isElectron(),
      androidTWA: isAndroidTWA(),
      insideFrame: isInsideFrame(),
    });
    setDismissed(
      isStandalone() ||
        isTauri() ||
        isElectron() ||
        localStorage.getItem("PWADismissed") === "1"
    );
  }, []);

  const install = useCallback(() => {
    deferredPrompt?.prompt().then(({ outcome }) => {
      if (outcome === "accepted") {
        // localStorage.setItem("PWADismissed", "1");
        setDismissed(true);
      }
      setDeferredPrompt(null);
    });
  }, [deferredPrompt]);
  useEffect(() => {
    switch (detectOS()) {
      case "android": {
        // beforeinstallpromptイベントが発火するのを待つ
        const handler = ((e: BeforeInstallPromptEvent) => {
          e.preventDefault();
          setDeferredPrompt(e);
        }) as EventListener;
        window.addEventListener("beforeinstallprompt", handler);
        return () => window.removeEventListener("beforeinstallprompt", handler);
      }
      case "ios":
        break;
      case null:
        break;
    }
  }, []);

  // standaloneでない場合はアップデート状態に関わらず表示しないのでnull
  const [workerUpdate, setWorkerUpdate] = useState<null | InitAssetsState>(
    null
  );
  const updateFetching = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "development" &&
      "serviceWorker" in navigator
    ) {
      if (SW_ALLOWED_ORIGINS.includes(window.location.origin)) {
        navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(
          (reg) => {
            Sentry.setContext("pwaInstall.serviceWorker", { register: true });
            if (updateFetching.current !== null) {
              clearTimeout(updateFetching.current);
            }
            const checkUpdate = () => {
              if (isStandalone()) {
                // standaloneの場合、ネットワークの状態に関わらず更新を行う (良いのか?)
                // もともとこのSWはv10.0でPWAが絶対にエラーページを出さないようにという意図で実装したものなので、そっちの意図を優先している
                fetch("/worker/checkUpdate").then(
                  (res) => {
                    // okの場合、messageイベントで受け取るのでここでは何もしない
                    if (!res.ok) {
                      if (isStandalone()) {
                        setWorkerUpdate({ state: "failed" });
                      }
                    }
                  },
                  () => {
                    if (isStandalone()) {
                      setWorkerUpdate({ state: "failed" });
                    }
                  }
                );
              } else {
                if (isLowSpeed()) {
                  // standaloneでなく、かつ低速の場合、アセットの更新を行わない
                } else {
                  // 更新を行うが、結果が何であってもなにもしない
                  fetch("/worker/checkUpdate").catch(() => undefined);
                }
              }
            };
            updateFetching.current = setTimeout(checkUpdate, 1000);
            reg.addEventListener("updatefound", () => {
              if (isStandalone()) {
                setWorkerUpdate({ state: "updating" });
              }
              if (updateFetching.current !== null) {
                clearTimeout(updateFetching.current);
              }
              const newWorker = reg.installing;
              newWorker?.addEventListener("statechange", () => {
                console.log("sw statechange:", newWorker?.state);
                if (newWorker?.state === "activated") {
                  updateFetching.current = setTimeout(checkUpdate, 1000);
                }
              });
            });
          },
          (e) => {
            console.error("Failed to register service worker:", e);
            Sentry.setContext("pwaInstall.serviceWorker", { register: false });
          }
        );
      } else {
        console.warn(
          `This origin is not included in the list of origins that are permitted to run the service worker: ${JSON.stringify(SW_ALLOWED_ORIGINS)}.` +
            `If you want to test the service worker's functionality, please edit common/pwaInstall.tsx.`
        );
        navigator.serviceWorker.getRegistrations().then(async (regs) => {
          await Promise.all(
            regs.map(async (reg) => {
              const result = reg.unregister();
              console.log("unregistered service worker:", result);
            })
          );
          await caches.keys().then((keys) =>
            Promise.all(
              keys
                .filter(
                  (k) => !k.startsWith("brief") // used in @/common/briefCache
                )
                .map((k) => caches.delete(k))
            )
          );
        });
      }
      navigator.serviceWorker.addEventListener("message", (event) => {
        if (
          typeof event.data === "object" &&
          event.data.type === "initAssets"
        ) {
          if (isStandalone()) {
            const state = (event.data as InitAssetsState).state;
            switch (state) {
              case "done":
              case "failed":
              case "updating":
                setWorkerUpdate(event.data);
                break;
              case "noUpdate":
                setWorkerUpdate((current) => {
                  if (current?.state === "updating") {
                    // serviceworkerのinstallのためにupdatingになり、その後assetの更新はない場合
                    return { state: "done" };
                  }
                  return null;
                });
                break;
              case "inProgress":
                // ignore
                break;
              default:
                state satisfies never;
                throw new Error(
                  `Unknown worker update state: ${event.data.state}`
                );
            }
          }
        } else if (
          typeof event.data === "object" &&
          event.data.type === "console"
        ) {
          console[event.data.level as "log" | "warn" | "error" | "info"](
            "[sw]",
            ...event.data.args
          );
        }
      });
    }
  }, []);
  useEffect(() => {
    if (workerUpdate?.state === "done" || workerUpdate?.state === "failed") {
      const t = setTimeout(() => setWorkerUpdate(null), 3000);
      return () => clearTimeout(t);
    }
  }, [workerUpdate]);

  const t = useTranslations("main.pwa");
  const pathname = usePathname();

  return (
    <PWAContext.Provider
      value={{
        dismissed,
        dismiss,
        deferredPrompt,
        install,
      }}
    >
      {props.children}
      <Box
        classNameOuter={clsx(
          "fn-pwa-install",
          "transition-all duration-200 origin-bottom",
          workerUpdate !== null && !pathname.match(/^\/[a-zA-Z-]*\/(play|edit)/)
            ? "ease-in scale-100 opacity-100"
            : "ease-out scale-0 opacity-0"
        )}
        padding={2}
      >
        {workerUpdate?.state === "updating" ? (
          <>
            <SlimeSVG />
            {t("updating")}
            {/*workerUpdate?.progressSize !== undefined && (
              <span className="ml-2 text-sm">
                (
                <span className="inline-block mr-1 min-w-max w-8 text-center">
                  {/* 不正確? 実際にはダウンロード時も保存時も圧縮されている * /}
                  {(workerUpdate.progressSize / 1024 / 1024).toFixed(2)}
                </span>
                MB)
              </span>
            )*/}
            {workerUpdate?.progressNum !== undefined && (
              <ProgressBar
                className="absolute bottom-1 inset-x-2.5 "
                fixedColor="fn-pbar-yellow"
                value={
                  (workerUpdate?.progressNum || 0) /
                  (workerUpdate?.totalNum || 1)
                }
              />
            )}
          </>
        ) : workerUpdate?.state === "done" ? (
          t("updateDone")
        ) : workerUpdate?.state === "failed" ? (
          t("updateFailed")
        ) : null}
      </Box>
    </PWAContext.Provider>
  );
}

// トップページに表示するPWAの案内表示
export function PWAInstallMain() {
  const t = useTranslations("main.pwa");
  const { dismissed, dismiss } = usePWAInstall();
  const { os } = useOSDetector();
  return (
    <WarningBox
      hidden={dismissed === true || dismissed === null || os === null}
    >
      <PWAInstallDesc />
      <Button text={t("dismiss")} onClick={dismiss} />
    </WarningBox>
  );
}

// dismissed かどうかはチェックしないが、
// standaloneとPCでは非表示にする
export function PWAInstallDesc(props: { block?: boolean; className?: string }) {
  const t = useTranslations("main.pwa");
  const { deferredPrompt, install } = usePWAInstall();
  const { os } = useOSDetector();
  const isStandalone = useStandaloneDetector();
  const isTauri = useTauriDetector();
  const isElectron = useElectronDetector();
  if (isStandalone === false && isTauri === false && isElectron === false) {
    if (os === "android") {
      if (deferredPrompt) {
        if (props.block) {
          return (
            <div className={clsx(props.className)}>
              <p>{t("installWithPrompt")}</p>
              <Button text={t("install")} onClick={install} />
            </div>
          );
        } else {
          return (
            <>
              <p>{t("installWithPrompt")}</p>
              <Button text={t("install")} onClick={install} />
            </>
          );
        }
      } else {
        return (
          <p className={clsx(props.className)}>{t("installWithoutPrompt")}</p>
        );
      }
    } else if (os === "ios") {
      return <p className={clsx(props.className)}>{t("installIOS")}</p>;
    }
  }
  return null;
}
