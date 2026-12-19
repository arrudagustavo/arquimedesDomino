/**
 * Tipos centrais do domínio.
 *
 * Jogadores são identificados pelo assento (0..3), estrutura lógica independente
 * da posição dos elementos na tela:
 *   0 = Você · 1 = à direita · 2 = à frente · 3 = à esquerda
 */
export type PlayerIndex = 0 | 1 | 2 | 3;
export const PLAYERS: readonly PlayerIndex[] = [0, 1, 2, 3];
export const USER: PlayerIndex = 0;

export type Mode = 'duplas' | 'individual';
export type Direction = 'anti-horario' | 'horario';
export type Side = 'left' | 'right';

/** Regra para empate no fechamento no modo individual (não definida na especificação). */
export type IndividualTieRule = 'perguntar' | 'igual-duplas' | 'sem-pontos';

export interface MatchConfig {
  mode: Mode;
  /** Nomes por assento: [você, direita, frente, esquerda]. */
  names: [string, string, string, string];
  direction: Direction;
  /** Jogador que inicia a primeira mão. */
  firstStarter: PlayerIndex;
  individualTieRule: IndividualTieRule;
  targetPoints: number;
}

export type GameEvent =
  | {
      kind: 'play';
      player: PlayerIndex;
      tile: number;
      /** 'first' = primeira pedra da mão; 'both' = Lá e Lô (conecta as duas pontas). */
      side: Side | 'first' | 'both';
      at: number;
    }
  | {
      kind: 'pass';
      player: PlayerIndex;
      at: number;
      /**
       * Passe registrado mesmo sendo matematicamente impossível. Fica no histórico,
       * mas não gera restrição para o motor (evita contaminar as inferências).
       */
      unconstrained?: boolean;
    };

export type WinKind = 'batida' | 'la-e-lo' | 'la-e-lo-bucha' | 'fechamento' | 'empate';

export interface HandResult {
  kind: WinKind;
  /** Lado vencedor (equipe nas duplas, jogador no individual); null em empate. */
  winnerSide: number | null;
  /** Jogador que bateu (batidas) — ausente no fechamento. */
  winnerPlayer?: PlayerIndex;
  points: number;
  /** Somas por jogador (fechamento). */
  playerSums?: number[];
  /** Somas por lado (fechamento). */
  sideSums?: number[];
  /** Pedras restantes por jogador (bitmask), quando conhecidas. */
  remaining?: number[];
  /** Ativa a regra especial (próxima batida normal vale 2). */
  setsTieBonus: boolean;
  reason: string;
}

export interface HandRecord {
  number: number;
  starter: PlayerIndex;
  /** Bitmask das 7 pedras iniciais do usuário. */
  userTiles: number;
  /** Regra especial herdada de empate anterior: batida normal vale 2. */
  tieBonus: boolean;
  events: GameEvent[];
  /** Correção manual do jogador da vez (limpa ao registrar o próximo evento). */
  turnOverride?: PlayerIndex;
  /** Fechamento: dono revelado de cada pedra restante desconhecida (index → jogador). */
  closureReveal?: Record<number, PlayerIndex>;
  /** Decisão do usuário para empate no individual quando a regra é "perguntar". */
  tieDecision?: 'igual-duplas' | 'sem-pontos';
  /** Resultado confirmado (mão encerrada definitivamente). */
  result?: HandResult;
}

export interface Match {
  id: string;
  createdAt: number;
  config: MatchConfig;
  hands: HandRecord[];
  /** Mão aguardando o cadastro das sete pedras do usuário. */
  awaitingTiles: boolean;
  finished: boolean;
  winnerSide?: number;
}
