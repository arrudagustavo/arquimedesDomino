import { bit, hasBit, maskToIndices, TILES, TILES_PER_PLAYER, tileLabel } from '../models/tile';
import type { Direction, GameEvent, HandRecord, PlayerIndex } from '../models/types';
import { USER } from '../models/types';
import { canPlay, placementOptions, type PlacementSide } from '../game-engine/board';
import { classifyFinish, finishPoints, type FinishKind } from './scoring';
import { nextPlayer } from './seating';

/** Observação pública registrada, na ordem em que aconteceu (insumo do motor matemático). */
export type Observation =
  | { kind: 'play'; player: PlayerIndex; tile: number; eventIndex: number }
  | { kind: 'pass'; player: PlayerIndex; left: number; right: number; eventIndex: number; unconstrained: boolean };

export interface PlacedTile {
  tile: number;
  player: PlayerIndex;
  eventIndex: number;
  side: PlacementSide;
  /** Orientação exibida na mesa, da esquerda para a direita. */
  leftValue: number;
  rightValue: number;
}

export type HandStatus = 'em-andamento' | 'batida' | 'fechada';

export interface HandState {
  chain: PlacedTile[];
  left: number | null;
  right: number | null;
  counts: number[];
  /** Pedras que ainda estão na mão do usuário. */
  userHand: number;
  /** Todas as pedras já colocadas na mesa. */
  played: number;
  playedBy: Map<number, PlayerIndex>;
  passStreak: number;
  lastPlayer: PlayerIndex | null;
  status: HandStatus;
  finish?: { player: PlayerIndex; tile: number; kind: FinishKind; points: number };
  observations: Observation[];
}

export interface RuleError {
  code:
    | 'mao-encerrada'
    | 'pedra-ja-jogada'
    | 'pedra-nao-e-sua'
    | 'pedra-do-usuario'
    | 'sem-pedras'
    | 'pedra-incompativel'
    | 'lado-invalido'
    | 'passe-mesa-vazia'
    | 'passe-irregular'
    | 'inconsistente';
  message: string;
  /** Para passe irregular do usuário: pedra jogável e extremidades possíveis. */
  playable?: { tile: number; sides: PlacementSide[] }[];
}

export function initialHandState(userTiles: number): HandState {
  return {
    chain: [],
    left: null,
    right: null,
    counts: [TILES_PER_PLAYER, TILES_PER_PLAYER, TILES_PER_PLAYER, TILES_PER_PLAYER],
    userHand: userTiles,
    played: 0,
    playedBy: new Map(),
    passStreak: 0,
    lastPlayer: null,
    status: 'em-andamento',
    observations: [],
  };
}

/** Pedras do usuário jogáveis agora, com as extremidades possíveis. */
export function userPlayable(state: HandState): { tile: number; sides: PlacementSide[] }[] {
  return maskToIndices(state.userHand)
    .filter((t) => canPlay(t, state.left, state.right))
    .map((t) => ({
      tile: t,
      sides: placementOptions(t, state.left, state.right, state.counts[USER] === 1).map((p) => p.side),
    }));
}

const SIDE_LABEL: Record<PlacementSide, string> = {
  first: 'início da mesa',
  left: 'esquerda',
  right: 'direita',
  both: 'as duas pontas (Lá e Lô)',
};
export function sideLabel(side: PlacementSide): string {
  return SIDE_LABEL[side];
}

/**
 * Aplica um evento validando as regras oficiais. Nunca altera o estado recebido:
 * em caso de erro, devolve o motivo e o estado permanece intacto.
 * (A consistência matemática das mãos adversárias é verificada em `validation.ts`.)
 */
