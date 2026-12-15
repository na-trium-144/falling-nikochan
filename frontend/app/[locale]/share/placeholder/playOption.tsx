"use client";

import clsx from "clsx/lite";
import {
  ChartBrief,
  levelTypes,
  rankStr,
  RecordGetSummary,
  ResultParams,
} from "@falling-nikochan/chart";
import { bestKey, getBestScore } from "@/common/bestScore.js";
import Button, { ButtonHighlight } from "@/common/button.js";
import { FourthNote } from "@/common/fourthNote.js";
import { initSession } from "@/play/session.js";
import { JudgeIcon } from "@/play/statusBox.js";
import SmilingFace from "@icon-park/react/lib/icons/SmilingFace";
import Timer from "@icon-park/react/lib/icons/Timer";
import { useTranslations } from "next-intl";
import { RefObject, useEffect, useLayoutEffect, useState } from "react";
import { RecordHistogram } from "@/common/recordHistogram";
import { isInsideFrame, isStandalone } from "@/common/pwaInstall";
import { useRouter } from "next/navigation";
import { BadgeStatus, getBadge, LevelBadge } from "@/common/levelBadge";
import { SlimeSVG } from "@/common/slime";
import ArrowRight from "@icon-park/react/lib/icons/ArrowRight";
import {
  ShareImageModalButton,
  useShareLink,
} from "@/common/shareLinkAndImage";
import { formatError } from "@/common/fetch";
import { useFestival } from "@/common/festival";
import { invoke, isTauri } from "@tauri-apps/api/core";

