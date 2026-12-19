import type { GameEvent, HandRecord } from '../models/types';
import { DistributionSpace } from '../constraint-solver/distribution-space';
import { buildKnowledge, type Knowledge } from '../constraint-solver/knowledge';
import { spaceOf } from '../probability-engine/probabilities';
import { applyEvent, replayHand, type HandState, type RuleError } from './hand';

export const INCONSISTENT_MESSAGE =
  'Movimentação inconsistente: não existe distribuição de pedras compatível com o histórico registrado.';

export interface HandAnalysis {
  state: HandState;
  replayError?: { eventIndex: number; error: RuleError };
  knowledge: Knowledge;
  space: DistributionSpace;
  consistent: boolean;
}

/** Estado completo + conhecimento matemático de uma mão (recalculado do zero a cada mudança). */
export function analyzeHand(hand: Pick<HandRecord, 'userTiles' | 'events' | 'tieBonus'>): HandAnalysis {
  const { state, error } = replayHand(hand);
  const knowledge = buildKnowledge(state.observations, hand.userTiles, state.counts);
  const space = spaceOf(knowledge);
  return {
    state,
    replayError: error,
    knowledge,
    space,
    consistent: knowledge.contradictions.length === 0 && space.total > 0,
  };
}

export type ValidationResult =
  | { ok: true; analysis: HandAnalysis }
  | { ok: false; kind: 'regra'; error: RuleError }
  | {
      ok: false;
      kind: 'inconsistente';
      message: string;
      detail: string;
      /** Passes podem ser registrados sem gerar restrição, por decisão explícita do usuário. */
      canForceUnconstrained: boolean;
    };

/**
 * Valida um novo evento ANTES de alterar a partida:
 * 1. regras oficiais (encaixe, posse, passe irregular do usuário...);
 * 2. consistência matemática: precisa existir ao menos uma distribuição de pedras
 *    compatível com todo o histórico. Só acusa inconsistência com certeza matemática.
 */
export function validateEvent(hand: HandRecord, event: GameEvent): ValidationResult {
  const current = replayHand(hand);
  if (current.error) return { ok: false, kind: 'regra', error: current.error.error };
  const applied = applyEvent(current.state, event, hand.events.length, hand.tieBonus);
  if (!applied.ok) return { ok: false, kind: 'regra', error: applied.error };

  const analysis = analyzeHand({ ...hand, events: [...hand.events, event] });
  if (analysis.consistent) return { ok: true, analysis };

  const c = analysis.knowledge.contradictions[0];
  const detail = c
    ? c.message
    : event.kind === 'pass'
      ? 'Em todas as distribuições compatíveis com o histórico, esse jogador teria uma pedra jogável.'
      : 'Nenhuma distribuição das pedras restantes respeita as quantidades e os passes registrados.';
  return {
    ok: false,
    kind: 'inconsistente',
    message: INCONSISTENT_MESSAGE,
    detail,
    canForceUnconstrained: event.kind === 'pass',
  };
}

/** Revalida um histórico inteiro (após edição/correção de um evento). */
export function validateHistory(
  hand: HandRecord,
): { ok: true; analysis: HandAnalysis } | { ok: false; eventIndex: number; message: string } {
  const analysis = analyzeHand(hand);
  if (analysis.replayError) {
    return { ok: false, eventIndex: analysis.replayError.eventIndex, message: analysis.replayError.error.message };
  }
  if (!analysis.consistent) {
    const c = analysis.knowledge.contradictions[0];
    return {
      ok: false,
      eventIndex: c ? c.eventIndex : hand.events.length - 1,
      message: `${INCONSISTENT_MESSAGE}${c ? ` ${c.message}` : ''}`,
    };
  }
  return { ok: true, analysis };
}
