import { EventEmitter } from "eventemitter3";
import { EventType, eventTypes, LuaExecutorRef } from "./types.js";
import { CursorState } from "./cursor.js";
import { currentChartVer, LevelFreeze, LevelMin } from "../chart.js";
import { LevelForLuaEditLatest } from "../lua/edit.js";
import {
  findBpmIndexFromStep,
  getSignatureState,
  getTimeSec,
  loadLevel,
  NoteInGame,
} from "../seq.js";
import { difficulty } from "../difficulty.js";
import { Step, stepAdd, stepCmp, stepZero } from "../step.js";
import {
  luaAddBpmChange,
  luaDeleteBpmChange,
  luaUpdateBpmChange,
} from "../lua/bpm.js";
import {
  luaAddSpeedChange,
  luaDeleteSpeedChange,
  luaUpdateSpeedChange,
} from "../lua/speed.js";
import { Signature, SignatureWithBarNum, updateBarNum } from "../signature.js";
import {
  luaAddBeatChange,
  luaDeleteBeatChange,
  luaUpdateBeatChange,
} from "../lua/signature.js";
import {
  NoteCommand,
  NoteCommandWithLua,
  RestStepWithLua,
} from "../command.js";
import { luaAddNote, luaDeleteNote, luaUpdateNote } from "../lua/note.js";
import {
  BPMChangeWithTimeSec,
  SpeedChangeWithTimeSec,
  updateBpmTimeSec,
} from "../bpm.js";

export class LevelEditing extends EventEmitter<EventType> {
  // これは親のChartEditingと同期
  #offset: () => number;
  index: number = null!;

  // エディタ内でlevelを一意に識別するid (Reactのkeyに使う)
  static #localCount = 0;
  localId: number;

