export interface NikochanEmbedCommands {
  /**
   * Set display style of the page.
   */
  style(style: EmbedStyle): void;
  /**
   * Initialize chart data
   *
   * @param cid - chart id
   * @param lvIndex - index of the selected level
   */
  init(cid: string, lvIndex: number): void;
  /**
   * Start the game if not started.
   *
   * {@link NikochanEmbedEvents.onStart} will be sent when youtube playback actually started.
   */
  start(): void;
  /**
   * Stop the game.
   *
   * {@link NikochanEmbedEvents.onStop} will be sent immidiately, before the youtube playback stops.
   */
  stop(): void;
  setVolume(volume: number): void;
}

export interface NikochanEmbedEvents {
  onLoaded: null;
  /**
   * Sent when chart data + YouTube are both ready
   */
  onReady: ReadyEvent;
  /**
   * Sent when the game started.
   */
  onStart: null;
  /**
   * Sent when the game stopped before chart finished.
   */
  onStop: null;
  /**
   * Synchronize current time (from the chart start).
   *
   * Sent every 200ms for a while after starting, and every 1s thereafter.
   */
  onTimeUpdate: number;
  onJudge: JudgeEvent;
  /**
   * Sent when the game finished and stopped.
   */
  onFinish: ScoreData;
  onError: string;
}

export interface EmbedStyle {
  /**
   * Background color of the page
   *
   * @defaultValue transparent
   */
  background?: string;
  /**
   * Position and the size of youtube embed.
   * Number (in px) or string that represent length in CSS.
   *
   * @defaultValue { top: 0, right: 0, width: "33vw" }
   */
  youtube?: {
    top?: number | string;
    bottom?: number | string;
    left?: number | string;
    right?: number | string;
    width?: number | string;
    height?: number | string;
  };
}

export interface ScoreData {
  judgeCount: [number, number, number, number, number]; // [good, ok, bad, miss]
  notesTotal: number;
  bigCount: number;
  bigMiss: number;
  bigTotal: number;
  bonusSum: number;
  bonusTotal: number;
  chain: number;
  maxChain: number;
}

export interface ReadyEvent {
  notesTotal: number;
  bigTotal: number;
  bonusTotal: number;
}

export interface JudgeEvent {
  noteId: number;
  judge: 1 | 2 | 3 | 4 | 5;
  late: number;
  bigHit: boolean;
  thisChain: number;
  score: ScoreData;
}