interface Props {
  locale: string;
  cid?: string;
  brief: (ChartBrief & { etag: string }) | null;
  record: RecordGetSummary[] | Error | null;
  containerRef?: RefObject<HTMLDivElement | null>;
}
export function PlayOption(props: Props) {
  const t = useTranslations("share");
  const router = useRouter();

  const [status, setStatus] = useState<BadgeStatus[]>([]);
  useEffect(() => {
    if (props.cid) {
      const update = () => {
        setStatus(
          props.brief?.levels
            // .filter((l) => !l.unlisted)
            .map((l) => getBadge(getBestScore(props.cid!, l))) || []
        );
      };
      const storageUpdate = (e: StorageEvent) => {
        if (
          props.brief?.levels.some((l) => e.key === bestKey(props.cid!, l.hash))
        ) {
          update();
        }
      };
      update();
      window.addEventListener("storage", storageUpdate);
      window.addEventListener("visibilitychange", update); // 別タブからもどってきたとき
      window.addEventListener("popstate", update); // router.push()からもどってきたとき
      return () => {
        window.removeEventListener("storage", storageUpdate);
        window.removeEventListener("visibilitychange", update);
        window.removeEventListener("popstate", update);
      };
    }
  }, [props.cid, props.brief]);

  // levelが存在しない時 -1
  const [selectedLevel, setSelectedLevel] = useState<number | null>(
    // props.brief.levels.findIndex((l) => !l.unlisted),
    null
  );
  const levelsNum = props.brief?.levels.filter((l) => !l.unlisted).length;
  if (selectedLevel === null && levelsNum === 1) {
    setSelectedLevel(props.brief!.levels.findIndex((l) => !l.unlisted));
  }

  useLayoutEffect(() => {
    props.containerRef?.current?.dispatchEvent(new Event("scroll"));
  }, [selectedLevel, props.brief, props.containerRef]);

  const { fesParam } = useFestival();
  return (
    <div
      className={clsx(
        "mx-auto mt-4 p-3",
        "w-max max-w-full rounded-sq-2xl",
        "relative",
        "fn-sky fn-play-option"
      )}
    >
      <span className="fn-glass-1" />
      <span className="fn-glass-2" />
      <div className="flex flex-col main-wide:flex-row">
        <p className="flex-none w-max self-begin main-wide:self-center ">
          {t("selectLevel")}:
        </p>
        <ul className="min-w-0 max-w-full grow-0 shrink ml-2 self-center">
          {props.brief?.levels.map(
            (level, i) =>
              level.unlisted || (
                <li
                  key={i}
                  className={clsx(
                    "relative w-full",
                    selectedLevel !== null && selectedLevel >= 0
                      ? "pr-4"
                      : "pr-2"
                  )}
                >
                  <LevelButton
                    selected={selectedLevel === i}
                    onClick={() => setSelectedLevel(i)}
                    level={level}
                    status={status.at(i)}
                  />
                  <span
                    className={clsx(
                      "absolute inline-block right-0 inset-y-0 my-auto",
                      "w-4 h-4 translate-x-1/2 z-10",
                      "border-l border-b rounded-tr-full",
                      "rotate-45 origin-center",
                      "border-slate-400 dark:border-stone-500",
                      "bg-white dark:bg-stone-700",
                      "no-mobile",
                      "invisible",
                      selectedLevel === i && "visible"
                    )}
                  />
                </li>
              )
          )}
        </ul>
        {props.brief && levelsNum === 0 && <p>{t("unavailable")}</p>}
        <div
          className={clsx(
            "flex-none flex flex-col max-w-full",
            "mt-2 main-wide:mt-0",
            "self-center main-wide:self-stretch"
          )}
        >
          <span style={{ flexGrow: selectedLevel || 0 }} />
          <div
            className={clsx(
              "flex-none max-w-full px-4 py-2",
              "text-center rounded-sq-xl border",
              "border-slate-400 dark:border-stone-500",
              "bg-white dark:bg-stone-700",
              "main-wide:transition-all main-wide:duration-200 origin-left",
              selectedLevel !== null && selectedLevel >= 0
                ? "scale-100"
                : "scale-0 px-0! py-0!"
            )}
          >
            {props.cid &&
            props.brief &&
            selectedLevel !== null &&
            selectedLevel >= 0 ? (
              <SelectedLevelInfo
                cid={props.cid}
                brief={props.brief}
                record={props.record}
                selectedLevel={selectedLevel}
                locale={props.locale}
                containerRef={props.containerRef}
              />
            ) : null}
          </div>
          <span
            style={{ flexGrow: (levelsNum ?? 0) - (selectedLevel || 0) - 1 }}
          />
        </div>
      </div>
      {props.cid &&
        props.brief &&
        selectedLevel !== null &&
        selectedLevel >= 0 &&
        props.brief.levels.at(selectedLevel) && (
          <p className="mt-3 text-center ">
            <Button
              text={t("start")}
              onClick={() => {
                // 押したときにも再度sessionを初期化
                const sessionId = initSession({
                  cid: props.cid!,
                  lvIndex: selectedLevel,
                  lvHash: props.brief!.levels.at(selectedLevel)!.hash,
                  etag: props.brief!.etag,
                  editing: false as const,
                  published: props.brief!.published,
                });
                const q = new URLSearchParams({ sid: String(sessionId) });
                if (fesParam) {
                  q.set("fes", fesParam);
                }
                if (isStandalone() || isInsideFrame()) {
                  router.push(`/${props.locale}/play?${q}`);
                } else if (isTauri()) {
                  invoke("open", { path: `/${props.locale}/play?${q}` });
                } else {
                  window.open(`/${props.locale}/play?${q}`, "_blank")?.focus();
                }
              }}
            />
          </p>
        )}
    </div>
  );
}

