import Button from "@/common/button.js";
import MathInput from "@/common/mathInput.js";
import { Key } from "@/common/key.js";
import Mouse from "@icon-park/react/lib/icons/Mouse";
import CheckBox from "@/common/checkBox.js";
import Select from "@/common/select";
import { useTranslations } from "next-intl";
import { HelpIcon } from "@/common/caption";
import { ChartEditing, SignatureState } from "@falling-nikochan/chart";
import type { Ace } from "ace-builds";
import { RefObject } from "react";

export function CurrentStepText({
  ss,
}: {
  ss: SignatureState | undefined | null;
}) {
  return (
    <>
      <span className="inline-block text-right w-8">{ss && ss.barNum + 1}</span>
      <span className="ml-1 ">;</span>
      <span className="inline-block text-right w-6">
        {ss && ss.count.fourth + 1}
      </span>
      <div className="min-w-20 inline-block">
        {ss && ss.count.numerator > 0 && (
          <>
            <span className="ml-2 ">+</span>
            <span className="inline-block text-right w-6">
              {ss.count.numerator}
            </span>
            <span className="ml-1 mr-1">/</span>
            <span>{ss.count.denominator * 4}</span>
          </>
        )}
      </div>
    </>
  );
}
interface Props {
  chart?: ChartEditing;
  aceSessionRef: RefObject<(Ace.EditSession | null)[]>;
  playing: boolean;
}
export default function NoteTab(props: Props) {
  const t = useTranslations("edit.note");
  const { chart, playing } = props;
  const currentLevel = chart?.currentLevel;
  const cur = currentLevel?.current;
  const ss = cur?.signatureState;
  return (
    <div className="flex flex-col h-full">
      <div>
        <span>{t("step")}</span>
        <CurrentStepText ss={ss} />
        <div className="inline-block ml-2 w-28">
          <span>{t("noteNum")}</span>
          <span className="inline-block text-right w-6">
            {currentLevel?.currentNote
              ? currentLevel.current.notesIndexInStep! + 1
              : "-"}
          </span>
          <span className="ml-1 ">/</span>
          <span className="inline-block ml-1">{cur?.notesCountInStep}</span>
        </div>
        <div className="inline-block">
          <HelpIcon>
            {currentLevel?.meta.type === "Maniac"
              ? t.rich("noteAddHelp.maniac", { br: () => <br /> })
              : currentLevel?.meta.type === "Double"
                ? t.rich("noteAddHelp.double", { br: () => <br /> })
                : t.rich("noteAddHelp.single", { br: () => <br /> })}
            <br />
            {t.rich("noteAddHelp.common", { br: () => <br /> })}
          </HelpIcon>
          <Button
            keyName="N"
            text={t("noteAdd")}
            onClick={() => chart?.pasteNote(0, true)}
            disabled={!currentLevel?.canAddNote}
          />
          <Button
            keyName="Del/BS"
            text={t("noteDelete")}
            onClick={() => currentLevel?.deleteNote()}
            disabled={
              !currentLevel?.currentNote || !currentLevel?.currentNoteEditable
            }
          />
        </div>
      </div>
      <div className="mb-1">
        <span>{t("totalNotes")}:</span>
        <span className="inline-block w-12 text-right">
          {currentLevel?.currentNote ? cur!.noteIndex! + 1 : "-"}
        </span>
        <span className="mx-1">/</span>
        <span className="">{currentLevel?.freeze.notes.length || 0}</span>
      </div>
      <NoteEdit {...props} />
      <span className="flex-1 mb-4 " />
      {!playing && (
        <>
          <div className="flex flex-row items-baseline mb-2">
            <UndoRedoButton {...props} />
          </div>
          <div className="flex flex-row ">
            <CopyPasteButton {...props} />
          </div>
        </>
      )}
    </div>
  );
}
function CopyPasteButton(props: Props) {
  const { chart } = props;
  const t = useTranslations("edit.note");
  return (
    <>
      <div className="flex flex-col items-stretch">
        <Button
          onClick={() => chart?.pasteNote(0)}
          text={t("paste")}
          keyName="V"
          disabled={!chart?.hasCopyBuf(0)}
        />
        <Button
          onClick={() => chart?.copyNote(0)}
          text={t("copy")}
          keyName="C"
        />
      </div>
      {Array.from(new Array(9)).map((_, i) => (
        <div key={i} className="flex flex-col items-stretch">
          <Button
            onClick={() => chart?.pasteNote(i + 1)}
            keyName={(i + 1).toString()}
            disabled={!chart?.hasCopyBuf(i + 1)}
          />
          <Button
            onClick={() => chart?.copyNote(i + 1)}
            text={(i + 1).toString()}
          />
        </div>
      ))}
    </>
  );
}
function UndoRedoButton(props: Props) {
  const { chart, aceSessionRef } = props;
  const t = useTranslations("edit.note");
  const session =
    chart?.currentLevelIndex !== undefined
      ? aceSessionRef.current[chart.currentLevelIndex]
      : undefined;
  const undoManager = session?.getUndoManager();
  // @ts-expect-error accessing undocumented property undoStack
  const undoCount = undoManager?.$undoStack.length ?? 0;
  // @ts-expect-error accessing undocumented property redoStack
  const redoCount = undoManager?.$redoStack.length ?? 0;
  return (
    <>
      <Button
        text={t("undo")}
        keyName="Z"
        onClick={() => {
          undoManager?.undo(session!);
        }}
        disabled={!undoManager?.canUndo()}
      />
      <span className="px-2">
        ×<span className="ml-1">{undoCount}</span>
      </span>
      <span className="pl-2 self-stretch my-2 border-l border-current/50" />
      {redoCount >= 1 && <span className="pr-2">{redoCount}</span>}
      <Button
        text={t("redo")}
        keyName="Y"
        onClick={() => {
          undoManager?.redo(session!);
        }}
        disabled={!undoManager?.canRedo()}
      />
      <HelpIcon>{t.rich("undoHelp", { br: () => <br /> })}</HelpIcon>
    </>
  );
}

