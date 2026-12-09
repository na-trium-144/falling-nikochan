import { test, describe } from "node:test";
import { expect } from "chai";
import {
  Judge,
  HitCandidate,
  goodSec,
  okSec,
  badFastSec,
  badLateSec,
  goodSecThru,
  okSecThru,
  NoteInGame,
  stepZero,
  JudgeOptions,
} from "@falling-nikochan/chart";

const defaultJudgeOpts: JudgeOptions = {
  judgeForAuto: false,
  playbackRate: 1,
  onJudge: () => undefined,
  onPlaySE: () => undefined,
  onFlash: () => undefined,
};
function createDummyNote(options: {
  id: number;
  hitTimeSec: number;
  big?: boolean;
  longFrom?: number[];
}): NoteInGame {
  return {
    id: options.id,
    hitTimeSec: options.hitTimeSec,
    appearTimeSec: options.hitTimeSec - 2,
    targetX: 0.5,
    vx: 0,
    vy: 1,
    ay: 0.25,
    uRange: null,
    display: [{ timeSecBefore: 0, u0: 0, du: 1, ddu: 0 }],
    step: stepZero(),
    big: !!options.big,
    hitX: 0,
    hitVX: 0,
    hitVY: 0,
    fall: false,
    longFrom: options.longFrom ?? [],
    done: 0,
    bigDone: false,
  };
}

