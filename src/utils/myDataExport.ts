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
import { SessionEndedError } from "../services/requestFailure";
import { useAuthStore } from "../store/authStore";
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

const currentSession = (): string | null =>
  myDataExportRequest().headers.Authorization ?? null;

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
 * No aparelho o ZIP é baixado direto para o disco (`downloadAsync`) e só então
 * entregue pelo mesmo caminho do backup das Opções avançadas.
 */
async function deliverMyData(ensureSession: () => void): Promise<boolean> {
  const fileName = myDataFileName();
  if (Platform.OS === "web") {
    const blob = await fetchMyDataZip();
    ensureSession();
    downloadBlobOnWeb(blob, fileName);
    return true;
  }
  const { url, headers } = myDataExportRequest();
  return withOwnCacheFile(fileName, async (destino) => {
    // O `downloadAsync` desiste em 60 s sem resposta, e não há opção que mude
    // isso: o tempo de o servidor acordar não pode sair dessa conta
    if (!(await waitForExportServer())) throw semResposta();
    ensureSession();
    const resultado = await FileSystem.downloadAsync(url, destino, {
      headers,
    }).catch(() => {
      throw semResposta();
    });
    // Lido antes de conferir a sessão: entre a conferência e a recusa não pode
    // haver espera, ou o 401 de quem saiu cairia sobre quem entrou
    const problema =
      resultado.status === 200 ? undefined : await lerProblema(destino);
    // O download não passa pelo interceptor, que descartaria a resposta de uma
    // sessão encerrada: sem isto, o ZIP de quem saiu se abriria para outra pessoa
    ensureSession();
    if (resultado.status !== 200) {
      // mesmo formato (e marca) do erro do axios: quem mostra a falha lê o
      // status dali
      const erro = Object.assign(new Error(`HTTP ${resultado.status}`), {
        isAxiosError: true,
        response: { status: resultado.status, data: problema },
      });
      const token = headers.Authorization?.replace(/^Bearer /, "");
      throw settleGlobalRefusal(erro, token) ?? erro;
    }
    return saveFileOnDevice({
      fileName,
      mimeType: "application/zip",
      sourceUri: destino,
      ensureWanted: ensureSession,
    });
  });
}