  #luaExecutorRef: LuaExecutorRef;
  // 以下の編集には updateMeta(), updateFreeze(), updateLua() を使う
  #meta: LevelMin;
  #lua: string[];
  #freeze: {
    notes: NoteCommandWithLua[];
    rest: RestStepWithLua[];
    bpmChanges: BPMChangeWithTimeSec[];
    speedChanges: SpeedChangeWithTimeSec[];
    signature: SignatureWithBarNum[];
  };

  #lastValidLua: string[];
  #luaEditorValue: string;
  #luaEditorDebounceTimeout: ReturnType<typeof setTimeout> | null = null;
  // chartState.tsでsessionからの復元時にセットし、luaEditorの初期化に使う
  luaEditorInitialUndoManager: object | null = null;

  // updateLuaに渡された過去のluaコードをいくつか保持し、同一なら再実行しない
  // undoManagerの大きさ(現在は20)よりちょっと大きくしておく
  static readonly luaCacheLength = 25;
  #luaCache: string[] = [];
  #luaResultCache = new Map<string, LevelFreeze>();

  constructor(
    min: Readonly<LevelMin>,
    freeze: Readonly<LevelFreeze>,
    lua: readonly string[],
    parentEmit: (type: EventType) => void,
    offset: () => number,
    luaExecutorRef: LuaExecutorRef
  ) {
    super();
    for (const type of eventTypes) {
      this.on(type, () => parentEmit(type));
    }
    this.localId = ++LevelEditing.#localCount;
    this.#offset = offset;
    this.#luaExecutorRef = luaExecutorRef;

    this.#meta = JSON.parse(JSON.stringify(min));
    this.#lua = [...lua];
    this.#lastValidLua = [...lua];
    this.#luaEditorValue = lua.join("\n");
    this.#freeze = JSON.parse(JSON.stringify(freeze));
    const { bpm, speed } = updateBpmTimeSec(
      this.#freeze.bpmChanges,
      this.#freeze.speedChanges
    );
    this.#freeze.bpmChanges = bpm;
    this.#freeze.speedChanges = speed!;
    this.#freeze.signature = updateBarNum(this.#freeze.signature);

    // 以下はupdateFreeze()内で初期化される
    this.#seqNotes = [];
    this.#difficulty = 0;
    this.#maxHitNum = 0;
    this.#lengthSec = 0;
    this.#ytDuration = 0;
    this.#barLines = [];

    this.#current = new CursorState(
      -offset(),
      this.#freeze,
      this.#lua,
      (type) => this.emit(type)
    );

    this.#resetYTEnd();
    this.updateMeta({});
    this.updateFreeze({});
  }

  #luaEditData(): LevelForLuaEditLatest {
    return JSON.parse(
      JSON.stringify({
        ...this.#freeze,
        lua: this.#lua,
      } satisfies LevelForLuaEditLatest)
    );
  }

  updateMeta(newMeta: Partial<Omit<LevelMin, "lua">>) {
    this.#meta = { ...this.#meta, ...newMeta };
    if ("ytEnd" in newMeta) {
      this.#resetYTEnd();
    }
    if ("snapDivider" in newMeta) {
      this.#current.reset(
        this.#current.timeSec,
        this.#meta.snapDivider,
        this.#freeze,
        this.#lua
      );
    }
    this.emit("rerender");
    if (Object.keys(newMeta).some((key) => key !== "snapDivider")) {
      this.emit("change");
    }
  }
  updateFreeze(newFreeze: Partial<LevelFreeze>) {
    if (newFreeze.notes) {
      this.#freeze.notes = newFreeze.notes;
    }
    if (newFreeze.rest) {
      this.#freeze.rest = newFreeze.rest;
    }
    if (newFreeze.bpmChanges || newFreeze.speedChanges) {
      const { bpm, speed } = updateBpmTimeSec(
        newFreeze.bpmChanges ?? this.#freeze.bpmChanges,
        newFreeze.speedChanges ?? this.#freeze.speedChanges
      );
      this.#freeze.bpmChanges = bpm;
      this.#freeze.speedChanges = speed!;
    }
    if (newFreeze.signature) {
      this.#freeze.signature = updateBarNum(newFreeze.signature);
    }
    this.#current.reset(
      this.#current.timeSec,
      this.#meta.snapDivider,
      this.#freeze,
      this.#lua
    );
    this.#resetBarLines();
    this.#resetSeqNotes();
    this.#resetDifficulty();
    this.#resetLengthSec();
    this.#resetMaxHitNum();
    this.emit("rerender");
    this.emit("change");
  }
  async updateLua(lua: string[], fromLuaEditor: boolean = false) {
    const luaCode = lua.join("\n");
    this.#lua = lua;
    if (!fromLuaEditor) {
      this.#luaEditorValue = luaCode;
      this.emit("rerender");
    }
    this.#luaExecutorRef.current.abortExec();
    let levelFreezed: LevelFreeze | null = null;
    if (luaCode.trim()) {
      // なぜか空文字列が渡される瞬間があるっぽい?
      if (this.#luaCache.includes(luaCode)) {
        levelFreezed = this.#luaResultCache.get(luaCode)!;
      } else {
        levelFreezed = (
          await this.#luaExecutorRef.current.exec(luaCode, this.index, {
            catchError: true,
            needReturnValue: false,
          })
        ).levelFreezed;
        if (levelFreezed) {
          this.#luaResultCache.set(luaCode, levelFreezed);
          this.#luaCache.push(luaCode);
          if (this.#luaCache.length > LevelEditing.luaCacheLength) {
            this.#luaResultCache.delete(this.#luaCache.shift()!);
          }
        }
      }
    }
    if (levelFreezed) {
      this.#lastValidLua = lua;
      this.updateFreeze(levelFreezed);
    } else {
      if (this.#lua === lua) {
        // 変更をrevert
        this.#lua = this.#lastValidLua;
      } else {
        // abortされ、すでに別のコードでupdateLuaが呼ばれている場合、何もしない
      }
    }
  }
  _manualLuaUpdateForTesting(lua: string[]) {
    this.#lua = lua;
  }

  get luaEditorValue() {
    return this.#luaEditorValue;
  }
  setLuaEditorValue(lua: string, inCodeEditor: boolean) {
    if (this.#luaEditorValue !== lua) {
      this.#luaEditorValue = lua;
      if (this.#luaEditorDebounceTimeout !== null) {
        clearTimeout(this.#luaEditorDebounceTimeout);
      }
      // これが呼ばれるのは、ユーザーが直接コードを編集した場合だけでなく、undoボタンを押した時なども含まれる。
      // コードエディター以外でundoボタンを押した場合には、他の編集機能と同様、即時コードを実行して反映する。
      if (inCodeEditor) {
        this.#luaEditorDebounceTimeout = setTimeout(() => {
          this.updateLua(lua.split("\n"), true);
        }, 500);
      } else {
        this.updateLua(lua.split("\n"), true);
      }
      this.emit("rerender");
    }
  }

  get meta() {
    return { ...this.#meta } as const;
  }
  get freeze() {
    return { ...this.#freeze } as const;
  }
  get lua() {
    return [...this.#lua] as const;
  }

  #seqNotes: NoteInGame[];
  #resetSeqNotes() {
    this.#seqNotes = loadLevel(this.#freeze, this.#meta, {
      offset: this.#offset(),
      ver: currentChartVer,
      // notesをリセットするためだけなので、メタデータは必要ない
      title: "",
      composer: "",
      chartCreator: "",
      ytId: "",
    }).notes.map((n) => ({
      ...n,
      done: 0,
      bigDone: false,
    }));
  }
  get seqNotes() {
    return [...this.#seqNotes] as const;
  }

  #difficulty: number;
  #resetDifficulty() {
    this.#difficulty = difficulty(this.freeze, this.#meta.type);
  }
  get difficulty() {
    return this.#difficulty;
  }

  #maxHitNum: number;
  #resetMaxHitNum() {
    let prevStep: Step = { fourth: -1, numerator: 0, denominator: 4 };
    this.#maxHitNum = 1;
    let hitNum = 0;
    for (let i = 0; i < this.#freeze.notes.length; i++) {
      const n = this.#freeze.notes[i];
      if (stepCmp(prevStep, n.step) < 0) {
        prevStep = n.step;
        hitNum = 1;
        continue;
      } else if (stepCmp(prevStep, n.step) == 0) {
        hitNum++;
        this.#maxHitNum = Math.max(hitNum, this.#maxHitNum);
      }
    }
  }
  get maxHitNum() {
    return this.#maxHitNum;
  }

  #lengthSec: number;
  #resetLengthSec() {
    this.#lengthSec = this.#offset();
    if (this.#freeze.notes.length > 0) {
      this.#lengthSec =
        getTimeSec(this.#freeze.bpmChanges, this.#freeze.notes.at(-1)!.step) +
        this.#offset();
    }
    this.#resetYTEnd();
    this.emit("rerender");
  }
  get lengthSec() {
    return this.#lengthSec;
  }
  #ytDuration: number;
  setYTDuration(duration: number) {
    if (this.#ytDuration !== duration) {
      this.#ytDuration = duration;
      this.#resetYTEnd();
      this.emit("rerender");
    }
  }
  get ytDuration() {
    return this.#ytDuration;
  }
  #resetYTEnd() {
    if (
      this.#meta.ytEnd === "note" &&
      this.#meta.ytEndSec !== this.#lengthSec
    ) {
      this.updateMeta({ ytEndSec: this.#lengthSec });
    }
    if (this.#meta.ytEnd === "yt" && this.#meta.ytEndSec !== this.#ytDuration) {
      this.updateMeta({ ytEndSec: this.#ytDuration });
    }
    if (
      typeof this.#meta.ytEnd === "number" &&
      this.#meta.ytEndSec !== this.#meta.ytEnd
    ) {
      this.updateMeta({ ytEndSec: this.#meta.ytEnd });
    }
  }

  // それぞれの小節線位置のコード内での行番号
  #barLines: { barNum: number; luaLine: number }[];
  #resetBarLines() {
    const barLines: { barNum: number; luaLine: number }[] = [];
    let step = stepZero();
    const lastRest = this.#freeze.rest.at(this.#freeze.rest.length - 1)?.begin;
    while (lastRest !== undefined && stepCmp(step, lastRest) <= 0) {
      const ss = getSignatureState(this.#freeze.signature, step);
      if (stepCmp(ss.offset, stepZero()) === 0) {
        const luaLine = Math.min(
          this.#freeze.notes.find((n) => stepCmp(n.step, step) >= 0)?.luaLine ??
            Infinity,
          this.#freeze.bpmChanges.find((b) => stepCmp(b.step, step) >= 0)
            ?.luaLine ?? Infinity,
          this.#freeze.speedChanges.find((s) => stepCmp(s.step, step) >= 0)
            ?.luaLine ?? Infinity,
          this.#freeze.signature.find((s) => stepCmp(s.step, step) >= 0)
            ?.luaLine ?? Infinity,
          this.#freeze.rest.find((r) => stepCmp(r.begin, step) >= 0)?.luaLine ??
            Infinity
        );
        if (Number.isFinite(luaLine)) {
          barLines.push({
            barNum: ss.barNum + 1,
            luaLine,
          });
        }
      }
      step = stepAdd(step, { fourth: 0, numerator: 1, denominator: 4 });
    }
    this.#barLines = barLines;
    this.emit("rerender");
  }
  get barLines() {
    return [...this.#barLines] as const;
  }

  #current: CursorState;
  setCurrentTimeWithoutOffset(
    timeSecWithoutOffset: number,
    snapDivider?: number
  ) {
    const timeSec = timeSecWithoutOffset - this.#offset();
    if (snapDivider !== undefined) {
      this.updateMeta({ snapDivider });
    }
    if (this.#current.timeSec != timeSec) {
      this.#current.reset(
        timeSec,
        this.#meta.snapDivider,
        this.#freeze,
        this.#lua
      );
    }
  }

  selectNextNote() {
    if (this.#current.noteIndex !== undefined) {
      this.#current.setNoteIndex(this.#current.noteIndex + 1);
    }
  }
  selectPrevNote() {
    if (this.#current.noteIndex !== undefined) {
      this.#current.setNoteIndex(this.#current.noteIndex - 1);
    }
  }
  get current() {
    return this.#current;
  }

  get currentNote() {
    if (this.#current.noteIndex !== undefined && this.#current.noteIndex >= 0) {
      return this.#freeze.notes.at(this.#current.noteIndex);
    } else {
      return undefined;
    }
  }
  get currentNoteEditable() {
    return !!this.currentNote && this.currentNote.luaLine !== null;
  }
  get nextNote() {
    if (this.#current.noteIndex !== undefined) {
      return this.#freeze.notes.at(this.#current.noteIndex + 1);
    } else {
      return undefined;
    }
  }
  get prevNote() {
    if (this.#current.noteIndex !== undefined && this.#current.noteIndex >= 1) {
      return this.#freeze.notes.at(this.#current.noteIndex - 1);
    } else {
      return undefined;
    }
  }
  get currentSeqNote() {
    if (this.#current.noteIndex !== undefined && this.#current.noteIndex >= 0) {
      return this.seqNotes.at(this.#current.noteIndex);
    } else {
      return undefined;
    }
  }
  get currentBpmChange() {
    return this.#freeze.bpmChanges.at(this.#current.bpmIndex);
  }
  get currentBpm() {
    return this.currentBpmChange?.bpm;
  }
  get currentBpmEditable() {
    return !!this.currentBpmChange && this.currentBpmChange.luaLine !== null;
  }
  get prevBpmChange() {
    return this.#current.bpmIndex > 0
      ? this.#freeze.bpmChanges.at(this.#current.bpmIndex - 1)
      : undefined;
  }
  get prevBpm() {
    return this.prevBpmChange?.bpm;
  }
  findBpmChangeFromStep(s: Step) {
    const i = findBpmIndexFromStep(this.#freeze.bpmChanges, s);
    return this.#freeze.bpmChanges.at(i);
  }
  get currentSpeedChange() {
    return this.#freeze.speedChanges.at(this.#current.speedIndex);
  }
  get currentSpeed() {
    return this.currentSpeedChange?.bpm;
  }
  get currentSpeedInterp() {
    return this.currentSpeedChange?.interp;
  }
  get currentSpeedEditable() {
    return (
      !!this.currentSpeedChange && this.currentSpeedChange.luaLine !== null
    );
  }
  get prevSpeedChange() {
    return this.#current.speedIndex > 0
      ? this.#freeze.speedChanges.at(this.#current.speedIndex - 1)
      : undefined;
  }
  get prevSpeed() {
    return this.prevSpeedChange?.bpm;
  }
  get nextSpeedChange() {
    return this.#freeze.speedChanges.at(this.#current.speedIndex + 1);
  }
  get nextSpeed() {
    return this.nextSpeedChange?.bpm;
  }
  get nextSpeedInterp() {
    return this.nextSpeedChange?.interp;
  }
  findSpeedChangeFromStep(s: Step) {
    const i = findBpmIndexFromStep(this.#freeze.speedChanges, s);
    return this.#freeze.speedChanges.at(i);
  }
  get currentSignature() {
    return this.#freeze.signature.at(this.#current.signatureIndex);
  }
  get currentSignatureEditable() {
    return !!this.currentSignature && this.currentSignature.luaLine !== null;
  }
  get prevSignature() {
    return this.#current.signatureIndex > 0
      ? this.#freeze.signature.at(this.#current.signatureIndex - 1)
      : undefined;
  }
  findSignatureFromStep(s: Step) {
    const i = findBpmIndexFromStep(this.#freeze.signature, s);
    if (i !== undefined) {
      return this.#freeze.signature.at(i);
    }
  }
  get bpmChangeHere() {
    const currentBpmStep = this.#freeze.bpmChanges.at(
      this.#current.bpmIndex
    )?.step;
    return currentBpmStep && stepCmp(currentBpmStep, this.#current.step) === 0;
  }
  get speedChangeHere() {
    const currentSpeedStep = this.#freeze.speedChanges.at(
      this.#current.speedIndex
    )?.step;
    return (
      currentSpeedStep && stepCmp(currentSpeedStep, this.#current.step) === 0
    );
  }
  get signatureChangeHere() {
    const currentSignatureStep = this.#freeze.signature.at(
      this.#current.signatureIndex
    )?.step;
    return (
      currentSignatureStep &&
      stepCmp(currentSignatureStep, this.#current.step) === 0
    );
  }
  changeBpm(bpm: number | null, speed: number | null, interp: boolean) {
    let newLevel = this.#luaEditData();
    if (bpm !== null) {
      newLevel =
        luaUpdateBpmChange(newLevel, this.#current.bpmIndex, bpm) ?? newLevel;
    }
    if (speed !== null) {
      newLevel =
        luaUpdateSpeedChange(
          newLevel,
          this.#current.speedIndex,
          speed,
          interp
        ) ?? newLevel;
    }
    this.updateFreeze(newLevel);
    void this.updateLua(newLevel.lua);
  }
  changeSignature(s: Signature) {
    let newLevel = this.#luaEditData();
    newLevel =
      luaUpdateBeatChange(newLevel, this.#current.signatureIndex, s) ??
      newLevel;
    this.updateFreeze(newLevel);
    void this.updateLua(newLevel.lua);
  }
  toggleBpmChangeHere(bpm: boolean | null, speed: boolean | null) {
    let newLevel = this.#luaEditData();
    if (bpm !== null) {
      if (bpm && !this.bpmChangeHere) {
        newLevel =
          luaAddBpmChange(newLevel, {
            step: this.#current.step,
            bpm: this.currentBpm || 120,
            timeSec: this.#current.timeSec,
          }) ?? newLevel;
      } else if (!bpm && this.bpmChangeHere) {
        newLevel =
          luaDeleteBpmChange(newLevel, this.#current.bpmIndex) ?? newLevel;
      }
    }
    if (speed !== null) {
      if (speed && !this.speedChangeHere) {
        newLevel =
          luaAddSpeedChange(newLevel, {
            step: this.#current.step,
            bpm: this.currentSpeed || 120,
            timeSec: this.#current.timeSec,
          }) ?? newLevel;
      } else if (!speed && this.speedChangeHere) {
        newLevel =
          luaDeleteSpeedChange(newLevel, this.#current.speedIndex) ?? newLevel;
      }
    }
    this.updateFreeze(newLevel);
    void this.updateLua(newLevel.lua);
  }
  toggleSignatureChangeHere() {
    if (stepCmp(this.#current.step, stepZero()) > 0 && this.currentSignature) {
      let newLevel = this.#luaEditData();
      if (this.signatureChangeHere) {
        newLevel =
          luaDeleteBeatChange(newLevel, this.#current.signatureIndex) ??
          newLevel;
      } else {
        newLevel =
          luaAddBeatChange(newLevel, {
            step: this.#current.step,
            offset: this.#current.signatureState.offset,
            bars: this.currentSignature.bars,
            barNum: 0,
          }) ?? newLevel;
      }
      this.updateFreeze(newLevel);
      void this.updateLua(newLevel.lua);
    }
  }

  get canAddNote() {
    return (
      this.#current.notesCountInStep === undefined ||
      !(
        (this.#meta.type === "Single" && this.#current.notesCountInStep >= 1) ||
        (this.#meta.type === "Double" && this.#current.notesCountInStep >= 2)
      )
    );
  }
  addNote(n: NoteCommand) {
    let newLevel: LevelForLuaEditLatest | null = this.#luaEditData();
    newLevel = luaAddNote(newLevel, n, this.#current.step);
    if (newLevel !== null) {
      // 追加したnoteは同じ時刻の音符の中でも最後
      this.updateFreeze(newLevel);
      this.#current.setNoteIndex(this.#current.notesIndexEnd! - 1);
      void this.updateLua(newLevel.lua);
    }
  }
  deleteNote() {
    if (this.#current.noteIndex !== undefined) {
      let newLevel: LevelForLuaEditLatest | null = this.#luaEditData();
      newLevel = luaDeleteNote(newLevel, this.#current.noteIndex);
      if (newLevel !== null) {
        this.updateFreeze(newLevel);
        void this.updateLua(newLevel.lua);
      }
    }
  }
  updateNote(n: NoteCommand) {
    if (this.#current.noteIndex !== undefined) {
      let newLevel: LevelForLuaEditLatest | null = this.#luaEditData();
      newLevel = luaUpdateNote(newLevel, this.#current.noteIndex, n);
      if (newLevel !== null) {
        this.updateFreeze(newLevel);
        void this.updateLua(newLevel.lua);
      }
    }
  }
}
