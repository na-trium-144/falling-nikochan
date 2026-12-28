/*
v8現在、譜面データを表す形式は以下の通り
Chart〜 は複数レベルを含むデータ、 Level〜 は単一レベルのデータ

chartFormat/ 内の定義
(Min, Edit, Play は型名にそれぞれバージョン番号がつき、legacy/ 以下にバージョンごとに定義が置かれる)

* ChartBrief: /share 内や /api/brief などで情報表示に使われる
  * Edit -> Brief: createBrief(chart)
  * EntryCompressed -> Brief: entryToBrief(chart)
* ChartMin: ローカル保存に使われる、情報量を失わない最小サイズの形式
  * 旧バージョンからの変換: convertTo14Min(chart)
  * Edit -> Min: convertToMin14(chart)
* ChartEdit: 譜面の編集時と、 /api/chartFile の送受信に使われる
  * 旧バージョンからの変換: convertTo14(chart)
  * Min -> Edit: (await luaExec(level.lua.join("\n"))).levelFreezed
  * Entry -> Edit: entryToChart(chart)
* ChartSeqData, Note: プレイ時の譜面データ (/api/seqFile で使われる)
  * Chart -> SeqData: loadChart(chart, lvIndex)

route/ 内の定義

* ChartEntry, ChartLevelCore: データベースにアクセスする際の中間形式
  * Edit -> Entry: chartToEntry(chart)
  * EntryCompressed -> Entry: unzipEntry(entry)
* ChartEntryCompressed: データベース内の形式
  * Entry -> EntryCompressed: zipEntry(entry)

*/

import * as v from "valibot";
import { difficulty } from "./difficulty.js";
import { luaAddBpmChange } from "./lua/bpm.js";
import { luaAddBeatChange } from "./lua/signature.js";
import { luaAddSpeedChange } from "./lua/speed.js";
import { stepZero, stepSimplify } from "./step.js";
import { defaultCopyBufferObj, InitNoteStyle, NoteCommand } from "./command.js";
import {
  Chart13Edit,
  ChartEditSchema13,
  ChartUntil13Min,
  Level13Freeze,
} from "./legacy/chart13.js";
import {
  Chart14Edit,
  Chart14Min,
  ChartEditSchema14,
  ChartMinSchema14,
  convertTo14Min,
  convertToMin14,
} from "./legacy/chart14.js";
import { LevelForLuaEditLatest } from "./lua/edit.js";
import {
  BPMChange,
  BPMChangeWithLua,
  SpeedChange,
  SpeedChangeWithLua,
  updateBpmTimeSec,
} from "./bpm.js";
import { Signature, SignatureWithLua } from "./signature.js";
import { Level11Freeze } from "./legacy/chart11.js";
import { Chart5, Level5 } from "./legacy/chart5.js";
import { Level9Freeze } from "./legacy/chart9.js";
import { Level8Freeze } from "./legacy/chart8.js";
import { Level7 } from "./legacy/chart7.js";
import { Level6 } from "./legacy/chart6.js";
import { Level4 } from "./legacy/chart4.js";
import {
  Chart15,
  ChartSchema15,
  Level15Freeze,
  Level15Meta,
} from "./legacy/chart15.js";
import { docRefs, Reference, Schema } from "./docSchema.js";
import { maxLv, minLv } from "./apiConfig.js";
import { Chart17, ChartSchema17, ChartUntil17 } from "./legacy/chart17.js";
import {
  Chart20,
  ChartSchema20,
  ChartUntil20,
  ChartUntil20Min,
  convertTo20,
  Level20Freeze,
  LevelFreezeSchema20,
} from "./legacy/chart20.js";

export const YoutubeIdSchema = () =>
  v.pipe(
    v.string(),
    v.regex(/^[a-zA-Z0-9_-]{11}$/, "YouTube video id must be 11 characters")
  );
export const HashSchema = () => v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/));

export const EmptyObj = <
  T extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>,
>() =>
  v.pipe(
    v.strictObject({}),
    v.transform(() => [] as v.InferOutput<T>[]),
    v.description(
      "In request schema, the server also accepts empty object instead of empty array for Lua compatibility. " +
        "You can ignore this schema when specified as the response type in OpenAPI Spec, as the server will always normalize this to an empty array."
    )
  );
export const ArrayOrEmptyObj = <
  T extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>,
