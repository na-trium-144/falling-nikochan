import {
  CopyBuffer,
  Rest15,
  RestWithLua15,
} from "./legacy/chart15.js";
import { NoteCommand20, NoteCommandWithLua20 } from "./legacy/chart20.js";
import { Step, stepZero } from "./step.js";

export type NoteCommand = NoteCommand20;
export type NoteCommandWithLua = NoteCommandWithLua20;

export function defaultNoteCommand(
  currentStep: Step = stepZero()
): NoteCommandWithLua {
  return {
    step: currentStep,
    big: false,
    hitX: -3,
    hitVX: +1,
    hitVY: +3,
    fall: true,
    luaLine: null,
    longFrom: [],
  };
}

export type RestStep = Rest15;
export type RestStepWithLua = RestWithLua15;

export function defaultCopyBuffer() {
  return ([defaultNoteCommand()] as (NoteCommandWithLua | null)[]).concat(
    Array.from(new Array(9)).map(() => null)
  );
}

export const initNoteStyles = ["free", "vertical", "center"] as const;
export type InitNoteStyle = (typeof initNoteStyles)[number];
export function defaultCopyBufferObj(
  initNoteStyle?: InitNoteStyle
): CopyBuffer {
  switch (initNoteStyle) {
    case "vertical":
      return { "0": [0, 0, 3, false, true] };
    case "center":
      return { "0": [-3, 0.5, 3, false, true] };
    default:
      return { "0": [-3, 1, 3, false, true] };
  }
}
