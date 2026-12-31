"use client";

import { IndexMain } from "../main.js";
import {
  ChartBrief,
  deserializeResultParams,
  isVerificationRequired,
  parseResultParams,
  RecordGetSummary,
  RecordGetSummarySchema,
  ResultParams,
} from "@falling-nikochan/chart";
import { useTranslations } from "next-intl";
import { ReactNode, useEffect, useRef, useState } from "react";
import { titleShare } from "@/common/title.js";
import { ShareBox } from "@/share/placeholder/shareBox.jsx";
import { fetchBrief } from "@/common/briefCache.js";
import { captureAndWrap, fetchBackend } from "@/common/fetch.js";
import * as v from "valibot";
import { markAsExpected } from "@/common/apiError.js";

export default function ShareInternal({
  locale,
  changeLog,
}: {
  locale: string;
  changeLog: ReactNode;
}) {
  const t = useTranslations("share");
  const te = useTranslations("error");
  const [cid, setCId] = useState<string | null>(null);
  const [brief, setBrief] = useState<
    (ChartBrief & { etag: string }) | Error | null
  >(null);
  const [fromPlay, setFromPlay] = useState<boolean | null>(null);
  const [record, setRecord] = useState<RecordGetSummary[] | Error | null>(null);
  const [sessionError, setSessionError] = useState<boolean>(false);
  const [sharedResult, setSharedResult] = useState<
    ResultParams | string | null
  >(null);
  const [sharedResultVerified, setSharedResultVerified] = useState<
    true | Error | null
  >(null);
  useEffect(() => {
    const param = new URLSearchParams(window.location.search);
    const cid = param.get("cid");
    const fromPlay = !!param.get("fromPlay");
    if (cid) {
      setCId(cid);
      setFromPlay(fromPlay);
      document.title = titleShare(t, cid);
      fetchBrief(cid, {
        onResult: (brief) => {
          setBrief(brief);
          document.title = titleShare(t, cid, brief);
        },
        onError: (e) => setBrief(e),
      });
      setRecord(null);
      fetchBackend()
        .get(`/api/record/${cid}`)
        .json((record) => v.parse(v.array(RecordGetSummarySchema()), record))
        .catch((e: unknown) => captureAndWrap(e, { cid }))
        .then((record) => setRecord(record));
      if (param.get("result")) {
        (async () => {
          try {
            const qResult = param.get("result")!;
            const { result } = await parseResultParams(qResult);
            const resultParams = deserializeResultParams(result);
            setSharedResult(resultParams);
            setSharedResultVerified(null);
            if (isVerificationRequired(resultParams)) {
              fetchBackend()
                .url(`/api/resultSigning/verify/${cid}`)
                .query({ result: qResult })
                .get()
                .error(422, markAsExpected)
                .res(() => setSharedResultVerified(true))
                .catch((e: unknown) => {
                  setSharedResultVerified(captureAndWrap(e));
                });
            }
          } catch (e) {
            console.error(e);
            setSharedResult(te("api.invalidResultParam"));
          }
        })();
      }
    } else {
      setSessionError(true);
    }
  }, [t, te]);

  const containerRef = useRef<HTMLDivElement>(null);

  return (
    <IndexMain
      title={`ID: ${cid || ""}`}
      tabKey={fromPlay === true ? "play" : null}
      mobileTabKey={
        fromPlay === true ? "play" : fromPlay === false ? "top" : null
      }
      locale={locale}
      changeLog={changeLog}
      refInner={containerRef}
    >
      {sessionError ? (
        te("noSession")
      ) : (
        <ShareBox
          cid={cid || ""}
          brief={brief}
          record={record}
          sharedResult={sharedResult}
          sharedResultVerified={sharedResultVerified}
          locale={locale}
          containerRef={containerRef}
        />
      )}
    </IndexMain>
  );
}