>(
  schema: T
) => v.union([v.array(schema), EmptyObj<T>()]);
export function ArrayOrEmptyObjDoc(doc: Schema | Reference): Schema {
  return {
    anyOf: [ArrayDoc(doc), docRefs("EmptyObj")],
  };
}
export function ArrayDoc(doc: Schema | Reference): Schema {
  return {
    type: "array",
    items: doc,
  };
}

// luaコードの実行結果をパースする際nilがundefinedになるので、それも受け付けるようにしている
export const LuaLineSchema = () =>
  v.pipe(
    v.optional(
      v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
      null
    ),
    v.description(
      "A line number corresponding to the Lua code, or null if not editable. " +
        "The first line is 0."
    )
  );
export const CidSchema = () =>
  v.pipe(v.string(), v.regex(/^[0-9]{6}$/, "cid must be 6 digits"));
export const levelTypes = ["Single", "Double", "Maniac"];
export const levelTypesConst = ["Single", "Double", "Maniac"] as const;
export const DifficultySchema = () =>
  v.pipe(v.number(), v.integer(), v.minValue(minLv), v.maxValue(maxLv));
export const ChartBriefSchema = () =>
  v.object({
    ytId: YoutubeIdSchema(),
    title: v.string(),
    composer: v.string(),
    chartCreator: v.string(),
    updatedAt: v.pipe(v.number(), v.description("value from Date.getTime()")),
    published: v.pipe(
      v.boolean(),
      v.description(
        "Whether this chart will be listed in search API. The chart is still accessible by cid even if published:false."
      )
    ),
    locale: v.pipe(
      v.string(),
      v.description(
        "Locale where this chart was created, e.g. 'jp', 'en', " +
          "though this field is currently not used for anything."
      )
    ),
    levels: v.array(
      v.object({
        name: v.string(),
        hash: HashSchema(),
        type: v.picklist(levelTypesConst),
        difficulty: DifficultySchema(),
        noteCount: v.pipe(v.number(), v.integer(), v.minValue(0)),
        bpmMin: v.pipe(v.number(), v.gtValue(0)),
        bpmMax: v.pipe(v.number(), v.gtValue(0)),
        length: v.pipe(
          v.number(),
          v.minValue(0),
          v.description("The length of chart in seconds")
        ),
        // どこかのタイミングでmigrationをミスったか、unlisted:nullのデータがDBに存在している
        unlisted: v.pipe(
          v.nullable(v.boolean()),
          v.description(
            "The level with unlisted:true is completely hidden to the user, " +
              "and the content is not publicly accessible (/api/seqFile returns 423), " +
              "unlike `published` parameter. " +
              "unlisted:null is same as false (default)."
          )
        ),
      })
    ),
  });
export type ChartBrief = v.InferOutput<ReturnType<typeof ChartBriefSchema>>;

export function emptyBrief(): ChartBrief {
  return {
    ytId: "",
    title: "",
    composer: "",
    chartCreator: "",
    updatedAt: 0,
    published: false,
    locale: "",
    levels: [],
  };
}
export const currentChartVer = 20;
// サーバーが受け付ける一番古いバージョン (通常 currentChartVer - 1)
export const supportedChartVer = 17;
// これ以前の譜面データがサーバーにアップロードされている場合に警告を出す。
// ローカルファイル読み込みの場合、14以前のyml,mpkファイルはチェックされるが、15以降のluaファイルのバージョンはチェックしていない。
export const lastIncompatibleVer = 16;
export type ChartEdit = Chart20;
export const ChartSchema = ((...args) =>
  ChartSchema20(...args)) as typeof ChartSchema20;
export type LevelMin = Level15Meta;
export type LevelFreeze = Level20Freeze;
export const LevelFreezeSchema = LevelFreezeSchema20;
export const convertToMin = convertToMin14;

