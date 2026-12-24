import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";

import {
  fetchMyDataZip,
  myDataExportRequest,
  myDataFileName,
  settleGlobalRefusal,
  waitForExportServer,
} from "../services/api";
import { SessionEndedError } from "../services/requestFailure";
import { discardFile, downloadBlobOnWeb, saveFileOnDevice } from "./saveFile";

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
 * <p>No aparelho o ZIP é baixado direto para o disco (`downloadAsync`) e só
 * então entregue pelo mesmo caminho do backup das Opções avançadas. O arquivo
 * do cache é apagado no fim, entregue ou não: são todos os dados financeiros
 * da pessoa, e não têm por que ficar esquecidos numa pasta do app.
 *
 * Devolve `false` quando a pessoa desistiu de escolher a pasta (Android).
 */
export async function downloadMyData(): Promise<boolean> {
  const fileName = myDataFileName();
  if (Platform.OS === "web") {
    downloadBlobOnWeb(await fetchMyDataZip(), fileName);
    return true;
  }
  const pasta = FileSystem.cacheDirectory;
  if (!pasta) throw new Error("Sem pasta de cache neste ambiente.");
  const destino = `${pasta}${fileName}`;
  // Antes da espera: a sessão conferida no fim é a de quem tocou no botão
  const { url, headers } = myDataExportRequest();
  try {
    // O `downloadAsync` desiste em 60 s sem resposta, e não há opção que mude
    // isso: o tempo de o servidor acordar não pode sair dessa conta
    if (!(await waitForExportServer())) throw semResposta();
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
    if (myDataExportRequest().headers.Authorization !== headers.Authorization) {
      throw new SessionEndedError();
    }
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
    return await saveFileOnDevice({
      fileName,
      mimeType: "application/zip",
      sourceUri: destino,
    });
  } finally {
    await discardFile(destino);
  }
}
