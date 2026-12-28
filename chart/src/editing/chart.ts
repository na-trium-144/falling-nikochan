import { EventEmitter } from "eventemitter3";
import { EventType, LuaExecutorRef } from "./types.js";
import { LevelEditing } from "./level.js";
import {
  ChartEdit,
  currentChartVer,
  LevelFreeze,
  LevelMin,
  numEvents,
} from "../chart.js";
import { CopyBuffer } from "../legacy/chart15.js";
import { stepZero } from "../step.js";
import { defaultCopyBufferObj, InitNoteStyle } from "../command.js";

export interface CurrentPasswd {
  ph: string | null;
  pbypass: string | null;
}
export class ChartEditing extends EventEmitter<EventType> {
  #offset: number;
  #luaExecutorRef: LuaExecutorRef;
  #meta: {
    published: boolean;
    ytId: string;
    title: string;
    composer: string;
    chartCreator: string;
  };
  #levels: LevelEditing[] = []; // 変更時にはindexの再設定が必要なので、直接アクセスせずsetterを使うこと
  #currentLevelIndex: number | undefined; // 範囲外にはせず、levelsが空の場合undefined
  #copyBuffer: CopyBuffer;
  #zoom: number;
  readonly #locale: string;
  #convertedFrom: number;
  #hasChange: boolean;
  #numEvents: number;
  // 新規譜面はundefined 保存で変わる
  #cid: string | undefined;
  // fetchに成功したらセット、
  // 以降保存のたびにこれを使ってpostし、新しいパスワードでこれを上書き
  #currentPasswd: CurrentPasswd;
  // 新しいパスワード
  #changePasswd: string | null;

  constructor(
    obj: ChartEdit,
    options: {
      luaExecutorRef: LuaExecutorRef;
      locale: string;
      cid: string | undefined;
      currentPasswd?: CurrentPasswd;
      convertedFrom?: number;
      currentLevelIndex?: number;
      hasChange?: boolean;
      undoManager?: unknown[];
    }
  ) {
    super();
    this.#luaExecutorRef = options.luaExecutorRef;

    this.#locale = options.locale;
    this.#convertedFrom = options.convertedFrom ?? obj.ver;
    this.#cid = options.cid;
    this.#currentPasswd = options.currentPasswd ?? {
      ph: null,
      pbypass: null,
    };
    this.#changePasswd = null;

    this.#offset = obj.offset;
    this.#meta = {
      published: obj.published,
      ytId: obj.ytId,
      title: obj.title,
      composer: obj.composer,
      chartCreator: obj.chartCreator,
    };
    this.#setLevels(
      obj.levelsMeta.map(
        (_, i) =>
          new LevelEditing(
            obj.levelsMeta[i],
            obj.levelsFreeze[i],
            obj.lua[i],
            (type) => this.emit(type),
            () => this.#offset,
            this.#luaExecutorRef
          )
      )
    );
    this.#levels.forEach((l, i) => {
      if (typeof options.undoManager?.[i] === "object") {
        l.luaEditorInitialUndoManager = options.undoManager[i];
      }
    });

    this.#copyBuffer = { ...obj.copyBuffer };
    this.#zoom = obj.zoom;
    this.#currentLevelIndex =
      options.currentLevelIndex ?? (this.levels.length >= 1 ? 0 : undefined);

    this.#hasChange = options.hasChange ?? false;
    this.#numEvents = numEvents(this.toObject());
    this.on("change", () => {
      this.#hasChange = true;
      this.#numEvents = numEvents(this.toObject());
    });
  }
  resetOnSave(cid: string, passwd: CurrentPasswd) {
    this.#convertedFrom = currentChartVer;
    this.#hasChange = false;
    this.#currentPasswd = passwd;
    this.#changePasswd = null;
    this.#cid = cid;
    this.emit("rerender");
  }
  toObject(): ChartEdit {
    return {
      falling: "nikochan",
      ver: currentChartVer,
      offset: this.#offset,
      locale: this.#locale,
      ...this.#meta,
      levelsMeta: this.levels.map((l) => l.meta),
      lua: this.levels.map((l) => [...l.lua]),
      levelsFreeze: this.levels.map((l) => ({
        ...l.freeze,
        bpmChanges: l.freeze.bpmChanges.map((c) => ({
          step: c.step,
          bpm: c.bpm,
          luaLine: c.luaLine,
        })),
        speedChanges: l.freeze.speedChanges.map((c) => ({
          step: c.step,
          bpm: c.bpm,
          interp: c.interp,
          luaLine: c.luaLine,
        })),
        signature: l.freeze.signature.map((s) => ({
          step: s.step,
          offset: s.offset,
          bars: s.bars,
          luaLine: s.luaLine,
        })),
      })),
      copyBuffer: this.#copyBuffer,
      changePasswd: this.#changePasswd,
      zoom: this.#zoom,
    };
  }

  get meta() {
    return { ...this.#meta } as const;
  }
  get numEvents() {
    return this.#numEvents;
  }
  get levels() {
    return this.#levels as readonly LevelEditing[];
  }
  #setLevels(levels: LevelEditing[]) {
    this.#levels = levels;
    this.#levels.forEach((l, i) => (l.index = i));
  }
  get currentLevel() {
    if (this.#currentLevelIndex !== undefined) {
      return this.levels[this.#currentLevelIndex];
    } else {
      return undefined;
    }
  }
  addLevel(level: {
    min: Readonly<LevelMin>;
    lua: readonly string[];
    freeze: Readonly<LevelFreeze>;
  }) {
    if (this.#currentLevelIndex === undefined) {
      this.#currentLevelIndex = this.levels.length;
    } else {
      this.#currentLevelIndex = this.#currentLevelIndex + 1;
    }
    this.#setLevels([
      ...this.levels.slice(0, this.#currentLevelIndex),
      new LevelEditing(
        level.min,
        level.freeze,
        level.lua,
        (type) => this.emit(type),
        () => this.#offset,
        this.#luaExecutorRef
      ),
      ...this.levels.slice(this.#currentLevelIndex),
    ]);
    this.emit("rerender");
    this.emit("change");
    this.emit("levelIndex");
  }
  deleteLevel() {
    if (this.#currentLevelIndex !== undefined && this.levels.length > 0) {
      this.#setLevels([
        ...this.levels.slice(0, this.#currentLevelIndex),
        ...this.levels.slice(this.#currentLevelIndex + 1),
      ]);
      if (this.levels.length === 0) {
        this.#currentLevelIndex = undefined;
      } else if (this.#currentLevelIndex >= this.levels.length) {
        this.#currentLevelIndex = this.levels.length - 1;
      }
      this.emit("rerender");
      this.emit("change");
      this.emit("levelIndex");
    }
  }
  moveLevelUp() {
    if (this.#currentLevelIndex !== undefined && this.#currentLevelIndex > 0) {
      const idx = this.#currentLevelIndex;
      this.#setLevels([
        ...this.levels.slice(0, idx - 1),
        this.levels[idx],
        this.levels[idx - 1],
        ...this.levels.slice(idx + 1),
      ]);
      this.#currentLevelIndex = idx - 1;
      this.emit("rerender");
      this.emit("change");
      this.emit("levelIndex");
    }
  }
  moveLevelDown() {
    if (
      this.#currentLevelIndex !== undefined &&
      this.#currentLevelIndex < this.levels.length - 1
    ) {
      const idx = this.#currentLevelIndex;
      this.#setLevels([
        ...this.levels.slice(0, idx),
        this.levels[idx + 1],
        this.levels[idx],
        ...this.levels.slice(idx + 2),
      ]);
      this.#currentLevelIndex = idx + 1;
      this.emit("rerender");
      this.emit("change");
      this.emit("levelIndex");
    }
  }
  get currentLevelIndex() {
    return this.#currentLevelIndex;
  }
  setCurrentLevelIndex(index: number) {
    if (index >= 0 && index < this.levels.length) {
      this.#currentLevelIndex = index;
      this.emit("rerender");
      this.emit("levelIndex");
    }
  }
  get offset() {
    return this.#offset;
  }
  get convertedFrom() {
    return this.#convertedFrom;
  }
  get hasChange() {
    return this.#hasChange;
    // constructorで"change"イベント時にtrueになるようコールバックを設定している
  }
  get cid() {
    return this.#cid;
  }
  get currentPasswd() {
    return this.#currentPasswd;
  }
  get changePasswd() {
    return this.#changePasswd;
  }
  setChangePasswd(pw: string | null) {
    if (!pw) {
      pw = null;
    }
    this.#changePasswd = pw;
    this.emit("rerender");
    this.emit("change");
  }

  setOffset(ofs: number) {
    const oldOffset = this.#offset;
    this.#offset = ofs;
    for (const level of this.levels) {
      level.setCurrentTimeWithoutOffset(level.current.timeSec + oldOffset);
    }
    this.emit("rerender");
    this.emit("change");
  }
  setCurrentTimeWithoutOffset(timeSecWithoutOffset: number) {
    for (const level of this.levels) {
      level.setCurrentTimeWithoutOffset(timeSecWithoutOffset);
    }
  }
  setYTDuration(duration: number) {
    for (const level of this.levels) {
      level.setYTDuration(duration);
    }
  }

  copyNote(copyIndex: number) {
    if (this.currentLevel?.currentNote) {
      this.#copyBuffer[String(copyIndex)] = [
        this.currentLevel.currentNote!.hitX,
        this.currentLevel.currentNote!.hitVX,
        this.currentLevel.currentNote!.hitVY,
        this.currentLevel.currentNote!.big,
        this.currentLevel.currentNote!.fall,
      ];
      this.emit("rerender");
      // dataに変化があるが、changeは呼ばない
    }
  }
  resetInitNote(initNoteStyle: InitNoteStyle) {
    this.#copyBuffer["0"] = defaultCopyBufferObj(initNoteStyle)["0"];
    this.emit("rerender");
  }
  pasteNote(copyIndex: number, forceAdd: boolean = false) {
    if (this.#copyBuffer[String(copyIndex)] && this.currentLevel) {
      const note = {
        hitX: this.#copyBuffer[String(copyIndex)]![0],
        hitVX: this.#copyBuffer[String(copyIndex)]![1],
        hitVY: this.#copyBuffer[String(copyIndex)]![2],
        big: this.#copyBuffer[String(copyIndex)]![3],
        fall: this.#copyBuffer[String(copyIndex)]![4],
        step: stepZero(),
        longFrom: [],
      };
      if (this.currentLevel?.currentNote && !forceAdd) {
        this.currentLevel.updateNote(note);
      } else {
        this.currentLevel.addNote(note);
      }
    }
  }
  hasCopyBuf(copyIndex: number) {
    return !!this.#copyBuffer[String(copyIndex)];
  }

  get zoom() {
    return this.#zoom;
  }
  setZoom(zoom: number) {
    this.#zoom = zoom;
    this.emit("rerender");
    // dataに変化があるが、changeは呼ばない
  }

  updateMeta(
    newMeta: Partial<{
      published: boolean;
      ytId: string;
      title: string;
      composer: string;
      chartCreator: string;
    }>
  ) {
    this.#meta = { ...this.#meta, ...newMeta };
    this.emit("rerender");
    this.emit("change");
  }
}