function NoteEdit(props: Props) {
  const { chart } = props;
  const currentLevel = chart?.currentLevel;
  // const cur = currentLevel?.current;
  const t = useTranslations("edit.note");
  if (currentLevel?.currentNote) {
    const n = currentLevel?.currentNote;
    const nv = Math.sqrt(Math.pow(n.hitVX, 2) + Math.pow(n.hitVY, 2));
    return (
      <>
        <table className="w-max mb-4">
          <tbody className="text-center">
            <tr>
              <td className="pr-2 ">
                <span>{t("position")}</span>
                <span className="inline-block ml-1">
                  (<Mouse className="inline-block" />)
                </span>
                <HelpIcon>
                  {t.rich("positionHelp", {
                    var: (c) => <var className="italic">{c}</var>,
                    br: () => <br />,
                  })}
                </HelpIcon>
              </td>
              <td>
                <var className="italic">x</var> =
              </td>
              <td>
                <MathInput
                  className="w-20"
                  actualValue={n.hitX.toString()}
                  updateValue={(v) =>
                    currentLevel?.updateNote({
                      ...n,
                      hitX: Number(v),
                    })
                  }
                  isValid={(v) =>
                    v !== "" &&
                    !isNaN(Number(v)) &&
                    Number(v) >= -5 &&
                    Number(v) <= 5
                  }
                  disabled={!currentLevel?.currentNoteEditable}
                />
              </td>
              <td />
              <td />
              <td>
                <div className="w-0 overflow-x-visible">
                  <Button
                    keyName="M"
                    text={t("noteMirror")}
                    onClick={() =>
                      currentLevel?.updateNote({
                        ...n,
                        hitX: -n.hitX,
                        hitVX: -n.hitVX,
                      })
                    }
                    disabled={!currentLevel?.currentNoteEditable}
                  />
                </div>
              </td>
            </tr>
            <tr>
              <td className="pr-2">
                <span>{t("velocity")}</span>
                <span className="inline-block ml-1">
                  (<Key handleKeyDown>Shift</Key>+
                  <Mouse className="inline-block" />)
                </span>
                <HelpIcon>
                  <p>
                    {t.rich("velocityHelp1", {
                      var: (c) => <var className="italic">{c}</var>,
                      br: () => <br />,
                    })}
                  </p>
                  <p className="mt-2">
                    {t.rich("velocityHelp2", {
                      var: (c) => <var className="italic">{c}</var>,
                      br: () => <br />,
                    })}
                  </p>
                </HelpIcon>
              </td>
              <td>
                <var className="italic">vx</var> =
              </td>
              <td>
                <MathInput
                  className="w-20"
                  actualValue={n.hitVX.toString()}
                  updateValue={(v) =>
                    currentLevel?.updateNote({
                      ...n,
                      hitVX: Number(v),
                    })
                  }
                  isValid={(v) => v !== "" && !isNaN(Number(v))}
                  disabled={!currentLevel?.currentNoteEditable}
                />
              </td>
              <td>,</td>
              <td>
                <var className="italic">vy</var> =
              </td>
              <td>
                <MathInput
                  className="w-20"
                  actualValue={n.hitVY.toString()}
                  updateValue={(v) =>
                    currentLevel?.updateNote({
                      ...n,
                      hitVY: Number(v),
                    })
                  }
                  isValid={(v) => v !== "" && !isNaN(Number(v))}
                  disabled={!currentLevel?.currentNoteEditable}
                />
              </td>
            </tr>
            <tr>
              <td></td>
              <td>
                |<var className="italic">v</var>| =
              </td>
              <td>
                <MathInput
                  className="w-20"
                  actualValue={(Math.round(nv * 100) / 100).toString()}
                  updateValue={(v) =>
                    currentLevel?.updateNote({
                      ...n,
                      hitVX: (Number(v) / nv) * n.hitVX,
                      hitVY: (Number(v) / nv) * n.hitVY,
                    })
                  }
                  isValid={(v) =>
                    v !== "" && !isNaN(Number(v)) && Number(v) > 0
                  }
                  disabled={!currentLevel?.currentNoteEditable}
                />
              </td>
              <td>,</td>
              <td>angle =</td>
              <td>
                <MathInput
                  className="w-20"
                  actualValue={(
                    (Math.atan2(n.hitVY, n.hitVX) / Math.PI) *
                    180
                  ).toFixed(2)}
                  updateValue={(v) =>
                    currentLevel?.updateNote({
                      ...n,
                      hitVX: nv * Math.cos((Number(v) / 180) * Math.PI),
                      hitVY: nv * Math.sin((Number(v) / 180) * Math.PI),
                    })
                  }
                  isValid={(v) => v !== "" && !isNaN(Number(v)) && nv > 0}
                  disabled={!currentLevel?.currentNoteEditable}
                />
                °
              </td>
            </tr>
          </tbody>
        </table>
        <div>
          <CheckBox
            id="note-big"
            className="ml-2 mr-1"
            value={n.big}
            onChange={(v) => currentLevel?.updateNote({ ...n, big: v })}
            disabled={!currentLevel?.currentNoteEditable}
          >
            <span>{t("big")}</span>
          </CheckBox>
          <Key handleKeyDown>B</Key>
        </div>
        <div>
          <CheckBox
            id="note-long"
            className="ml-2 mr-1"
            value={n.longFrom.length > 0}
            onChange={(v) =>
              currentLevel?.updateNote({ ...n, longFrom: v ? [-1] : [] })
            }
            disabled={!currentLevel?.currentNoteEditable}
          >
            <span>{t("long")}</span>
          </CheckBox>
          <MathInput
            className="w-20"
            actualValue={n.longFrom.join(",")}
            updateValue={(v) =>
              currentLevel?.updateNote({
                ...n,
                longFrom: [Number(v)],
              })
            }
            isValid={(v) =>
              v !== "" &&
              !isNaN(Number(v)) &&
              Math.floor(Number(v)) === Number(v) &&
              Number(v) < 0
            }
            disabled={
              !currentLevel?.currentNoteEditable || n.longFrom.length !== 1
            }
          />
        </div>
        <div className="mt-2 ml-2">
          <span>{t("fallMode")}</span>
          <HelpIcon>{t.rich("fallModeHelp", { br: () => <br /> })}</HelpIcon>
          <Select
            value={n.fall}
            options={[
              { label: t("fallModeTrue"), value: true },
              { label: t("fallModeFalse"), value: false },
            ]}
            onSelect={(v: boolean) =>
              currentLevel?.updateNote({ ...n, fall: !!Number(v) })
            }
            disabled={!currentLevel?.currentNoteEditable}
            showValue
          />
        </div>
        {currentLevel?.currentNote && !currentLevel?.currentNoteEditable && (
          <p className="ml-2 mt-4 text-sm">{t("editedInCode")}</p>
        )}
      </>
    );
  } else {
    return <></>;
  }
}
