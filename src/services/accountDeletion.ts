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
export interface DeletionEvidence {
  /** A resposta é do próprio pedido de exclusão? */
  deletion: boolean;
  /** Status HTTP; null quando não houve resposta. */
  status: number | null;
  /** A marca de agora; numa exclusão, a de ANTES desta tentativa. */
  before: string | null;
  /** A conta que fez o pedido. */
  account: string | null;
  /**
   * O token do pedido já tinha vencido quando a recusa chegou? Só pesa no 401;
   * vazio conta como não vencido.
   */
  tokenExpired?: boolean;
}

export interface DeletionDecision {
  /** A marca que fica. */
  mark: string | null;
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
  tokenExpired = false,
}: DeletionEvidence): DeletionDecision {
  const unanswered = before !== null && before === account;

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
  // O servidor reconheceu a conta, então ela existe. A marca de outra fica
  if (!deletion || status === 400 || status === 409) {
    return { mark: unanswered ? null : before, end: null };
  }
  // 5xx ou sem resposta: ninguém sabe se a conta foi excluída
  return { mark: account, end: null };
}
