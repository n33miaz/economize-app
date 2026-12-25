import { SessionEndedError } from "../services/requestFailure";
import { useAuthStore } from "../store/authStore";
import { userKeyFromToken } from "./sessionIdentity";

/**
 * A sessão de quem começou um trabalho demorado: o mesmo cuidado para o backup
 * das Opções avançadas e para o ZIP de "Baixar meus dados".
 */

/**
 * A sessão é a pessoa mais a entrada dela, e não o token: a troca de senha o
 * renova no meio do uso, e o arquivo continua sendo de quem o pediu. Um token
 * que não diz de quem é só é igual a ele mesmo.
 */
const sessionOf = ({
  token,
  signIns,
}: {
  token: string | null;
  signIns: number;
}): string | null =>
  token === null ? null : `${signIns}:${userKeyFromToken(token) ?? token}`;

export const currentSession = (): string | null =>
  sessionOf(useAuthStore.getState());

/** A sessão atual, para uma tela: assina tudo o que a comparação usa. */
export const useCurrentSession = (): string | null => useAuthStore(sessionOf);

/**
 * Faz `work` em nome da sessão de agora. `ensureSession` lança quando ela já
 * não é a atual: chame depois de cada espera, antes do que não tem volta.
 *
 * <p>No fim ela é conferida de novo, dê certo ou não: quem recebe o resultado,
 * ou a falha, pode avisar a pessoa sem conferir nada. O de uma sessão encerrada
 * chega como `SessionEndedError`, que não vira aviso.
 */
export async function withinSession<T>(
  work: (ensureSession: () => void) => Promise<T>,
): Promise<T> {
  const session = currentSession();
  const ensureSession = () => {
    if (currentSession() !== session) throw new SessionEndedError();
  };
  try {
    return await work(ensureSession);
  } finally {
    // Lançar aqui troca o resultado, ou a falha, pelo fim da sessão
    ensureSession();
  }
}
