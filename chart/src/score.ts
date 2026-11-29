import { bonusMax } from "./gameConstant.js";
import { HitCandidate } from "./judge.js";

export interface ScoreState {
  // good, ok, bad, missの個数
  judgeCount: [number, number, number, number, number];
  chain: number;
  maxChain: number;
  bigCount: number;
  bigMiss: number;
  // 1 + 2 + ... + 100 + 100 + ...
  bonusSum: number;
}

export const emptyScoreState = () =>
  ({
    judgeCount: [0, 0, 0, 0, 0],
    bonusSum: 0,
    bigCount: 0,
    bigMiss: 0,
    chain: 0,
    maxChain: 0,
  }) satisfies ScoreState;

export function updateScoreFromJudge(
  s: ScoreState,
  c: HitCandidate,
  bigHit: boolean,
  thisChain: number
) {
  s = structuredClone(s);
  if (bigHit) {
    if (c.judge <= 2) {
      s.bigCount += 1;
    } else {
      s.bigMiss += 1;
    }
  } else {
    // c.judge = 1 ~ 4
    if (c.judge <= 2) {
      s.bonusSum += Math.min(thisChain, bonusMax);
    }
    s.chain = thisChain;
    s.maxChain = Math.max(s.maxChain, thisChain);
    s.judgeCount[c.judge - 1]++;
  }
  return s;
}