describe("Judge", () => {
  describe("constructor", () => {
    test("should skip notes before start time", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 0.5 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.5 });
      const judged: HitCandidate[] = [];

      const judge = new Judge(
        [note1, note2],
        { ...defaultJudgeOpts, onJudge: (c) => judged.push(c) },
        1.0
      );

      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(5);
      expect(judged[0].note.done).to.equal(5);
    });
    test("should call onJudge twice on skipped big notes", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 0.5, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.5 });
      const judged: HitCandidate[] = [];

      const judge = new Judge(
        [note1, note2],
        { ...defaultJudgeOpts, onJudge: (c) => judged.push(c) },
        1.0
      );

      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(5);
      expect(judged[0].note.done).to.equal(5);
      expect(judged[1].note.id).to.equal(1);
      expect(judged[1].judge).to.equal(5);
      expect(judged[1].note.done).to.equal(5);
    });
  });

  describe("hit timing windows", () => {
    test("should judge Good (1) when hit within goodSec", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      const { candidate, type } = judge.hit(2.0 + goodSec * 0.5);
      expect(candidate).to.not.be.null;
      expect(type).to.be.equal("normal");
      expect(candidate!.judge).to.equal(1);
      expect(candidate!.note.id).to.equal(1);
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].judge).to.equal(1);
      expect(judged[0].note.done).to.equal(1);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should judge OK (2) when hit outside goodSec but within okSec", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      const { candidate, type } = judge.hit(2.0 + (goodSec + okSec) / 2);
      expect(type).to.be.equal("normal");
      expect(candidate?.judge).to.equal(2);
      expect(judged[0].judge).to.equal(2);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
    });

    test("should judge Bad (3) when hit outside okSec but within bad window (early)", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      const { candidate, type } = judge.hit(2.0 + badFastSec * 0.8);
      expect(type).to.be.equal("normal");
      expect(candidate?.judge).to.equal(3);
      expect(judged[0].judge).to.equal(3);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
    });

    test("should judge Bad (3) when hit outside okSec but within bad window (late)", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      const { candidate, type } = judge.hit(2.0 + (okSec + badLateSec) / 2);
      expect(type).to.be.equal("normal");
      expect(candidate?.judge).to.equal(3);
      expect(judged[0].judge).to.equal(3);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
    });

    test("should not judge if hit is too early (before badFastSec) and still play 'hit' SE", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      const { candidate, type } = judge.hit(2.0 + badFastSec - 0.1);
      expect(candidate).to.be.null;
      expect(type).to.be.null;
      expect(judged).to.have.lengthOf(0);
      // expect(judge.notesYetDone).to.have.lengthOf(1);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should mark missed notes if hit is past badLateSec and judge subsequent note", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      // Hit at 2.0: note1 is too late (now - 1.0 = 1.0 > badLateSec), so it is a Miss (4), note2 is Good (1)
      const { candidate, type } = judge.hit(2.0);
      expect(type).to.be.equal("normal");
      expect(candidate?.note.id).to.equal(2);
      expect(candidate?.judge).to.equal(1);
      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(4);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
    });
  });

  describe("big notes", () => {
    test("should queue big note into notesBigYetDone upon first hit and judge big on second hit", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // First hit: regular hit on big note
      const { candidate: candidate1, type: type1 } = judge.hit(2.0);
      expect(candidate1?.judge).to.equal(1);
      expect(type1).to.be.equal("normal");
      // expect(judge.notesYetDone).to.have.lengthOf(0);
      // expect(judge.notesBigYetDone).to.have.lengthOf(1);
      expect(judged).to.have.lengthOf(1);
      expect(sePlayed).to.deep.equal(["hit"]);

      // Second hit: big note hit
      const { candidate: candidate2, type: type2 } = judge.hit(2.01);
      expect(candidate2?.judge).to.equal(1);
      expect(type2).to.be.equal("big");
      // expect(judge.notesBigYetDone).to.have.lengthOf(0);
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.bigDone).to.be.true;
      expect(sePlayed).to.deep.equal(["hit", "hitBig"]);
    });

    test("should miss big note if second hit is too late (> okSec) and play hit SE", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      judge.hit(2.0);
      // expect(judge.notesBigYetDone).to.have.lengthOf(1);
      expect(judged).to.have.lengthOf(1);
      expect(sePlayed).to.deep.equal(["hit"]);

      // big note is missed (judge = 4)
      const { candidate, type } = judge.hit(2.0 + okSec + 0.01);
      expect(candidate).to.be.null;
      expect(type).to.be.null;
      // expect(judge.notesBigYetDone).to.have.lengthOf(0);
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].judge).to.equal(4);
      expect(sePlayed).to.deep.equal(["hit", "hit"]);
    });

    test("should prioritize normal hit when normal and big notes are both in goodSec range", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 2.03, big: false });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // First hit: regular hit on big note
      const { candidate: candidate1, type: type1 } = judge.hit(2.0);
      expect(candidate1?.note.id).to.equal(1);
      expect(candidate1?.judge).to.equal(1);
      expect(type1).to.be.equal("normal");
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit"]);

      // Second hit: regular hit on note2 note
      const { candidate: candidate2, type: type2 } = judge.hit(2.01);
      expect(candidate2?.note.id).to.equal(2);
      expect(candidate2?.judge).to.equal(1);
      expect(type2).to.be.equal("normal");
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit", "hit"]);

      // Third hit: big note hit
      const { candidate: candidate3, type: type3 } = judge.hit(2.02);
      expect(candidate3?.note.id).to.equal(1);
      expect(candidate3?.judge).to.equal(1);
      expect(type3).to.be.equal("big");
      expect(judged).to.have.lengthOf(3);
      expect(judged[2].note.bigDone).to.be.true;
      expect(sePlayed).to.deep.equal(["hit", "hit", "hitBig"]);
    });

    test("should prioritize normal hit when normal and big notes are both in okSec range", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 2.01, big: false });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // First hit: regular hit on big note
      const { candidate: candidate1, type: type1 } = judge.hit(2.0);
      expect(candidate1?.note.id).to.equal(1);
      expect(candidate1?.judge).to.equal(1);
      expect(type1).to.be.equal("normal");
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit"]);

      // Second hit: regular hit on note2 note
      const { candidate: candidate2, type: type2 } = judge.hit(2.06);
      expect(candidate2?.note.id).to.equal(2);
      expect(candidate2?.judge).to.equal(2);
      expect(type2).to.be.equal("normal");
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit", "hit"]);

      // Third hit: big note hit
      const { candidate: candidate3, type: type3 } = judge.hit(2.07);
      expect(candidate3?.note.id).to.equal(1);
      expect(candidate3?.judge).to.equal(2);
      expect(type3).to.be.equal("big");
      expect(judged).to.have.lengthOf(3);
      expect(judged[2].note.bigDone).to.be.true;
      expect(sePlayed).to.deep.equal(["hit", "hit", "hitBig"]);
    });

    test("should not prioritize normal hit when normal note is in okSec range", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 2.05, big: false });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // First hit: regular hit on big note
      const { candidate: candidate1, type: type1 } = judge.hit(2.0);
      expect(candidate1?.note.id).to.equal(1);
      expect(candidate1?.judge).to.equal(1);
      expect(type1).to.be.equal("normal");
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit"]);

      // Second hit: big note hit
      const { candidate: candidate3, type: type3 } = judge.hit(2.01);
      expect(candidate3?.note.id).to.equal(1);
      expect(candidate3?.judge).to.equal(1);
      expect(type3).to.be.equal("big");
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.bigDone).to.be.true;
      expect(sePlayed).to.deep.equal(["hit", "hitBig"]);
    });

    test("should not prioritize normal hit when normal note is in fast badSec range", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 2.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 2.11, big: false });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // First hit: regular hit on big note
      const { candidate: candidate1, type: type1 } = judge.hit(2.0);
      expect(candidate1?.note.id).to.equal(1);
      expect(candidate1?.judge).to.equal(1);
      expect(type1).to.be.equal("normal");
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.bigDone).to.be.false;
      expect(sePlayed).to.deep.equal(["hit"]);

      // Second hit: big note hit
      const { candidate: candidate3, type: type3 } = judge.hit(2.01);
      expect(candidate3?.note.id).to.equal(1);
      expect(candidate3?.judge).to.equal(1);
      expect(type3).to.be.equal("big");
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.bigDone).to.be.true;
      expect(sePlayed).to.deep.equal(["hit", "hitBig"]);
    });
  });

  describe("iOS Thru hit compensation", () => {
    test("should detect Thru hit with iosRelease within goodSecThru followed by hit", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.1 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // Release near note1
      judge.iosRelease(1.01); // within +0.025

      // Tap near note2
      const { candidate, type } = judge.hit(1.13); // within +0.04
      expect(candidate?.note.id).to.equal(2);
      expect(candidate?.judge).to.equal(1);
      expect(type).to.equal("thru");
      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(1);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
      // expect(judge.iosThruNote?.id).to.equal(2);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should detect Thru hit with iosRelease within okSecThru followed by hit", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.1 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // Release near note1
      judge.iosRelease(1.03); // within +0.04

      // Tap near note2
      const { candidate, type } = judge.hit(1.13); // within +0.04
      expect(candidate?.note.id).to.equal(2);
      expect(candidate?.judge).to.equal(1);
      expect(type).to.equal("thru");
      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(2);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
      // expect(judge.notesYetDone).to.have.lengthOf(0);
      // expect(judge.iosThruNote?.id).to.equal(2);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should not be prioritized over marking as miss after badLateSec", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.2 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // Release near note1
      judge.iosRelease(1.01); // within +0.025

      // Tap near note2
      const { candidate, type } = judge.hit(1.2);
      expect(candidate?.note.id).to.equal(2);
      expect(candidate?.judge).to.equal(1);
      expect(type).to.equal("normal");
      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(4);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should not detect Thru hit with iosRelease outside of okSecThru", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.1 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // Release near note1
      judge.iosRelease(1.05);

      // Tap near note2
      const { candidate, type } = judge.hit(1.1); // in badLateSec for note1, in goodSec for note2
      expect(candidate?.note.id).to.equal(1);
      expect(candidate?.judge).to.equal(3);
      expect(type).to.equal("normal");
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.id).to.equal(1);
      expect(sePlayed).to.deep.equal(["hit"]);
    });

    test("should absorb false-positive extra hit via candidatePrevThru", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 1.1 });
      const note3 = createDummyNote({ id: 3, hitTimeSec: 1.17 });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];

      const judge = new Judge([note1, note2, note3], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
      });

      // Release near note1
      judge.iosRelease(1.01);

      // Tap near note2
      judge.hit(1.11);
      expect(judged).to.have.lengthOf(2);
      expect(sePlayed).to.deep.equal(["hit"]);

      // Extra tap near note 2 again in goodSec range, and note3 is in okSec range
      const { candidate, type } = judge.hit(1.12);
      expect(candidate).to.be.null;
      expect(type).to.be.equal("prevThru");
      // No extra note was judged
      expect(judged).to.have.lengthOf(2);
      // But play SE again
      expect(sePlayed).to.deep.equal(["hit", "hit"]);
    });
  });

  describe("playbackRate scaling", () => {
    test("should scale judgment timing windows according to playbackRate", () => {
      const note = createDummyNote({ id: 1, hitTimeSec: 2.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note], {
        ...defaultJudgeOpts,
        playbackRate: 2.0,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      // At playbackRate 2.0, goodSec becomes 0.08
      const { candidate, type } = judge.hit(2.07);
      expect(candidate?.judge).to.equal(1);
      expect(judged[0].judge).to.equal(1);
      expect(type).to.be.equal("normal");
    });
  });

  describe("checkMiss", () => {
    test("should mark missed notes and return remaining time to next miss", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 3.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      // At now = 1.2 (> 1.0 + badLateSec), note1 should be missed
      const nextMissTime = judge.checkMiss(1.2);
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(4);
      // expect(judge.notesYetDone).to.have.lengthOf(1);
      // next miss time for note2 at 3.0: badLateSec - (1.2 - 3.0) = 0.15 + 1.8 = 1.95
      expect(nextMissTime).to.be.closeTo(badLateSec - (1.2 - 3.0), 0.001);
    });

    test("should check missed big notes in checkMiss", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 1.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 3.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      judge.hit(1.0);
      // expect(judge.notesBigYetDone).to.have.lengthOf(1);
      expect(judged).to.have.lengthOf(1);

      // At now = 1.2, big note is missed
      const nextMissTime = judge.checkMiss(1.2);
      // expect(judge.notesBigYetDone).to.have.lengthOf(0);
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].judge).to.equal(4);
      // next miss time for note2 at 3.0: badLateSec - (1.2 - 3.0) = 0.15 + 1.8 = 1.95
      expect(nextMissTime).to.be.closeTo(badLateSec - (1.2 - 3.0), 0.001);
    });

    test("should call onJudge twice on missed big note", () => {
      const note1 = createDummyNote({ id: 1, hitTimeSec: 1.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 3.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([note1, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      // At now = 1.2 (> 1.0 + badLateSec), note1 should be missed
      const nextMissTime = judge.checkMiss(1.2);
      expect(judged).to.have.lengthOf(2);
      expect(judged[0].note.id).to.equal(1);
      expect(judged[0].judge).to.equal(4);
      expect(judged[1].note.id).to.equal(1);
      expect(judged[1].judge).to.equal(4);
      expect(nextMissTime).to.be.closeTo(badLateSec - (1.2 - 3.0), 0.001);
    });

    test("should return remaining time to next bigNote miss if it is earlier than next normal note miss", () => {
      const bigNote = createDummyNote({ id: 1, hitTimeSec: 1.0, big: true });
      const note2 = createDummyNote({ id: 2, hitTimeSec: 3.0 });
      const judged: HitCandidate[] = [];

      const judge = new Judge([bigNote, note2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        // onPlaySE: (se) => sePlayed.push(se),
      });

      judge.hit(1.0);
      // expect(judge.notesBigYetDone).to.have.lengthOf(1);
      expect(judged).to.have.lengthOf(1);

      // At now = 1.0 + 0.01, big note is not yet missed
      const nextMissTime = judge.checkMiss(1.01);
      expect(judged).to.have.lengthOf(1);
      // next miss time for bitNote at 1.0: okSec - (1.01 - 1.0) = 0.07
      expect(nextMissTime).to.be.closeTo(okSec - (1.01 - 1.0), 0.001);
    });
  });

  describe("long notes", () => {
    test("should judge long note start as normal and end as Good when held", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const end = createDummyNote({ id: 2, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];
      const sePlayed: string[] = [];
      const flashed: number[] = [];

      const judge = new Judge([start, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
        onPlaySE: (se) => sePlayed.push(se),
        onFlash: (x) => flashed.push(x.targetX),
      });

      const { candidate, type } = judge.hit(1.0, "KeyA");
      expect(type).to.equal("normal");
      expect(candidate?.note.id).to.equal(1);
      expect(candidate?.judge).to.equal(1);

      // Before end hitTimeSec, checkLong returns remaining time
      expect(judge.checkLong(1.5)).to.be.closeTo(0.5, 0.001);
      expect(judged).to.have.lengthOf(1);

      // checkMiss should not miss the long end note
      expect(judge.checkMiss(2.5)).to.be.null;
      expect(judged).to.have.lengthOf(1);

      // At end hitTimeSec, checkLong judges end as Good
      expect(judge.checkLong(2.0)).to.be.null;
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
      expect(sePlayed).to.deep.equal(["hit", "hit"]);
      expect(flashed).to.deep.equal([0.5]);
    });

    test("should judge long note end as Miss if input is released before end", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const end = createDummyNote({ id: 2, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "KeyA");
      judge.release("KeyA");

      judge.checkLong(2.0);
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(4);
    });

    test("should handle intermediate points in a long note chain (start -> mid -> end)", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const mid = createDummyNote({ id: 2, hitTimeSec: 1.5, longFrom: [-1] });
      const end = createDummyNote({ id: 3, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, mid, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, 1);
      expect(judge.checkLong(1.5)).to.be.closeTo(0.5, 0.001);
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);

      // Release after mid, before end
      judge.release(1);
      expect(judge.checkLong(2.0)).to.be.null;
      expect(judged).to.have.lengthOf(3);
      expect(judged[2].note.id).to.equal(3);
      expect(judged[2].judge).to.equal(4);
    });

    test("should handle non-adjacent longFrom (e.g. [-2]) and not hit long end with hit()", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const normal = createDummyNote({ id: 2, hitTimeSec: 1.5 });
      const end = createDummyNote({ id: 3, hitTimeSec: 2.0, longFrom: [-2] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, normal, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "KeyA");
      const res2 = judge.hit(1.5, "KeyB");
      expect(res2.candidate?.note.id).to.equal(2);
      expect(res2.candidate?.judge).to.equal(1);

      // Hitting at 2.0 should not judge the long end note
      const res3 = judge.hit(2.0, "KeyC");
      expect(res3.candidate).to.be.null;

      judge.checkLong(2.0);
      expect(judged).to.have.lengthOf(3);
      expect(judged[2].note.id).to.equal(3);
      expect(judged[2].judge).to.equal(1);
    });

    test("should not save input candidates on Bad or Miss start notes", () => {
      const startBad = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const endBad = createDummyNote({
        id: 2,
        hitTimeSec: 1.5,
        longFrom: [-1],
      });
      const startMiss = createDummyNote({ id: 3, hitTimeSec: 2.0 });
      const endMiss = createDummyNote({
        id: 4,
        hitTimeSec: 2.5,
        longFrom: [-1],
      });
      const judged: HitCandidate[] = [];

      const judge = new Judge([startBad, endBad, startMiss, endMiss], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      // Hit startBad as Bad (outside okSec, within badLateSec)
      const resBad = judge.hit(1.0 + (okSec + badLateSec) / 2, "KeyA");
      expect(resBad.candidate?.judge).to.equal(3);

      // Miss startMiss via checkMiss
      judge.checkMiss(2.0 + badLateSec + 0.01);

      // Check both long ends -> both should be Miss (4)
      judge.checkLong(2.5);
      expect(judged).to.have.lengthOf(4);
      expect(judged.find((c) => c.note.id === 2)?.judge).to.equal(4);
      expect(judged.find((c) => c.note.id === 4)?.judge).to.equal(4);
    });

    test("should share input candidates between notes judged within okSec", () => {
      const start1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const start2 = createDummyNote({ id: 2, hitTimeSec: 1.04 });
      const end1 = createDummyNote({ id: 3, hitTimeSec: 2.0, longFrom: [-2] });
      const end2 = createDummyNote({ id: 4, hitTimeSec: 2.5, longFrom: [-2] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start1, start2, end1, end2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      // Press "a" for start1, then "b" for start2 within 80ms
      // Both start1 and start2 get ["a", "b"]
      judge.hit(1.0, "a");
      judge.hit(1.04, "b");

      // Release "a": start1 keeps "b", start2 cannot 1-to-1 match and is cleared
      judge.release("a");

      judge.checkLong(2.5);
      const end1Result = judged.find((c) => c.note.id === 3);
      const end2Result = judged.find((c) => c.note.id === 4);
      expect(end1Result?.judge).to.equal(1);
      expect(end2Result?.judge).to.equal(4);
    });

    test("should add input to judged note within okSec even when no note is hit", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const end = createDummyNote({ id: 2, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "a");
      // Extra press within okSec (no note to hit)
      const extra = judge.hit(1.05, "b");
      expect(extra.candidate).to.be.null;

      // Release "a", "b" is still held for start
      judge.release("a");
      judge.checkLong(2.0);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
    });

    test("should not add input to judged note if outside okSec", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const end = createDummyNote({ id: 2, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, end], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "a");
      // Extra press outside okSec
      judge.hit(1.0 + okSec + 0.01, "b");

      judge.release("a");
      judge.checkLong(2.0);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(4);
    });

    test("should invalidate backmost long note when 1-to-1 matching fails on release", () => {
      // Example from spec:
      // note1=[a,b], note2=[a,b,c], note3=[b,c] -> release("a")
      // note1->b, note2->c, note3 invalidated -> note3 end is Miss
      const n1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const n2 = createDummyNote({ id: 2, hitTimeSec: 1.05 });
      const n3 = createDummyNote({ id: 3, hitTimeSec: 1.1 });
      const e1 = createDummyNote({ id: 4, hitTimeSec: 2.0, longFrom: [-3] });
      const e2 = createDummyNote({ id: 5, hitTimeSec: 2.1, longFrom: [-3] });
      const e3 = createDummyNote({ id: 6, hitTimeSec: 2.2, longFrom: [-3] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([n1, n2, n3, e1, e2, e3], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "a");
      judge.hit(1.05, "b");
      judge.hit(1.1, "c");

      judge.release("a");

      judge.checkLong(2.2);
      expect(judged.find((c) => c.note.id === 4)?.judge).to.equal(1);
      expect(judged.find((c) => c.note.id === 5)?.judge).to.equal(1);
      expect(judged.find((c) => c.note.id === 6)?.judge).to.equal(4);
    });

    test("should not invalidate unrelated later long notes when earlier notes conflict", () => {
      const n1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const n2 = createDummyNote({ id: 2, hitTimeSec: 1.02 });
      const n3 = createDummyNote({ id: 3, hitTimeSec: 1.5 });
      const e1 = createDummyNote({ id: 4, hitTimeSec: 2.0, longFrom: [-3] });
      const e2 = createDummyNote({ id: 5, hitTimeSec: 2.1, longFrom: [-3] });
      const e3 = createDummyNote({ id: 6, hitTimeSec: 2.2, longFrom: [-3] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([n1, n2, n3, e1, e2, e3], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "a");
      judge.hit(1.02, "b");
      judge.hit(1.5, "c");

      judge.release("a");

      judge.checkLong(2.2);
      expect(judged.find((c) => c.note.id === 4)?.judge).to.equal(1);
      expect(judged.find((c) => c.note.id === 5)?.judge).to.equal(4);
      expect(judged.find((c) => c.note.id === 6)?.judge).to.equal(1);
    });

    test("should not include finished long notes in 1-to-1 matching on release", () => {
      const n1 = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const n2 = createDummyNote({ id: 2, hitTimeSec: 1.02 });
      const e1 = createDummyNote({ id: 3, hitTimeSec: 1.5, longFrom: [-2] });
      const e2 = createDummyNote({ id: 4, hitTimeSec: 2.0, longFrom: [-2] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([n1, n2, e1, e2], {
        ...defaultJudgeOpts,
        onJudge: (c) => judged.push(c),
      });

      judge.hit(1.0, "a");
      judge.hit(1.02, "b");

      // n1 finishes at 1.5
      judge.checkLong(1.5);
      expect(judged.find((c) => c.note.id === 3)?.judge).to.equal(1);

      // Now release "a"; n1 is already finished, so n2 keeps "b"
      judge.release("a");
      judge.checkLong(2.0);
      expect(judged.find((c) => c.note.id === 4)?.judge).to.equal(1);
    });

    test("should skip long end notes before start time in constructor", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 0.5 });
      const end = createDummyNote({ id: 2, hitTimeSec: 0.8, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      new Judge(
        [start, end],
        { ...defaultJudgeOpts, onJudge: (c) => judged.push(c) },
        1.0
      );

      expect(judged).to.have.lengthOf(2);
      expect(judged[0].judge).to.equal(5);
      expect(judged[1].judge).to.equal(5);
    });

    test("should judge long notes in checkAuto", () => {
      const start = createDummyNote({ id: 1, hitTimeSec: 1.0 });
      const end = createDummyNote({ id: 2, hitTimeSec: 2.0, longFrom: [-1] });
      const judged: HitCandidate[] = [];

      const judge = new Judge([start, end], {
        ...defaultJudgeOpts,
        judgeForAuto: true,
        onJudge: (c) => judged.push(c),
      });

      const next1 = judge.checkAuto(1.0);
      expect(next1).to.be.closeTo(1.0, 0.001);
      expect(judged).to.have.lengthOf(1);
      expect(judged[0].judge).to.equal(1);

      const next2 = judge.checkAuto(2.0);
      expect(next2).to.be.null;
      expect(judged).to.have.lengthOf(2);
      expect(judged[1].note.id).to.equal(2);
      expect(judged[1].judge).to.equal(1);
    });
  });
});
