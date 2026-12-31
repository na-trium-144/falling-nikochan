"use client";

import clsx from "clsx/lite";
import { Box } from "@/common/box";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import DownOne from "@icon-park/react/lib/icons/DownOne.js";
import RightOne from "@icon-park/react/lib/icons/RightOne.js";
import Close from "@icon-park/react/lib/icons/Close";
import { ExternalLink } from "@/common/extLink";
import { LicenseEntry, normalizeRepositoryURL } from "next-license-list";
import { fetchBackend } from "@/common/fetch";
import { useElectronDetector } from "@/common/pwaInstall";

export function ShowSingleLicense({
  name,
  fetchPath,
}: {
  name: string;
  fetchPath: string;
}) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (text === null) {
      fetchBackend()
        .get(fetchPath)
        .text((data) => setText(data))
        .catch(() => setText(""));
    }
  }, [fetchPath, text]);
  return (
    <LicenseDetail
      license={{
        name: name,
        version: "",
        licenseText: text ?? "",
      }}
    />
  );
}
export function OSSLicensesList({
  frontendLicenses,
}: {
  frontendLicenses: LicenseEntry[];
}) {
  const t = useTranslations("main.policies.license");
  const [open, setOpen] = useState<boolean>(false);
  const [workerLicenses, setWorkerLicenses] = useState<LicenseEntry[] | null>(
    null
  );
  const [electronLicenses, setElectronLicenses] = useState<
    LicenseEntry[] | null
  >(null);
  const [electronLicenseText, setElectronLicenseText] = useState<string | null>(
    null
  );
  const [chromiumLicenses, setChromiumLicenses] = useState<
    Partial<LicenseEntry>[] | null
  >(null);
  useEffect(() => {
    if (workerLicenses === null) {
      fetchBackend()
        .get("/oss-licenses/worker.json")
        .json((data) =>
          setWorkerLicenses(
            (data as LicenseEntry[]).map((e) => normalizeRepositoryURL(e))
          )
        )
        .catch(() => setWorkerLicenses([]));
    }
  }, [workerLicenses]);
  useEffect(() => {
    if (electronLicenses === null) {
      fetchBackend()
        .get("/oss-licenses/electron.json")
        .json((data) =>
          setElectronLicenses(
            (data as LicenseEntry[]).map((e) => normalizeRepositoryURL(e))
          )
        )
        .catch(() => setElectronLicenses([]));
    }
  }, [electronLicenses]);
  useEffect(() => {
    if (electronLicenseText === null) {
      fetchBackend()
        .get("/LICENSE.electron.txt")
        .text((data) => setElectronLicenseText(data))
        .catch(() => setElectronLicenseText(""));
    }
  }, [electronLicenseText]);
  useEffect(() => {
    if (chromiumLicenses === null) {
      fetchBackend()
        .get("/LICENSES.chromium.html")
        .text((data) => {
          const htmlDoc = new DOMParser().parseFromString(data, "text/html");
          setChromiumLicenses(
            Array.from(htmlDoc.querySelectorAll(".product")).map((p) => ({
              name: p.querySelector(".title")?.textContent,
              repository:
                p.querySelector(".homepage>a")?.getAttribute("href") ??
                undefined,
              licenseText: p.querySelector(".license>pre")?.textContent,
            }))
          );
        })
        .catch(() => setChromiumLicenses([]));
    }
  }, [chromiumLicenses]);
  const licenses = useMemo(() => {
    const licenses: LicenseEntry[] = Array.isArray(frontendLicenses)
      ? frontendLicenses.slice()
      : [];
    if (workerLicenses) {
      for (const wl of workerLicenses) {
        if (
          !licenses.some(
            (fl) => fl.name === wl.name && fl.version === wl.version
          )
        ) {
          licenses.push(wl);
        }
      }
    }
    if (electronLicenses) {
      for (const wl of electronLicenses) {
        if (
          !licenses.some(
            (fl) => fl.name === wl.name && fl.version === wl.version
          )
        ) {
          licenses.push(wl);
        }
      }
    }
    licenses.sort((a, b) => a.name.localeCompare(b.name));
    return licenses;
  }, [frontendLicenses, workerLicenses, electronLicenses]);
  const isElectron = useElectronDetector();

  if (open) {
    return (
      <Box classNameOuter="mt-1 p-4">
        <p className="mb-2 text-sm">
          <button className={clsx("fn-link-1")} onClick={() => setOpen(false)}>
            <Close className="inline-block align-middle mr-2" />
            {t("closeDetail")}
          </button>
        </p>
        {licenses?.map((lic, i) => (
          <LicenseDetail key={i} license={lic} />
        ))}
        {isElectron && (
          <>
            <hr className="fn-hr my-4" />
            <p className="text-sm">{t("electronAndChromium")}</p>
            {electronLicenseText && (
              <LicenseDetail
                license={{
                  name: "Electron",
                  repository: "https://github.com/electron/electron",
                  license: "MIT",
                  licenseText: electronLicenseText,
                }}
              />
            )}
            {chromiumLicenses?.map((lic, i) => (
              <LicenseDetail key={i} license={lic} />
            ))}
          </>
        )}
      </Box>
    );
  } else {
    return (
      <button
        className={clsx(
          "block w-full text-left ml-2 my-1 text-sm",
          "fn-link-1"
        )}
        onClick={() => setOpen(true)}
      >
        {t("showDetail")}
        <RightOne theme="filled" className="inline-block align-middle ml-2" />
      </button>
    );
  }
}

function LicenseDetail(props: { license: Partial<LicenseEntry> }) {
  const t = useTranslations("main.policies.license");
  const [open, setOpen] = useState<boolean>(false);
  let author: string = props.license.author ?? "";
  // remove email or url
  author = author.replace(/(.*) <.*@.*>/, "$1");
  author = author.replace(/(.*) \(https?:\/\/.*\)/, "$1");

  return (
    <details
      className="my-2 text-sm"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className={clsx("text-left break-all list-none", "fn-link-1")}>
        <span className="font-bold">{props.license.name}</span>
        <span className="inline-block font-bold text-sm ml-1">
          {props.license.version}
        </span>
        {props.license.license && (
          <span className="inline-block font-bold ml-1">
            ({props.license.license})
          </span>
        )}
        {author && <span className="inline-block ml-2">{author}</span>}
        {open ? (
          <DownOne theme="filled" className="inline-block align-middle ml-2" />
        ) : (
          <RightOne theme="filled" className="inline-block align-middle ml-2" />
        )}
      </summary>
      <div className="pl-4">
        {props.license.repository && (
          <p className="mt-1 text-left">
            <span className="mr-1">{t("source")}:</span>
            <ExternalLink
              className="max-w-full break-all"
              href={props.license.repository}
            >
              {props.license.repository}
            </ExternalLink>
          </p>
        )}
        <LicenseTextBox>
          {(props.license.licenseText ?? "") +
            "\n\n" +
            (props.license.noticeText ?? "")}
        </LicenseTextBox>
      </div>
    </details>
  );
}

function LicenseTextBox(props: { children: string }) {
  return (
    <pre
      className={clsx(
        "relative fn-sky fn-pre",
        "mt-1 p-2 rounded-sq-xl",
        "overflow-x-auto text-xs"
      )}
    >
      <span className="fn-glass-1" />
      <span className="fn-glass-2" />
      {props.children.trimEnd()}
    </pre>
  );
}
