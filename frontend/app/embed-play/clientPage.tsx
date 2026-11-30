"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FlexYouTube, YouTubePlayer } from "@/common/youtube.js";
import {
  ChartSeqData,
  Judge,
  JudgeOptions,
  HitCandidate,
  NoteInGame,
  ChartBrief,
  CidSchema,
  ChartBriefSchema,
  ScoreState,
  emptyScoreState,
  updateScoreFromJudge,
} from "@falling-nikochan/chart";
import * as msgpack from "@msgpack/msgpack";
import { useYouTubeSync } from "@/play/youtubeSync";
import {
  EmbedStyle,
  JudgeEvent,
  NikochanEmbedCommands,
  NikochanEmbedEvents,
  ScoreData,
} from "./message";
import * as v from "valibot";
import { captureAndWrap, fetchBackend } from "@/common/fetch";
import { markAsExpected } from "@/common/apiError";

// Extend window for bridge
declare global {
  interface Window {
    nikochanEmbed: NikochanEmbedCommands;
    flutter_inappwebview?: {
      callHandler(name: string, ...args: any[]): Promise<any>;
    };
  }
}

// Helper to send to Host (supports both native flutter_inappwebview and Web postMessage)
function notifyHost<Handler extends keyof NikochanEmbedEvents>(
  handlerName: Handler,
  data: NikochanEmbedEvents[Handler]
) {
  // Native WebView bridge
  if (
    typeof window !== "undefined" &&
    window.flutter_inappwebview?.callHandler
  ) {
    window.flutter_inappwebview.callHandler(handlerName, data);
  }

  // Web environment: postMessage to parent window (Host iframe)
  if (typeof window !== "undefined") {
    const payload = {
      type: "nikochanEmbed",
      handler: handlerName,
      data: data,
    };
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
    }
    window.postMessage(payload, "*");
  }

  // console.log(`[Embed Bridge] ${handlerName}:`, data);
}