function LevelButton(props: {
  selected: boolean;
  onClick: () => void;
  level: { name: string; type: string; difficulty: number };
  status: BadgeStatus;
}) {
  return (
    <button
      className={clsx(
        "w-full",
        "fn-toggle",
        props.selected
          ? "fn-flat-button fn-plain fn-selected"
          : "fn-flat-button fn-sky"
      )}
      onClick={props.onClick}
    >
      <span className="fn-glass-1" />
      <span className="fn-glass-2" />
      <ButtonHighlight />
      <LevelBadge
        className="absolute top-0.5 -right-3 z-10"
        status={[props.status]}
        levels={[levelTypes.indexOf(props.level.type)]}
      />
      <span className="flex flex-wrap items-baseline justify-center max-w-full">
        {props.level.name && (
          <span className="mr-2 font-title truncate">{props.level.name}</span>
        )}
        <span
          className={clsx("fn-level-type", props.selected && props.level.type)}
        >
          <span>{props.level.type}-</span>
          <span>{props.level.difficulty}</span>
        </span>
      </span>
    </button>
  );
}
function SelectedLevelInfo(props: {
  cid: string;
  brief: ChartBrief;
  record: RecordGetSummary[] | Error | null;
  selectedLevel: number;
  locale: string;
  containerRef?: RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations("share");
  const te = useTranslations("error");
  const [showBestDetail, setShowBestDetail] = useState(false);

  const selectedRecord: RecordGetSummary | Error | undefined =
    props.selectedLevel === null
      ? undefined
      : props.record instanceof Error
        ? props.record
        : props.record?.find(
            (r) => r.lvHash === props.brief.levels[props.selectedLevel]?.hash
          );

  const [bestScoreState, setBestScoreState] = useState<
    ({ resultParams: ResultParams; result: string; sign?: string } | null)[]
  >([]);
  useEffect(() => {
    const update = () => {
      setBestScoreState(
        props.brief.levels.map((l) => getBestScore(props.cid, l))
      );
    };
    const storageUpdate = (e: StorageEvent) => {
      if (
        props.brief?.levels.some((l) => e.key === bestKey(props.cid, l.hash))
      ) {
        update();
      }
    };
    update();
    window.addEventListener("storage", storageUpdate);
    window.addEventListener("visibilitychange", update); // 別タブからもどってきたとき
    window.addEventListener("popstate", update); // router.push()からもどってきたとき
    return () => {
      window.removeEventListener("storage", storageUpdate);
      window.removeEventListener("visibilitychange", update);
      window.removeEventListener("popstate", update);
    };
  }, [props.cid, props.brief]);

  const selectedBestScore = bestScoreState.at(props.selectedLevel);
  const totalScore = selectedBestScore
    ? (selectedBestScore.resultParams.baseScore100 +
        selectedBestScore.resultParams.chainScore100 +
        selectedBestScore.resultParams.bigScore100) /
      100
    : 0;

  const shareLink = useShareLink(
    props.cid,
    props.brief,
    props.locale,
    selectedBestScore?.result,
    selectedBestScore?.sign,
    selectedBestScore?.resultParams.date?.getTime()
  );

  useLayoutEffect(() => {
    props.containerRef?.current?.dispatchEvent(new Event("scroll"));
  }, [showBestDetail, selectedRecord, bestScoreState, props.containerRef]);

  return (
    <>
      <p>{t("chartInfo")}</p>
      <div className="inline-flex flex-col main-wide:flex-row main-wide:items-baseline items-center">
        <div className="">
          <span className="text-lg mx-1.5 ">
            <FourthNote />
          </span>
          <span className="mr-1">=</span>
          <span className="text-lg">
            {props.brief.levels[props.selectedLevel]?.bpmMin}
          </span>
          {props.brief.levels[props.selectedLevel]?.bpmMin !==
            props.brief.levels[props.selectedLevel]?.bpmMax && (
            <>
              <span className="ml-1 mr-1">〜</span>
              <span className="text-lg">
                {props.brief.levels[props.selectedLevel]?.bpmMax}
              </span>
            </>
          )}
        </div>
        <span className="mx-3 no-mobile">/</span>
        <div>
          <Timer className="inline-block w-5 translate-y-0.5" />
          <span className="text-lg">
            {Math.floor(
              Math.round(props.brief.levels[props.selectedLevel]?.length) / 60
            )}
          </span>
          <span className="text-lg">:</span>
          <span className="text-lg">
            {(Math.round(props.brief.levels[props.selectedLevel]?.length) % 60)
              .toString()
              .padStart(2, "0")}
          </span>
        </div>
        <span className="mx-3 no-mobile">/</span>
        <div>
          <SmilingFace className="inline-block w-5 translate-y-0.5" />
          <span className="mr-1">✕</span>
          <span className="text-lg">
            {props.brief.levels[props.selectedLevel]?.noteCount}
          </span>
        </div>
      </div>
      <p className="mt-2 min-w-65 ">
        {/* histogramの幅 w-5 x13 */}
        {t("otherPlayers")}
        {props.record !== null /* recordを読み込み中の場合 */ &&
          !(selectedRecord instanceof Error) && (
            <span className="ml-2 text-sm">
              (
              {/*
              count > 0 && auto > 0 => (count + auto)
              count > 0 && auto == 0 => (count)
              count == 0 && auto > 0 => (auto)
              count == 0 && auto == 0 => (0)
              */}
              {selectedRecord === undefined ? (
                <span>0</span>
              ) : (
                <>
                  {(selectedRecord.count > 0 ||
                    selectedRecord.countAuto === 0) && (
                    <span>{selectedRecord.count}</span>
                  )}
                  {selectedRecord.count > 0 && selectedRecord.countAuto > 0 && (
                    <span className="text-dim text-xs mx-0.5">+</span>
                  )}
                  {selectedRecord.countAuto > 0 && (
                    <span className="text-dim text-xs">
                      auto: {selectedRecord.countAuto}
                    </span>
                  )}
                </>
              )}
              )
            </span>
          )}
      </p>
      <span className={clsx(props.record === null ? "block" : "hidden")}>
        <SlimeSVG />
        Loading...
      </span>
      {selectedRecord !== undefined &&
        !(selectedRecord instanceof Error) &&
        selectedRecord.count >= 5 && (
          <RecordHistogram
            histogram={selectedRecord.histogram}
            bestScoreTotal={selectedBestScore ? totalScore : null}
          />
        )}
      {selectedRecord instanceof Error && (
        <p className="text-dim">{formatError(selectedRecord, te)}</p>
      )}
      <button
        className={clsx(
          "w-full mt-2 px-2 rounded-sq-xl",
          "flex flex-col items-center",
          selectedBestScore && "fn-flat-button fn-inverted"
        )}
        onClick={() =>
          setShowBestDetail(!!selectedBestScore && !showBestDetail)
        }
      >
        {selectedBestScore && (
          <>
            <span className={"fn-glass-1"} />
            <span className={"fn-glass-2"} />
            <ButtonHighlight />
          </>
        )}
        <p className="">{t("bestScore")}</p>
        {showBestDetail && selectedBestScore?.resultParams.date && (
          <span className="text-sm text-dim">
            (
            {new Date(selectedBestScore.resultParams.date).toLocaleDateString()}
            )
          </span>
        )}
        <div className="flex flex-row items-center ">
          <span
            className={clsx(
              "bold-by-stroke",
              selectedBestScore ? "fg-bright" : "text-dim"
            )}
          >
            <span className="inline-block text-2xl">
              {Math.floor(totalScore)}
            </span>
            <span className="">.</span>
            <span className="inline-block">
              {(Math.floor(totalScore * 100) % 100).toString().padStart(2, "0")}
            </span>
          </span>
          {selectedBestScore && (
            <span className="text-xl ml-1 fg-bright">
              ({rankStr(totalScore)})
            </span>
          )}
        </div>
        {!showBestDetail && selectedBestScore && (
          <span className="inline-block text-sm">
            {t("detail")}
            <ArrowRight
              className="inline-block align-middle ml-2 "
              theme="filled"
            />
          </span>
        )}
        {showBestDetail && selectedBestScore && (
          <>
            <span className="inline-block ">
              <span className="">
                {Math.floor(selectedBestScore.resultParams.baseScore100 / 100)}
              </span>
              <span className="text-sm">.</span>
              <span className="text-sm">
                {(Math.floor(selectedBestScore.resultParams.baseScore100) % 100)
                  .toString()
                  .padStart(2, "0")}
              </span>
              <span className="ml-0.5 mr-0.5">+</span>
              <span className="">
                {Math.floor(selectedBestScore.resultParams.chainScore100 / 100)}
              </span>
              <span className="text-sm">.</span>
              <span className="text-sm">
                {(
                  Math.floor(selectedBestScore.resultParams.chainScore100) % 100
                )
                  .toString()
                  .padStart(2, "0")}
              </span>
              <span className="ml-0.5 mr-0.5">+</span>
              <span className="">
                {Math.floor(selectedBestScore.resultParams.bigScore100 / 100)}
              </span>
              <span className="text-sm">.</span>
              <span className="text-sm">
                {(Math.floor(selectedBestScore.resultParams.bigScore100) % 100)
                  .toString()
                  .padStart(2, "0")}
              </span>
            </span>
            <span className="inline-block ml-2 mr-2 space-x-2 ">
              {selectedBestScore?.resultParams.judgeCount.map((j, i) => (
                <span key={i} className="inline-block">
                  <JudgeIcon
                    index={i}
                    className="inline-block w-5 translate-y-0.5"
                  />
                  <span className="text-lg ">{j}</span>
                </span>
              ))}
            </span>
          </>
        )}
      </button>
      {showBestDetail && selectedBestScore && (
        <span className="inline-block space-x-1 mt-1 ">
          {shareLink.buttons}
          <ShareImageModalButton ogPath={shareLink.ogPath} cid={props.cid} />
        </span>
      )}
    </>
  );
}
