# Arquimedes Dominó

> A matemática por trás de cada jogada.

Assistente de inteligência matemática e estratégica para partidas presenciais de dominó (duplo-seis, 4 jogadores, duplas ou individual). Você registra no celular as jogadas e passes da mesa; o Arquimedes deduz quais distribuições de pedras ainda são possíveis, calcula probabilidades **exatas** de posse e recomenda as melhores jogadas.

## Acesse

**https://arrudagustavo.github.io/arquimedesDomino/** — publicado automaticamente pelo GitHub Actions a cada push na `main` (testes → build → GitHub Pages).

## Como usar

```powershell
npm install
npm run dev        # abre em http://localhost:5173 (e na rede local, para usar no celular)
npm test           # 55 testes: regras, motor matemático, estratégia e persistência
npm run build      # versão de produção em dist/ (funciona offline após o 1º acesso)
npm run bench      # benchmark estratégico (opcional, BENCH_N mãos — padrão 300)
```

Para usar no celular: rode `npm run dev` no computador e abra no celular o endereço de rede que o Vite mostra (mesma Wi-Fi). Para jogar sem internet, publique o conteúdo de `dist/` em qualquer hospedagem estática; depois do primeiro acesso o service worker mantém o app disponível offline. Os dados ficam no `localStorage` do aparelho.

## Fluxo

1. **Home** → Nova partida / Continuar / Histórico.
2. **Configuração** (uma tela só): modalidade, nomes nos quatro assentos (Você, à direita, à frente, à esquerda), sentido (padrão anti-horário) e quem começa.
3. **Minhas pedras**: grade visual das 28 pedras; exige exatamente 7.
4. **Mesa** (tela contínua): o jogador da vez já vem selecionado. **Um toque na pedra registra a jogada** (a extremidade é escolhida automaticamente quando só há uma possível; quando há duas, aparecem os botões grandes ESQUERDA/DIREITA). **PASSOU** registra o passe do jogador da vez. Toque no nome de outro jogador para corrigir a vez. **Desfazer** está sempre à mão, e o histórico permite corrigir jogador, pedra, extremidade ou excluir qualquer movimentação.
5. Na sua vez: **ANALISAR MELHOR JOGADA** → até 3 recomendações, ordenadas, com risco, probabilidade de vitória, pontos esperados e justificativas. Nada é registrado sem o seu toque.
6. **Fim da mão**: batida/Lá e Lô/Lá e Lô de Bucha são detectados automaticamente; no fechamento você informa as pedras reveladas (o motor pré-preenche o que for certeza).

## Arquitetura

```
src/
  models/              Pedras (28 entidades normalizadas, bitmask de 28 bits) e tipos do domínio
  game-engine/         Regras de colocação (extremidades, Lá e Lô) — compartilhadas por domínio e simulador
  domain/              Assentos e turnos, aplicação/validação de eventos, pontuação, fechamento, partida
  constraint-solver/   Extração de restrições do histórico + espaço de distribuições (programação dinâmica)
  probability-engine/  Probabilidades exatas de posse, números ausentes, certezas
  strategy-engine/     Simulador, política dos adversários, busca exata de fim de mão, análise (Web Worker)
  state/               Store + persistência local (o histórico de eventos é a fonte da verdade)
  hooks/               Estado derivado da mão e execução da análise no worker
  components/, pages/  Interface (nenhuma regra matemática implementada aqui)
  tests/               Testes Vitest + benchmark
```

Princípios:

- **Histórico de eventos como fonte da verdade.** Mesa, quantidades, restrições e probabilidades são sempre recalculadas do zero a partir dos eventos; desfazer e corrigir são triviais e nunca deixam estado “sujo”.
- **Nada altera a partida silenciosamente.** Todo evento é validado (regras + consistência matemática) antes de entrar no histórico.
- **A UI não faz matemática.** Ela consulta o domínio e os motores.

### Motor matemático

Toda restrição é do tipo *pedra × jogador*: um passe com pontas (l, r) implica que o jogador não tinha nenhuma pedra com l ou r **naquele momento** — e, como não há compra, essa pedra nunca entra na mão depois. Se o jogador jogar depois uma pedra que já era jogável quando passou, o histórico é matematicamente impossível.

Com restrições unárias, o número de distribuições válidas é contado **exatamente** por programação dinâmica sobre as pedras, com estado = quantas pedras já foram dadas a cada jogador (≤ 8×8 = 64 estados). Isso substitui a enumeração das até 399.072.960 distribuições iniciais (21!/(7!·7!·7!)) e dá, em milissegundos:

- contagem exata de distribuições;
- probabilidade **exata** de cada pedra estar com cada jogador (forward × backward);
- probabilidade exata de um jogador ter algum número;
- amostragem **uniforme exata** (sem rejeição) para Monte Carlo;
- enumeração completa quando o espaço é pequeno.

