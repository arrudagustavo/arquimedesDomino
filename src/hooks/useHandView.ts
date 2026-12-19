import { useMemo } from 'react';
import type { HandRecord, Match } from '../models/types';
import { currentPlayer } from '../domain/hand';
import { currentHand, handOutcome, scores } from '../domain/match';
import { analyzeHand } from '../domain/validation';
import { buildProbabilityReport } from '../probability-engine/probabilities';

/** Visão derivada da mão: tudo é recalculado a partir do histórico (fonte da verdade). */
export function useHandView(match: Match | undefined) {
  const hand: HandRecord | undefined = match ? (currentHand(match) ?? match.hands[match.hands.length - 1]) : undefined;
  const analysis = useMemo(() => (hand ? analyzeHand(hand) : undefined), [hand]);
  const report = useMemo(
    () => (analysis ? buildProbabilityReport(analysis.knowledge, analysis.space) : undefined),
    [analysis],
  );
  const current = hand && analysis && match ? currentPlayer(hand, analysis.state, match.config.direction) : 0;
  const outcome = useMemo(
    () => (match && hand && !hand.result && analysis && analysis.state.status !== 'em-andamento' ? handOutcome(match, hand) : undefined),
    [match, hand, analysis],
  );
  const score = useMemo(() => (match ? scores(match) : []), [match]);
  return { hand, analysis, report, current, outcome, score };
}
