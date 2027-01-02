"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import clsx from "clsx/lite";
import saveAs from "file-saver";
import SaveOne from "@icon-park/react/lib/icons/SaveOne";
import {
  applyBrowserBackup,
  type BrowserBackup,
  exportStorageToBackup,
  formatBackupFileName,
  parseBrowserBackup,
  serializeBrowserBackup,
} from "@falling-nikochan/chart";
import { Box } from "./box";
import Button from "./button";
import { useDelayedDisplayState } from "./delayedDisplayState";
import { isElectron } from "./pwaInstall";

type Feedback = { kind: "success" | "error"; text: string };
type PendingImport = { fileName: string; backup: BrowserBackup };

export function MenuDataBackup() {
  const t = useTranslations("main.links.backup");
  const [modalOpened, modalAppearing, setModalOpened] =
    useDelayedDisplayState(200);
  const [entryCount, setEntryCount] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openModal = useCallback(() => {
    setEntryCount(localStorage.length);
    setFeedback(null);
    setPendingImport(null);
    setModalOpened(true);
  }, [setModalOpened]);

  const closeModal = useCallback(() => {
    setModalOpened(false, () => {
      setFeedback(null);
      setPendingImport(null);
    });
  }, [setModalOpened]);

  useEffect(() => {
    if (!modalOpened) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpened, closeModal]);

  const handleExport = useCallback(async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const backup = exportStorageToBackup(localStorage);
      const json = serializeBrowserBackup(backup);
      const defaultFileName = formatBackupFileName();
      if (isElectron() && window.electronAPI?.saveFileAs) {
        const res = await window.electronAPI.saveFileAs({
          defaultFileName,
          data: new TextEncoder().encode(json),
          typeName: "JSON",
          extensions: ["json"],
        });
        if (!res.canceled) {
          setFeedback({
            kind: "success",
            text: t("exportSuccess", { fileName: res.fileName }),
          });
        }
      } else {
        saveAs(
          new Blob([json], { type: "application/json;charset=utf-8" }),
          defaultFileName
        );
        setFeedback({
          kind: "success",
          text: t("exportSuccess", { fileName: defaultFileName }),
        });
      }
    } catch (e) {
      console.error("Failed to export browser backup:", e);
      setFeedback({ kind: "error", text: t("ioError") });
    } finally {
      setBusy(false);
    }
  }, [t]);

  const queueImportText = useCallback(
    (fileName: string, text: string) => {
      try {
        const backup = parseBrowserBackup(text);
        setFeedback(null);
        setPendingImport({ fileName, backup });
      } catch (e) {
        console.error("Invalid backup file:", e);
        setPendingImport(null);
        setFeedback({ kind: "error", text: t("invalidFile") });
      }
    },
    [t]
  );

  const handleImportClick = useCallback(async () => {
    setFeedback(null);
    if (isElectron() && window.electronAPI?.openFile) {
      setBusy(true);
      try {
        const res = await window.electronAPI.openFile({
          typeName: "JSON",
          extensions: ["json"],
        });
        if (!res.canceled) {
          const text = new TextDecoder().decode(res.data);
          queueImportText(res.fileName, text);
        }
      } catch (e) {
        console.error("Failed to read backup file:", e);
        setFeedback({ kind: "error", text: t("ioError") });
      } finally {
        setBusy(false);
      }
      return;
    }
    fileInputRef.current?.click();
  }, [queueImportText, t]);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      setBusy(true);
      try {
        const text = await file.text();
        queueImportText(file.name, text);
      } catch (err) {
        console.error("Failed to read backup file:", err);
        setFeedback({ kind: "error", text: t("ioError") });
      } finally {
        setBusy(false);
      }
    },
    [queueImportText, t]
  );

  const handleConfirmImport = useCallback(() => {
    if (!pendingImport) return;
    setBusy(true);
    try {
      const count = applyBrowserBackup(localStorage, pendingImport.backup);
      setEntryCount(count);
      setPendingImport(null);
      window.dispatchEvent(new StorageEvent("storage", { key: "theme" }));
      try {
        window.fnApplyTheme?.();
      } catch (err) {
        console.error(err);
      }
      setFeedback({
        kind: "success",
        text: t("importSuccess", { count }),
      });
      window.location.reload();
    } catch (e) {
      console.error("Failed to apply backup:", e);
      setFeedback({ kind: "error", text: t("ioError") });
      setBusy(false);
    }
  }, [pendingImport, t]);

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="fn-link-1 text-left"
        onClick={(e) => {
          e.stopPropagation();
          openModal();
        }}
      >
        <SaveOne className="inline-block align-middle mr-1" />
        <span>{t("button")}</span>
      </button>
      {modalOpened &&
        createPortal(
          <div
            className={clsx(
              "fn-modal-bg",
              "transition-opacity duration-200",
              modalAppearing ? "ease-in opacity-100" : "ease-out opacity-0"
            )}
            onClick={(e) => {
              e.stopPropagation();
              closeModal();
            }}
          >
            <div className="absolute inset-x-4 inset-y-8 grid-centering">
              <Box
                onClick={(e) => e.stopPropagation()}
                classNameOuter={clsx(
                  "w-full max-w-md max-h-full",
                  "shadow-modal",
                  "transition-transform duration-200 origin-center",
                  modalAppearing ? "ease-in scale-100" : "ease-out scale-0"
                )}
                classNameInner="p-6 text-left space-y-4"
                scrollableY
              >
                <h3 className="fn-heading-box">{t("title")}</h3>
                <p className="text-sm">{t("description")}</p>
                <p className="text-sm text-dim">
                  {t("currentCount", { count: entryCount })}
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleFileChange}
                />

                {pendingImport ? (
                  <div className="space-y-3 rounded-sq-lg border border-amber-500/40 bg-amber-500/10 p-3">
                    <h4 className="font-semibold text-sm">
                      {t("confirmTitle")}
                    </h4>
                    <p className="text-sm break-all">
                      {t("confirmMessage", {
                        fileName: pendingImport.fileName,
                        count: Object.keys(pendingImport.backup.data).length,
                        exportedAt: pendingImport.backup.exportedAt,
                      })}
                    </p>
                    <div className="flex flex-wrap gap-2 justify-end">
                      <Button
                        text={t("cancel")}
                        disabled={busy}
                        onClick={() => setPendingImport(null)}
                      />
                      <Button
                        text={t("confirmButton")}
                        disabled={busy}
                        onClick={handleConfirmImport}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      text={t("export")}
                      disabled={busy}
                      onClick={() => void handleExport()}
                    />
                    <Button
                      text={t("import")}
                      disabled={busy}
                      onClick={() => void handleImportClick()}
                    />
                  </div>
                )}

                {feedback && (
                  <p
                    role="status"
                    className={clsx(
                      "text-sm break-all",
                      feedback.kind === "error"
                        ? "text-red-600 dark:text-red-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    )}
                  >
                    {feedback.text}
                  </p>
                )}

                <div className="flex justify-end pt-1">
                  <Button
                    small
                    text={t("close")}
                    disabled={busy}
                    onClick={closeModal}
                  />
                </div>
              </Box>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