Modelo probabilístico explícito: todas as distribuições compatíveis com o histórico são igualmente prováveis (não assume nada sobre como humanos escolhem pedras).

### Motor estratégico

Para cada jogada legal sua, o Arquimedes avalia os mesmos cenários (números aleatórios comuns):

- **Meio de mão** — Monte Carlo: distribuições amostradas uniformemente; cada cenário é simulado até o fim com uma política transparente para todos os jogadores (bate quando pode; senão prefere livrar pedras pesadas e buchas e manter pedras que encaixam nas novas pontas; 15% de variação aleatória; usa só a própria mão e a mesa). Exibe nº de simulações e IC 95%.
- **Fim de mão** (≤ 12 pedras em jogo) — busca completa (max^n, equivalente a minimax nas duplas) em cada cenário; se todas as distribuições couberem (≤ 4.000), a análise é rotulada **EXATA**.
- **Ranking** pelo índice de vantagem: pontos ganhos/cedidos limitados ao que falta para cada lado fechar a partida (vencer a partida = +1, perdê-la = −1). Assim, uma jogada de 4 pontos não vale mais que uma de 1 se 1 ponto já basta, e uma derrota que encerra a partida pesa o máximo.
- **Risco**: baixo (< 20% de derrota da mão), médio (20–45%), alto (≥ 45%).
- Roda num **Web Worker** (≈ 2,5 s, até 20.000 cenários), com indicador de progresso; a interface nunca trava.

Benchmark (`npm run bench`, 1.500 mãos em duplas, mesmas distribuições, adversários com a política heurística, apenas 250 cenários por decisão): vitória da dupla do usuário **49,3% → 58,7%**, saldo de pontos por mão **−0,004 → +0,263**. Observação honesta: os adversários do benchmark usam a mesma política que o modelo assume, o que favorece o motor; contra humanos o ganho real pode ser diferente.

## Decisões sobre pontos não especificados

A especificação pede para não inventar regras. Onde ela é omissa, a decisão fica com o usuário ou é apenas uma convenção de interface:

| Ponto | Decisão |
|---|---|
| Empate no fechamento no **individual** | Configurável: *Perguntar* (padrão — decide na hora), *Como duplas* (ninguém pontua; próxima batida normal vale 2) ou *Sem bônus*. |
| Quem começa a 2ª mão em diante | Sem regra automática: o usuário escolhe a cada mão (um toque). |
| Parceiro nas duplas | Derivado dos assentos (parceiros ficam frente a frente, como diz a regra). |
| Última pedra que conecta as duas pontas | Sempre classificada como Lá e Lô (ou Lá e Lô de Bucha se for a bucha das duas pontas iguais). Bucha colocada em uma ponta só é batida normal. |
| Pedras dos adversários no fechamento | São informadas pelo usuário (o motor pré-preenche as certezas e avisa se uma atribuição contradiz o histórico). |
| Passe matematicamente impossível de adversário | Bloqueado com o alerta de inconsistência. O usuário pode revisar o histórico ou, se quiser seguir, registrar o passe **sem gerar restrição** (fica marcado no histórico). |
| Pontuação acima de 4 | A partida termina quando um lado atinge ou ultrapassa 4. |
| Próxima partida nas duplas | A dupla vencedora permanece nos assentos; os assentos da perdedora vêm como “Desafiante 1/2” para editar. |

## Testes obrigatórios → onde estão

| # | Cenário | Arquivo |
|---|---|---|
| 1–2 | 28 pedras; seleção de 7 sem duplicidade | `rules.test.ts` |
| 3–9 | Encaixe, esquerda, direita, duas pontas, Lá e Lô, Lá e Lô de Bucha, batida normal | `rules.test.ts` |
| 10–14 | Passe legal, passe irregular do usuário, quatro passes, reset do contador | `rules.test.ts` |
| 12 | Passe de adversário com restrições históricas | `solver.test.ts` |
| 15–18 | Fechamento e somas, empate, batida valendo 2 após empate, fim aos 4 pontos | `rules.test.ts` |
| 19–22 | Turnos horário/anti-horário, individual, duplas | `rules.test.ts` |
| 23 | Desfazer | `rules.test.ts` |
| 24 | Recalcular probabilidades após correções | `solver.test.ts` |
| 25 | Persistência após atualizar o navegador | `persistence.test.ts` |
| — | Referências matemáticas (multinomial, força bruta em 300 problemas, uniformidade da amostragem, “o motor nunca exclui a realidade” em 150 mãos completas) | `solver.test.ts` |
| — | Estratégia: só pedras do usuário e encaixáveis, ≤ 3 opções, vitória imediata primeiro, análise exata reprodutível, IC no Monte Carlo | `strategy.test.ts` |

## Próximos passos possíveis

- Modelo comportamental dos adversários aprendido das jogadas observadas (hoje: política heurística transparente).
- Na busca de fim de mão, modelar a informação imperfeita dos adversários em vez de supor que conhecem todas as mãos.