export async function convertToLatest(chart: ChartUntil20): Promise<ChartEdit> {
  if (chart.ver !== 20) chart = await convertTo20(chart as ChartUntil17);
  return chart;
}
/*
サーバーはchartデータをjsonにシリアライズしてから保存しており、
jsonシリアライズ可能ではないinfinityなどが含まれると保存はできて読み込みができないということが起きる。
それを防ぐためjsonシリアライズを通してからバリデーションする。
(TODO)そもそも保存時にjson化すべきでない。
*/
export async function validateChart(chart: ChartUntil20): Promise<ChartEdit> {
  chart = JSON.parse(JSON.stringify(chart));
  if (chart.falling !== "nikochan") throw "not a falling nikochan data";
  chart = await convertToLatest(chart);
  chart satisfies Chart20;
  chart = v.parse(ChartSchema(), chart);
  return { ...chart, ver: currentChartVer };
}
export function validateChartWithoutConvert(chart: ChartUntil20): ChartUntil20 {
  chart = JSON.parse(JSON.stringify(chart));
  if (chart.falling !== "nikochan") throw "not a falling nikochan data";
  switch (chart.ver) {
    case 20:
      chart satisfies Chart20;
      return v.parse(ChartSchema20(), chart);
    case 19:
    case 18:
    case 17:
      chart satisfies Chart17;
      return v.parse(ChartSchema17(), chart);
    case 16:
    case 15:
      chart satisfies Chart15;
      return v.parse(ChartSchema15(), chart);
    case 14:
      chart satisfies Chart14Edit;
      return v.parse(ChartEditSchema14(), chart);
    case 13:
      chart satisfies Chart13Edit;
      return v.parse(ChartEditSchema13(), chart);
    default:
      chart.ver satisfies 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
      throw `chart version too old: ${chart.ver}`;
  }
}
export async function validateChartMin(
  chart: ChartUntil20Min
): Promise<Chart14Min | Chart20> {
  chart = JSON.parse(JSON.stringify(chart));
  if (chart.falling !== "nikochan") throw "not a falling nikochan data";
  if (chart.ver >= 15) {
    if (chart.ver !== 20) chart = await convertTo20(chart as ChartUntil17);
    chart satisfies Chart20;
    chart = v.parse(ChartSchema(), chart);
    return { ...chart, ver: currentChartVer };
  } else {
    if (chart.ver !== 14)
      chart = await convertTo14Min(chart as ChartUntil13Min);
    chart satisfies Chart14Min;
    chart = v.parse(ChartMinSchema14(), chart);
    return { ...chart, ver: 14 };
  }
}

export async function hash(text: string) {
  const msgUint8 = new TextEncoder().encode(text); // (utf-8 の) Uint8Array にエンコードする
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8); // メッセージをハッシュする
  const hashArray = Array.from(new Uint8Array(hashBuffer)); // バッファーをバイト列に変換する
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(""); // バイト列を 16 進文字列に変換する
  return hashHex;
}

/**
 * Calculates hash of a level.
 * This ensures consistent hashing regardless of property order.
 * Normalizes all Step types to ensure fractions are in simplest form.
 * @param level Level13Edit to hash
 * @returns Promise<string> SHA-256 hash in hex format
 */
export async function hashLevel(
  level:
    | Level20Freeze
    | Level15Freeze
    | Level13Freeze
    | Level11Freeze
    | Level9Freeze
    | Level8Freeze
    | Level7
    | Level6
    | Level5
    | Level4
): Promise<string> {
  // Normalize all Step types by simplifying fractions
  const normalizedNotes = level.notes.map(
    (note) =>
      ({
        step: stepSimplify({ ...note.step }),
        big: note.big,
        hitX: note.hitX,
        hitVX: note.hitVX,
        hitVY: note.hitVY,
        fall: "fall" in note ? note.fall : false,
        longFrom: "longFrom" in note ? note.longFrom : [],
      }) satisfies NoteCommand
  );

  const normalizedBpmChanges = level.bpmChanges.map(
    (bpm) =>
      ({
        step: stepSimplify({ ...bpm.step }),
        bpm: bpm.bpm,
      }) satisfies BPMChange
  );

  const normalizedSpeedChanges = level.speedChanges.map(
    (speed) =>
      ({
        step: stepSimplify({ ...speed.step }),
        bpm: speed.bpm,
        interp: "interp" in speed ? speed.interp : false,
      }) satisfies SpeedChange
  );

  const normalizedSignature =
    "signature" in level
      ? level.signature.map(
          (sig) =>
            ({
              step: stepSimplify({ ...sig.step }),
              offset: stepSimplify({ ...sig.offset }),
              bars: sig.bars,
            }) satisfies Signature
        )
      : undefined;

  return await hash(
    JSON.stringify([
      normalizedNotes,
      normalizedBpmChanges,
      normalizedSpeedChanges,
      normalizedSignature,
    ])
  );
}

export function numEvents(
  chart: Chart14Edit | Chart15 | Chart17 | Chart20
): number {
  return chart.levelsFreeze
    .map(
      (l) =>
        l.notes.length +
        l.rest.length +
        l.bpmChanges.length +
        l.speedChanges.length +
        l.signature.length
    )
    .reduce((a, b) => a + b);
}

