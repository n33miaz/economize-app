import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import { create } from "zustand";

import {
  fetchMyDataZip,
  myDataExportRequest,
  myDataFileName,
  settleGlobalRefusal,
  waitForExportServer,
} from "../services/api";
import { SessionEndedError, isSessionEnded } from "../services/requestFailure";
import { useAuthStore } from "../store/authStore";
import { userKeyFromToken } from "./sessionIdentity";
import {
  downloadBlobOnWeb,
  saveFileOnDevice,
  withOwnCacheFile,
} from "./saveFile";

/**
 * A sessão que tem um download em curso. Mora aqui, e não na tela: o download
 * continua quando ela fecha. Guardar DE QUEM é faz o fim da sessão soltar a
 * trava sozinho, porque a de outra sessão não prende ninguém.
 */
const useRunningExport = create<{ session: string | null }>(() => ({
  session: null,
}));

const currentToken = (): string | null =>
  myDataExportRequest().headers.Authorization?.replace(/^Bearer /, "") ?? null;

/**
 * A sessão é a pessoa mais a entrada dela, e não o token: a troca de senha o
 * renova no meio do uso, e o arquivo continua sendo de quem o pediu. Um token
 * que não diz de quem é só é igual a ele mesmo.
 */
const currentSession = (): string | null => {
  const token = currentToken();
  if (token === null) return null;
  return `${useAuthStore.getState().signIns}:${userKeyFromToken(token) ?? token}`;
};

const isRunning = (session: string | null): boolean =>
  session !== null && session === currentSession();

/** A sessão atual tem uma exportação em curso? */
export function useMyDataExportRunning(): boolean {
  // assina a sessão também: a troca dela muda a resposta
  useAuthStore((s) => s.token);
  return isRunning(useRunningExport((s) => s.session));
}

/**
 * O erro nativo não diz que foi rede; com o código do axios, a leitura comum
 * de falhas reconhece "não houve resposta".
 */
const semResposta = () =>
  Object.assign(new Error("Download interrompido"), { code: "ERR_NETWORK" });

/** Na recusa, o que foi para o disco no lugar do ZIP é o ProblemDetail. */
async function lerProblema(uri: string): Promise<unknown> {
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(uri));
  } catch {
    return undefined;
  }
}

/**
 * "Baixar meus dados" (LGPD): o ZIP que o servidor monta com tudo da conta.
 *
 * <p>Uma por sessão: com um download em curso, outra chamada não faz pedido
 * nenhum. O arquivo é sempre da sessão que o pediu; se ela acabou no caminho,
 * ele é descartado, e nenhuma falha dele vira aviso para quem entrou.
 *
 * Devolve `false` quando esta chamada não entregou nada e não há o que avisar:
 * já havia uma em curso, ou a pessoa desistiu de escolher a pasta (Android).
 */
export async function downloadMyData(): Promise<boolean> {
  if (isRunning(useRunningExport.getState().session)) return false;
  const session = currentSession();
  useRunningExport.setState({ session });
  const ensureSession = () => {
    if (currentSession() !== session) throw new SessionEndedError();
  };
  try {
    return await deliverMyData(ensureSession);
  } catch (error) {
    ensureSession();
    throw error;
  } finally {
    // Outra sessão pode ter começado a dela: essa trava não é desta chamada
    useRunningExport.setState((s) =>
      s.session === session ? { session: null } : s,
    );
  }
}

/**
 * Web: o cliente HTTP descarta a resposta quando o token mudou no caminho. Se a
 * sessão continua, foi a troca de senha: pede de novo, já com o token novo.
 */
async function fetchZipOnWeb(ensureSession: () => void): Promise<Blob> {
  for (;;) {
    const token = currentToken();
    try {
      const blob = await fetchMyDataZip();
      ensureSession();
      return blob;
    } catch (error) {
      ensureSession();
      if (!isSessionEnded(error) || currentToken() === token) throw error;
    }
  }
}

/**
 * No aparelho o ZIP é baixado direto para o disco (`downloadAsync`) e só então
 * entregue pelo mesmo caminho do backup das Opções avançadas.
 */
async function deliverMyData(ensureSession: () => void): Promise<boolean> {
  const fileName = myDataFileName();
  if (Platform.OS === "web") {
    downloadBlobOnWeb(await fetchZipOnWeb(ensureSession), fileName);
    return true;
  }
  return withOwnCacheFile(fileName, async (destino) => {
    // O `downloadAsync` desiste em 60 s sem resposta, e não há opção que mude
    // isso: o tempo de o servidor acordar não pode sair dessa conta
    if (!(await waitForExportServer())) throw semResposta();
    ensureSession();
    await downloadZip(destino, ensureSession);
    return saveFileOnDevice({
      fileName,
      mimeType: "application/zip",
      sourceUri: destino,
      ensureWanted: ensureSession,
    });
  });
}

/** Baixa o ZIP para `destino`; o que não for 200 vira erro. */
async function downloadZip(
  destino: string,
  ensureSession: () => void,
): Promise<void> {
  for (;;) {
    // Lido a cada pedido: a senha pode ter sido trocada durante a espera
    const token = currentToken();
    const { url, headers } = myDataExportRequest();
    const { status } = await FileSystem.downloadAsync(url, destino, {
      headers,
    }).catch(() => {
      throw semResposta();
    });
    // Lido antes de conferir a sessão: entre a conferência e a recusa não pode
    // haver espera, ou o 401 de quem saiu cairia sobre quem entrou
    const problema = status === 200 ? undefined : await lerProblema(destino);
    // O download não passa pelo interceptor, que descartaria a resposta de uma
    // sessão encerrada: sem isto, o ZIP de quem saiu se abriria para outra pessoa
    ensureSession();
    if (status === 200) return;
    // A recusa é do token que a troca de senha acabou de derrubar, e não desta
    // sessão: pede de novo com o atual
    if ((status === 401 || status === 403) && currentToken() !== token) continue;
    // mesmo formato (e marca) do erro do axios: quem mostra a falha lê o
    // status dali
    const erro = Object.assign(new Error(`HTTP ${status}`), {
      isAxiosError: true,
      response: { status, data: problema },
    });
    throw settleGlobalRefusal(erro, token) ?? erro;
  }
}
