"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FlexYouTube, YouTubePlayer } from "@/common/youtube.js";
import {
  ChartSeqData,
  Judge,
  JudgeOptions,
  HitCandidate,
  NoteInGame,
  bonusMax,
  ChartBrief,
  CidSchema,
  ChartBriefSchema,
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
    showStopped,
    showResult,
    userBegin,
    setUserBegin,
    playbackRate,
    setPlaybackRate,
    changePlaybackRate,
    minActualPlaybackRate,
    rawStartTimeStamp,
    filteredStartTimeStamp,
    getCurrentTimeSec,
    start: ytStart,
    stop: ytStop,
    finish: ytFinish,
    ytReady,
    ytError,
    endSecPassed,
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
    ytVolume,
    {
      onStart() {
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
      },
      onStop() {
        playStartedAt.current = null;
        notifyHost("onStop", null);
        document.body.focus();
      },
      onFinish() {
        const s = scoreState.current;
        const result: ScoreData = {
          judgeCount: [s.goodCount, s.okCount, s.badCount, s.missCount],
          notesTotal: s.notesTotal,
          bigCount: s.bigCount,
          bigMiss: s.bigMiss,
          bigTotal: s.bigTotal,
          bonusSum: s.bonusSum,
          bonusTotal: s.bonusTotal,
          chain: s.chain,
        };
        notifyHost("onFinish", result);
      },
    }
  );

  // not using useGameLogic()

  const judgeRef = useRef<Judge | null>(null);
  const notesRef = useRef<NoteInGame[]>([]);
  const scoreState = useRef({
    goodCount: 0,
    okCount: 0,
    badCount: 0,
    missCount: 0,
    chain: 0,
    bigCount: 0,
    bigMiss: 0,
    bigTotal: 0,
    notesTotal: 0,
    bonusTotal: 0,
    bonusSum: 0,
  });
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
      const s = scoreState.current;

      if (bigHit) {
        if (candidate.judge <= 2) {
          s.bigCount++;
        } else {
          s.bigMiss++;
        }
      } else {
        s.chain = thisChain;
        switch (candidate.judge) {
          case 1:
            s.goodCount++;
            s.bonusSum += Math.min(s.chain, bonusMax);
            break;
          case 2:
            s.okCount++;
            s.bonusSum += Math.min(s.chain, bonusMax);
            break;
          case 3:
            s.badCount++;
            break;
          case 4:
          case 5:
            s.missCount++;
            break;
        }
      }

      const score: ScoreData = {
        judgeCount: [s.goodCount, s.okCount, s.badCount, s.missCount],
        notesTotal: s.notesTotal,
        bigCount: s.bigCount,
        bigMiss: s.bigMiss,
        bigTotal: s.bigTotal,
        bonusSum: s.bonusSum,
        bonusTotal: s.bonusTotal,
        chain: s.chain,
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
    const judgeCount = [s.goodCount, s.okCount, s.badCount, s.missCount];
    return (
      judgeCount.reduce((sum, j) => sum + j, 0) == s.notesTotal &&
      s.bigCount + s.bigMiss == s.bigTotal
    );
  }, []);

  // Initialize Judge when chart is ready
  const initJudge = useCallback(
    (now: number) => {
      if (!chartSeq) return;

      // Reset scoring state
      scoreState.current = {
        goodCount: 0,
        okCount: 0,
        badCount: 0,
        missCount: 0,
        chain: 0,
        bigCount: 0,
        bigMiss: 0,
        bigTotal: chartSeq.notes.filter((n: any) => n.big).length,
        notesTotal: chartSeq.notes.length,
        bonusTotal:
          chartSeq.notes.length < bonusMax
            ? (chartSeq.notes.length * (chartSeq.notes.length + 1)) / 2
            : (bonusMax * (bonusMax + 1)) / 2 +
              bonusMax * (chartSeq.notes.length - bonusMax),
        bonusSum: 0,
      };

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
    [chartSeq, onJudge]
  );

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
  useEffect(() => {
    let chartEndedAt: number | null = null;
    const loop = () => {
      animFrameRef.current = requestAnimationFrame(loop);
      if (!chartPlaying) {
        chartEndedAt = null;
        return;
      }

      const now = getCurrentTimeSec();
      if (now === undefined) {
        chartEndedAt = null;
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

      if (checkChartEnd() && endSecPassed && chartEndedAt === null) {
        chartEndedAt = now;
      }
      if (chartEndedAt !== null && now - chartEndedAt > 1) {
        ytFinish();
      }
    };
    animFrameRef.current = requestAnimationFrame(loop);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [getCurrentTimeSec, chartPlaying, checkChartEnd, endSecPassed, ytFinish]);

  // Initialize chart data via method call
  const initChart = useCallback((cidParam: string, lvParam: number) => {
    if (!cidParam) {
      notifyHost("onError", "Missing cid parameter");
      return;
    }

    // TODO: playページと同様にETag不一致をエラーにする?
    // その場合、embed-play 内で一致をチェックするだけでは意味がなく、呼び出し元からETagを渡すようにするべき?
    fetchBackend()
      .get(`/api/brief/${cidParam}`)
      .notFound(markAsExpected)
      .res(async (res) => {
        const brief = v.parse(ChartBriefSchema(), await res.json());
        setBrief(brief);
        setYtId(brief.ytId);
      })
      .catch((e) => {
        e = captureAndWrap(e, { cid: cidParam });
        notifyHost("onError", String(e));
      });
    fetchBackend()
      .url(`/api/seqFile/${cidParam}/${lvParam}`)
      // .headers({ "X-If-Match": `"${session.brief.etag}"` })
      .get()
      .notFound(markAsExpected)
      .arrayBuffer((buf) => {
        setChartSeq(msgpack.decode(buf) as ChartSeqData);
      })
      .catch((err) => {
        err = captureAndWrap(err, { cid: cidParam });
        notifyHost("onError", String(err));
      });
  }, []);

  // When chart data + YouTube are both ready, send onReady to Host
  useEffect(() => {
    if (chartSeq && ytReady && brief) {
      notifyHost("onReady", null);
    }
  }, [chartSeq, ytReady, brief]);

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
        initChart(
          ...v.parse(v.tuple([CidSchema(), v.number()]), [cid, lvIndex])
        );
      },
      start: ytStart,
      stop: ytStop,
      setVolume: (volume: number) => {
        setYtVolume(v.parse(v.number(), volume));
      },
    } satisfies NikochanEmbedCommands;
    window.nikochanEmbed = embed;
    if (firstInit) {
      console.log(
        `${window.location.href} loaded. See ${window.location.origin}/embed-play/docs/ for usage.`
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
        if (action in embed) {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type, prefer-spread
          (embed[action as keyof NikochanEmbedCommands] as Function).apply(
            null,
            args ?? []
          );
        }
      }
    };

    window.addEventListener("message", handleCommandMessage);
    return () => {
      window.removeEventListener("message", handleCommandMessage);
    };
  }, [initChart, ytStart, ytStop, setYtVolume]);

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
          onStart={ytOnStart}
          onStop={ytOnStop}
          onError={ytOnError}
          fixedSide={embedStyle.youtube?.height ? "height" : "width"}
        />
      )}
    </div>
  );
}