export function emptyChart(
  locale: string,
  initNoteStyle?: InitNoteStyle
): ChartEdit {
  const { min, freeze, lua } = emptyLevel();
  let chart: ChartEdit = {
    falling: "nikochan",
    ver: currentChartVer,
    levelsMeta: [min],
    lua: [lua],
    levelsFreeze: [freeze],
    offset: 0,
    ytId: "",
    title: "",
    composer: "",
    chartCreator: "",
    changePasswd: null,
    published: false,
    locale,
    copyBuffer: defaultCopyBufferObj(initNoteStyle),
    zoom: 0,
  };
  return chart;
}
// prevLevelからbpmとspeedだけはコピー
export function emptyLevel(
  prevBPM?: BPMChangeWithLua[],
  prevSpeed?: SpeedChangeWithLua[],
  prevSignature?: SignatureWithLua[]
) {
  let levelMin: LevelMin = {
    name: "",
    type: levelTypesConst[0],
    unlisted: false,
    ytBegin: 0,
    ytEnd: "note",
    ytEndSec: 0,
    snapDivider: 4,
  };
  let level: LevelForLuaEditLatest = {
    notes: [],
    rest: [],
    bpmChanges: [],
    speedChanges: [],
    signature: [],
    lua: [],
  };
  if (prevBPM && prevSpeed && prevSignature) {
    for (const change of prevBPM) {
      level = luaAddBpmChange(level, change)!;
    }
    for (const change of prevSpeed) {
      level = luaAddSpeedChange(level, change)!;
    }
    for (const s of prevSignature) {
      level = luaAddBeatChange(level, s)!;
    }
  } else {
    level = luaAddBpmChange(level, {
      bpm: 120,
      step: stepZero(),
      timeSec: 0,
    })!;
    level = luaAddSpeedChange(level, {
      bpm: 120,
      step: stepZero(),
      timeSec: 0,
      interp: false,
    })!;
    level = luaAddBeatChange(level, {
      step: stepZero(),
      offset: stepZero(),
      barNum: 0,
      bars: [[4, 4, 4, 4]],
    })!;
  }
  return {
    min: levelMin,
    freeze: {
      notes: level.notes,
      rest: level.rest,
      bpmChanges: level.bpmChanges,
      speedChanges: level.speedChanges,
      signature: level.signature,
    } satisfies LevelFreeze,
    lua: level.lua,
  };
}

export async function createBrief(
  // API用に過去2バージョンサポート
  // seedでChart5を使う
  chart: Chart5 | Chart14Edit | Chart15 | Chart17 | Chart20,
  updatedAt: number
): Promise<ChartBrief> {
  let levelHashes: string[] = [];
  try {
    levelHashes = await Promise.all(
      "levels" in chart
        ? chart.levels.map((level) => hashLevel(level))
        : chart.levelsFreeze.map((level) => hashLevel(level))
    );
  } catch (e) {
    console.error(e);
  }
  const levelsMin =
    "levels" in chart
      ? chart.levels
      : "levelsMin" in chart
        ? chart.levelsMin
        : chart.levelsMeta;
  const levelsFreeze = "levels" in chart ? chart.levels : chart.levelsFreeze;
  const levelBrief = levelsMin.map(
    (level, i) =>
      ({
        name: level.name,
        type: level.type as "Single" | "Double" | "Maniac",
        unlisted: !!level.unlisted,
        hash: levelHashes.at(i) ?? "",
        noteCount: levelsFreeze[i].notes.length,
        difficulty: difficulty(
          {
            ...levelsFreeze[i],
            bpmChanges: updateBpmTimeSec(levelsFreeze[i].bpmChanges).bpm,
          },
          level.type
        ),
        bpmMin: levelsFreeze[i].bpmChanges
          .map((b) => b.bpm)
          .reduce((a, b) => Math.min(a, b)),
        bpmMax: levelsFreeze[i].bpmChanges
          .map((b) => b.bpm)
          .reduce((a, b) => Math.max(a, b)),
        length:
          "ytBegin" in level ? Math.max(level.ytEndSec - level.ytBegin, 0) : 0,
      }) satisfies ChartBrief["levels"][number]
  );
  return {
    ytId: chart.ytId,
    title: chart.title,
    composer: chart.composer,
    chartCreator: chart.chartCreator,
    levels: levelBrief,
    updatedAt: updatedAt,
    published: "published" in chart ? chart.published : false,
    locale: "locale" in chart ? chart.locale : "ja",
  };
}
