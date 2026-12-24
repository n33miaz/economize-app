/**
 * O desfecho de uma exclusão de conta, decidido num lugar só. Quem chama
 * aplica o resultado e não decide nada.
 *
 * <p>A marca (`pendingDeletion` no authStore) diz de quem é a exclusão que saiu
 * daqui e ficou sem resposta. O servidor exclui a conta e encerra as sessões
 * ANTES de responder: com a marca, um 401 dessa conta PODE ser a resposta que
 * faltou. Com o token vencido não é: o 401 viria de qualquer jeito. Com ele
 * ainda válido, também pode ser a saída de todos os aparelhos feita em outro.
 */

/** De quem é a exclusão sem resposta, e de quando. */
export interface DeletionMark {
  /** O resumo da conta (`userKeyFromToken`). */
  account: string;
  /** Quando saiu a última tentativa; null na marca de uma versão sem a hora. */
  at: number | null;
}

/**
 * Até quando o servidor ainda pode estar trabalhando numa exclusão que o app já
 * deixou de esperar. Antes disso, uma resposta boa só prova que ele não terminou.
 */
export const DELETION_PROOF_DELAY_MS = 10 * 60 * 1000;

/**
 * A marca como veio do disco. A versão anterior gravava só a conta. Sem conta
 * não há marca; uma hora que não é um instante é como não ter hora.
 */
export function readDeletionMark(stored: unknown): DeletionMark | null {
  const { account, at } = (
    typeof stored === "string" ? { account: stored } : (stored ?? {})
  ) as { account?: unknown; at?: unknown };
  if (typeof account !== "string" || account === "") return null;
  return {
    account,
    at: typeof at === "number" && Number.isFinite(at) ? at : null,
  };
}

export interface DeletionEvidence {
  /** A resposta é do próprio pedido de exclusão? */
  deletion: boolean;
  /** Status HTTP; null quando não houve resposta. */
  status: number | null;
  /** A marca de agora; numa exclusão, a de ANTES desta tentativa. */
  before: DeletionMark | null;
  /** A conta que fez o pedido. */
  account: string | null;
  /**
   * O servidor acabou de dar um token novo a esta conta (entrada ou troca de
   * senha)? Aí ela existe, sem prazo.
   */
  newSession?: boolean;
  /** Agora; no desfecho de uma exclusão, a hora em que ela saiu. */
  now?: number;
  /**
   * O token do pedido já tinha vencido quando a recusa chegou? Só pesa no 401;
   * vazio conta como não vencido.
   */
  tokenExpired?: boolean;
}

export interface DeletionDecision {
  /** A marca que fica. */
  mark: DeletionMark | null;
  /**
   * null = a sessão continua. "expired" = encerra e guarda os dados locais para
   * a volta da pessoa. "unconfirmed" = encerra e apaga: a exclusão pode ter
   * acontecido, mas ninguém confirmou.
   */
  end: "unconfirmed" | "expired" | null;
}

export function decideDeletion({
  deletion,
  status,
  before,
  account,
  newSession = false,
  now = Date.now(),
  tokenExpired = false,
}: DeletionEvidence): DeletionDecision {
  const unanswered = before !== null && before.account === account;

  if (status === 401) {
    return unanswered && !tokenExpired
      ? { mark: null, end: "unconfirmed" }
      : { mark: before, end: "expired" };
  }
  if (status === 403 && !deletion) return { mark: before, end: "expired" };

  // Recusas anteriores à leitura da conta: nada dizem da tentativa anterior
  if (status === 403 || status === 426 || status === 429) {
    return { mark: before, end: null };
  }
  // Resposta boa a outro pedido: só prova alguma coisa depois do prazo
  if (!deletion && !newSession && unanswered) {
    // Sem hora, ou com uma no futuro (o relógio do aparelho voltou), não dá para
    // saber a idade da marca: o prazo recomeça agora, e assim sempre termina
    if (before.at === null || before.at > now) {
      return { mark: { ...before, at: now }, end: null };
    }
    if (now - before.at < DELETION_PROOF_DELAY_MS) {
      return { mark: before, end: null };
    }
  }
  // O servidor reconheceu a conta, então ela existe. A marca de outra fica
  if (!deletion || status === 400 || status === 409) {
    return { mark: unanswered ? null : before, end: null };
  }
  // 5xx ou sem resposta: ninguém sabe se a conta foi excluída
  return { mark: account === null ? null : { account, at: now }, end: null };
}
