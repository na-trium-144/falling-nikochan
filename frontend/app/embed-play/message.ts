export interface NikochanEmbedCommands {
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
   * {@link NikochanEmbedEvents.onStart} will be sent when it actually started.
   */
  start(): void;
  /**
   * Stop the game.
   *
   * {@link NikochanEmbedEvents.onStop} will be sent when it actually stopped.
   */
  stop(): void;
  setVolume(volume: number): void;
}

export interface NikochanEmbedEvents {
  onLoaded: null;
  /**
   * Sent when chart data + YouTube are both ready
   */
  onReady: null;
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

export interface ScoreData {
  judgeCount: [number, number, number, number]; // [good, ok, bad, miss]
  notesTotal: number;
  bigCount: number;
  bigMiss: number;
  bigTotal: number;
  bonusSum: number;
  bonusTotal: number;
  chain: number;
}

export interface JudgeEvent {
  noteId: number;
  judge: 1 | 2 | 3 | 4 | 5;
  late: number;
  bigHit: boolean;
  thisChain: number;
  score: ScoreData;
}