export function applyEvent(
  state: HandState,
  event: GameEvent,
  eventIndex: number,
  tieBonus: boolean,
): { ok: true; state: HandState } | { ok: false; error: RuleError } {
  if (state.status !== 'em-andamento') {
    return { ok: false, error: { code: 'mao-encerrada', message: 'A mão já foi encerrada.' } };
  }
  const p = event.player;

  if (event.kind === 'pass') {
    if (state.left === null || state.right === null) {
      return {
        ok: false,
        error: { code: 'passe-mesa-vazia', message: 'A mesa está vazia: quem inicia pode colocar qualquer pedra.' },
      };
    }
    if (p === USER) {
      const playable = userPlayable(state);
      if (playable.length > 0) {
        const desc = playable
          .map((x) => `${tileLabel(TILES[x.tile])} (${x.sides.map(sideLabel).join(' ou ')})`)
          .join(', ');
        return {
          ok: false,
          error: {
            code: 'passe-irregular',
            message: `Passe não permitido: você tem pedra jogável — ${desc}.`,
            playable,
          },
        };
      }
    }
    const passStreak = state.passStreak + 1;
    return {
      ok: true,
      state: {
        ...state,
        passStreak,
        lastPlayer: p,
        status: passStreak >= 4 ? 'fechada' : 'em-andamento',
        observations: [
          ...state.observations,
          {
            kind: 'pass',
            player: p,
            left: state.left,
            right: state.right,
            eventIndex,
            unconstrained: Boolean(event.unconstrained) || p === USER,
          },
        ],
      },
    };
  }

  // ── jogada ──
  const t = event.tile;
  const label = tileLabel(TILES[t]);
  if (hasBit(state.played, t)) {
    return { ok: false, error: { code: 'pedra-ja-jogada', message: `A pedra ${label} já está na mesa.` } };
  }
  if (p === USER && !hasBit(state.userHand, t)) {
    return { ok: false, error: { code: 'pedra-nao-e-sua', message: `A pedra ${label} não está na sua mão.` } };
  }
  if (p !== USER && hasBit(state.userHand, t)) {
    return {
      ok: false,
      error: { code: 'pedra-do-usuario', message: `A pedra ${label} está na sua mão; outro jogador não pode jogá-la.` },
    };
  }
  if (state.counts[p] <= 0) {
    return { ok: false, error: { code: 'sem-pedras', message: 'Este jogador não tem mais pedras.' } };
  }
  const options = placementOptions(t, state.left, state.right, state.counts[p] === 1);
  if (options.length === 0) {
    return {
      ok: false,
      error: {
        code: 'pedra-incompativel',
        message: `A pedra ${label} não encaixa nas pontas ${state.left} e ${state.right}.`,
      },
    };
  }
  const chosen = options.find((o) => o.side === event.side);
  if (!chosen) {
    return {
      ok: false,
      error: {
        code: 'lado-invalido',
        message: `A pedra ${label} não pode ser colocada em: ${SIDE_LABEL[event.side]}.`,
      },
    };
  }

  const tile = TILES[t];
  let piece: PlacedTile;
  let chain: PlacedTile[];
  if (chosen.side === 'first') {
    piece = { tile: t, player: p, eventIndex, side: 'first', leftValue: tile.a, rightValue: tile.b };
    chain = [piece];
  } else if (chosen.side === 'left') {
    piece = { tile: t, player: p, eventIndex, side: 'left', leftValue: chosen.newLeft, rightValue: state.left! };
    chain = [piece, ...state.chain];
  } else {
    // 'right' ou 'both' (Lá e Lô é desenhado encostando na ponta direita)
    const rightValue = chosen.side === 'both' ? state.left! : chosen.newRight;
    piece = { tile: t, player: p, eventIndex, side: chosen.side, leftValue: state.right!, rightValue };
    chain = [...state.chain, piece];
  }

  const counts = state.counts.slice();
  counts[p] -= 1;
  const playedBy = new Map(state.playedBy);
  playedBy.set(t, p);
  const next: HandState = {
    ...state,
    chain,
    left: chosen.newLeft,
    right: chosen.newRight,
    counts,
    userHand: p === USER ? state.userHand & ~bit(t) : state.userHand,
    played: state.played | bit(t),
    playedBy,
    passStreak: 0,
    lastPlayer: p,
    observations: [...state.observations, { kind: 'play', player: p, tile: t, eventIndex }],
  };
  if (counts[p] === 0) {
    const kind = classifyFinish(t, chosen.side);
    next.status = 'batida';
    next.finish = { player: p, tile: t, kind, points: finishPoints(kind, tieBonus) };
  }
  return { ok: true, state: next };
}

export interface ReplayResult {
  state: HandState;
  /** Primeiro evento inválido (o estado reflete os eventos anteriores a ele). */
  error?: { eventIndex: number; error: RuleError };
}

/** Reconstrói o estado da mão a partir do histórico de eventos (fonte da verdade). */
export function replayHand(hand: Pick<HandRecord, 'userTiles' | 'events' | 'tieBonus'>): ReplayResult {
  let state = initialHandState(hand.userTiles);
  for (let i = 0; i < hand.events.length; i++) {
    const r = applyEvent(state, hand.events[i], i, hand.tieBonus);
    if (!r.ok) return { state, error: { eventIndex: i, error: r.error } };
    state = r.state;
  }
  return { state };
}

/** Jogador da vez: correção manual, ou o próximo após o último evento, ou quem inicia. */
export function currentPlayer(
  hand: Pick<HandRecord, 'starter' | 'turnOverride'>,
  state: HandState,
  direction: Direction,
): PlayerIndex {
  if (hand.turnOverride !== undefined) return hand.turnOverride;
  if (state.lastPlayer === null) return hand.starter;
  return nextPlayer(state.lastPlayer, direction);
}