export default function EmbeddedPlay() {
  const [embedStyle, setEmbedStyle] = useState<EmbedStyle>({});

  // Chart data
  const [chartSeq, setChartSeq] = useState<ChartSeqData | null>(null);
  const [brief, setBrief] = useState<ChartBrief | null>(null);
  const [ytId, setYtId] = useState<string>("");

  const userOffset = 0;

  const ytPlayer = useRef<YouTubePlayer>(undefined);
  const [ytVolume, setYtVolume_] = useState<number>(100);
  const setYtVolume = useCallback((v: number) => {
    setYtVolume_(v);
    ytPlayer.current?.setVolume?.(v);
  }, []);

  const ytBegin = chartSeq?.ytBegin ?? 0;
  const ytEnd = chartSeq?.ytEndSec ?? 0;

  const offsetPlusLatency = userOffset;

  const {
    // playState,
    chartPlaying,
    // showStopped,
    // showResult,
    // userBegin,
    // setUserBegin,
    playbackRate,
    // setPlaybackRate,
    // changePlaybackRate,
    // minActualPlaybackRate,
    // rawStartTimeStamp,
    // filteredStartTimeStamp,
    getCurrentTimeSec,
    start: ytStart,
    stop: ytStop,
    finish: ytFinish,
    ytReady,
    // ytError,
    endSecPassed,
    onReset: ytOnReset,
    onStart: ytOnStart,
    onStop: ytOnStop,
    onReady: ytOnReady,
    onError: ytOnError,
  } = useYouTubeSync(
    ytPlayer,
    ytBegin,
    ytEnd,
    chartSeq?.offset ?? 0,
    offsetPlusLatency,
    ytVolume
  );

  // not using useGameLogic()

  const judgeRef = useRef<Judge | null>(null);
  const notesRef = useRef<NoteInGame[]>([]);
  const scoreState = useRef<ScoreState>(emptyScoreState());
  const animFrameRef = useRef<number | null>(null);
  const timeUpdateThrottle = useRef<number>(0);
  const playStartedAt = useRef<number | null>(null);
  const onJudge = useCallback(
    (
      candidate: HitCandidate,
      _now: number,
      bigHit: boolean,
      thisChain: number
    ) => {
      scoreState.current = updateScoreFromJudge(
        scoreState.current,
        candidate,
        bigHit,
        thisChain
      );

      const score: ScoreData = {
        ...scoreState.current,
        notesTotal: judgeRef.current!.notesTotal,
        bigTotal: judgeRef.current!.bigTotal,
        bonusTotal: judgeRef.current!.bonusTotal,
      };

      const event: JudgeEvent = {
        noteId: candidate.note.id,
        judge: candidate.judge,
        late: candidate.late,
        bigHit,
        thisChain,
        score,
      };

      notifyHost("onJudge", event);
    },
    []
  );

  // badLateSec以上過ぎたものをmiss判定にする
  useEffect(() => {
    // if (auto) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const removeOneNote = () => {
      timer = null;
      const now = getCurrentTimeSec();
      if (now !== undefined && judgeRef.current) {
        const nextMissTime = judgeRef.current.checkMiss(now);
        if (nextMissTime !== null) {
          timer = setTimeout(
            removeOneNote,
            (nextMissTime * 1000) / playbackRate
          );
        }
      }
    };
    removeOneNote();
    return () => {
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [getCurrentTimeSec, playbackRate]);

  // Check for game end
  const checkChartEnd = useCallback(() => {
    const s = scoreState.current;
    return (
      judgeRef.current &&
      s.judgeCount.reduce((sum, j) => sum + j, 0) ==
        judgeRef.current.notesTotal &&
      s.bigCount + s.bigMiss == judgeRef.current.bigTotal
    );
  }, []);

  // Initialize Judge when chart is ready
  const initJudge = useCallback(
    (now: number) => {
      if (!chartSeq) return;

      // Reset scoring state
      scoreState.current = emptyScoreState();

      // Create notes for game
      const notes: NoteInGame[] = chartSeq.notes.map((n: any) => ({
        ...n,
        done: 0,
        bigDone: false,
      }));
      notesRef.current = notes;

      const judgeOpts: JudgeOptions = {
        judgeForAuto: false,
        playbackRate: playbackRate,
        onJudge,
        onPlaySE: () => {}, // SE not needed in embedded mode
        onFlash: () => {}, // Flash handled by host
      };

      judgeRef.current = new Judge(notes, judgeOpts, now);
    },
    [chartSeq, onJudge, playbackRate]
  );

  /**
   * YouTubeが実際に再生開始した時(onStart)、YouTubeSyncのonStart()と同時に呼ぶ。
   */
  const handleStart = useCallback(() => {
    if (chartSeq) {
      const now =
        (ytPlayer.current?.getCurrentTime?.() ?? -Infinity) -
        chartSeq.offset -
        offsetPlusLatency * playbackRate;
      initJudge(now);
      playStartedAt.current = null;
      timeUpdateThrottle.current = 0;
      document.body.focus();
      notifyHost("onStart", null);
    }
  }, [chartSeq, initJudge, offsetPlusLatency, playbackRate]);
  /**
   * 停止ボタンを押した時YouTubeSyncのstop()と同時に呼ぶ。
   * YouTubeが実際に停止した時(onStart)にもYouTubeSyncのonStop()と同時に呼ぶ。
   */
  const handleStop = useCallback(() => {
    playStartedAt.current = null;
    notifyHost("onStop", null);
    document.body.focus();
  }, []);
  /**
   * 譜面が終了した時YouTubeSyncのfinish()と同時に呼ぶ。
   * YouTubeが実際に停止した時(onStart)にもYouTubeSyncのonStop()と同時に呼ぶ。
   */
  const handleFinish = useCallback(() => {
    const result: ScoreData = {
      ...scoreState.current,
      notesTotal: judgeRef.current!.notesTotal,
      bigTotal: judgeRef.current!.bigTotal,
      bonusTotal: judgeRef.current!.bonusTotal,
    };
    notifyHost("onFinish", result);
  }, []);

  useEffect(() => {
    document.body.focus();
  }, []);

  useEffect(() => {
    const disableMenu = (e: Event) => {
      e.preventDefault();
    };
    document.addEventListener("contextmenu", disableMenu);
    return () => document.removeEventListener("contextmenu", disableMenu);
  }, []);

  useEffect(() => {
    const hit = () => {
      const now = getCurrentTimeSec();
      if (now !== undefined && judgeRef.current) {
        const { candidate } = judgeRef.current.hit(now);
        if (candidate) {
          // flash({ targetX: candidate.note.targetX });
        } else {
          // flash({ targetX: 0.5 });
        }
      }
    };
    const keydown = (e: KeyboardEvent) => {
      if (e.repeat) {
        return;
      }
      hit();
    };
    window.addEventListener("keydown", keydown);
    document.body.addEventListener("pointerdown", hit);
    return () => {
      window.removeEventListener("keydown", keydown);
      document.body.removeEventListener("pointerdown", hit);
    };
  }, [getCurrentTimeSec]);

  // Animation loop: send time updates to Flutter
  const chartEndedAt = useRef<number | null>(null);
  const finishSent = useRef<boolean>(false);
  useEffect(() => {
    const loop = () => {
      animFrameRef.current = requestAnimationFrame(loop);
      if (!chartPlaying) {
        chartEndedAt.current = null;
        finishSent.current = false;
        return;
      }

      const now = getCurrentTimeSec();
      if (now === undefined) {
        chartEndedAt.current = null;
        finishSent.current = false;
        return;
      }

      // Send time update (throttled: frequent at start, then ~1s)
      const perfNow = performance.now();
      if (playStartedAt.current === null) {
        playStartedAt.current = perfNow;
      }
      const elapsedSinceStart = perfNow - playStartedAt.current;
      const interval = elapsedSinceStart < 3000 ? 200 : 1000;
      if (perfNow - timeUpdateThrottle.current >= interval) {
        timeUpdateThrottle.current = perfNow;
        notifyHost("onTimeUpdate", now);
      }

      if (checkChartEnd() && endSecPassed && chartEndedAt.current === null) {
        chartEndedAt.current = now;
      }
      if (
        chartEndedAt !== null &&
        now - chartEndedAt.current! > 1 &&
        !finishSent.current
      ) {
        ytFinish();
        handleFinish();
        finishSent.current = true;
      }
    };
    animFrameRef.current = requestAnimationFrame(loop);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [
    getCurrentTimeSec,
    chartPlaying,
    checkChartEnd,
    endSecPassed,
    ytFinish,
    handleFinish,
  ]);

  const readySent = useRef<boolean>(false);

  // Initialize chart data via method call
  const initAbortController = useRef<AbortController | null>(null);
  const initChart = useCallback(
    (cidParam: string, lvParam: number) => {
      if (!cidParam) {
        notifyHost("onError", "Missing cid parameter");
        return;
      }
      if (initAbortController.current) {
        initAbortController.current.abort();
      }

      const abortController = new AbortController();
      const abortSignal = abortController.signal;
      initAbortController.current = abortController;

      setBrief(null);
      setChartSeq(null);
      ytOnReset();
      readySent.current = false;

      // TODO: playページと同様にETag不一致をエラーにする?
      // その場合、embed-play 内で一致をチェックするだけでは意味がなく、呼び出し元からETagを渡すようにするべき?
      fetchBackend()
        .get(`/api/brief/${cidParam}`)
        .notFound(markAsExpected)
        .res(async (res) => {
          if (!abortSignal.aborted) {
            const brief = v.parse(ChartBriefSchema(), await res.json());
            setBrief(brief);
            setYtId(brief.ytId);
          }
        })
        .catch((e) => {
          if (!abortSignal.aborted) {
            e = captureAndWrap(e, { cid: cidParam });
            notifyHost("onError", String(e));
          }
        });
      fetchBackend()
        .url(`/api/seqFile/${cidParam}/${lvParam}`)
        // .headers({ "X-If-Match": `"${session.brief.etag}"` })
        .get()
        .notFound(markAsExpected)
        .arrayBuffer((buf) => {
          if (!abortSignal.aborted) {
            setChartSeq(msgpack.decode(buf) as ChartSeqData);
          }
        })
        .catch((err) => {
          if (!abortSignal.aborted) {
            err = captureAndWrap(err, { cid: cidParam });
            notifyHost("onError", String(err));
          }
        });
    },
    [ytOnReset]
  );

  // When chart data + YouTube are both ready, send onReady to Host
  useEffect(() => {
    if (chartSeq && ytReady && brief && !readySent.current) {
      initJudge(-Infinity);
      notifyHost("onReady", {
        notesTotal: judgeRef.current!.notesTotal,
        bigTotal: judgeRef.current!.bigTotal,
        bonusTotal: judgeRef.current!.bonusTotal,
      });
      readySent.current = true;
    }
  }, [chartSeq, ytReady, brief, initJudge]);

  // Set up the bridge on window (Host → Web control commands)
  useEffect(() => {
    const firstInit = !window.nikochanEmbed;
    const embed = {
      style(style: unknown) {
        const parsedStyle = v.parse(
          v.object({
            background: v.optional(v.string()),
            youtube: v.optional(
              v.object({
                top: v.optional(v.union([v.number(), v.string()])),
                bottom: v.optional(v.union([v.number(), v.string()])),
                left: v.optional(v.union([v.number(), v.string()])),
                right: v.optional(v.union([v.number(), v.string()])),
                width: v.optional(v.union([v.number(), v.string()])),
                height: v.optional(v.union([v.number(), v.string()])),
              })
            ),
          }),
          style
        );
        setEmbedStyle(parsedStyle);
        document.body.style.background =
          parsedStyle.background ?? "transparent";
      },
      init(cid: string, lvIndex: number) {
        if (chartPlaying) {
          ytStop();
          handleStop();
        }
        initChart(
          ...v.parse(v.tuple([CidSchema(), v.number()]), [cid, lvIndex])
        );
      },
      start: () => {
        if (!chartPlaying) {
          ytStart();
        }
      },
      stop: () => {
        if (chartPlaying) {
          ytStop();
          handleStop();
        }
      },
      setVolume: (volume: number) => {
        setYtVolume(v.parse(v.number(), volume));
      },
    } satisfies NikochanEmbedCommands;
    window.nikochanEmbed = embed;
    if (firstInit) {
      console.log(
        `${window.location.href} loaded. See ${window.location.origin}/embed-play/docs for usage.`
      );
      notifyHost("onLoaded", null);
    }

    const handleCommandMessage = ({ data }: MessageEvent) => {
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          // Ignore invalid JSON
        }
      }
      if (
        data &&
        typeof data === "object" &&
        data.type === "nikochanEmbed" &&
        data.action
      ) {
        const { action, args } = data;
        if (Object.hasOwn(embed, action)) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type, prefer-spread
            (embed[action as keyof NikochanEmbedCommands] as Function).apply(
              null,
              Array.isArray(args) ? args : [args]
            );
          } catch (e) {
            console.error(e);
            notifyHost("onError", String(e));
          }
        }
      }
    };

    window.addEventListener("message", handleCommandMessage);
    return () => {
      window.removeEventListener("message", handleCommandMessage);
    };
  }, [initChart, ytStart, ytStop, setYtVolume, handleStop, chartPlaying]);

  return (
    <div
      className="absolute z-1"
      style={embedStyle.youtube ?? { top: 0, right: 0, width: "33vw" }}
    >
      {ytId && (
        <FlexYouTube
          id={ytId}
          control={false}
          ytPlayer={ytPlayer}
          onReady={ytOnReady}
          onStart={() => {
            ytOnStart();
            handleStart();
          }}
          onStop={() => {
            const res = ytOnStop();
            if (res === "finished") {
              handleFinish();
            }
            if (res === "stopped") {
              handleStop();
            }
          }}
          onError={(e) => {
            ytOnError(e);
            notifyHost("onError", String(e));
          }}
          fixedSide={
            embedStyle.youtube?.height !== undefined ? "height" : "width"
          }
        />
      )}
    </div>
  );
}
