import * as FileSystem from "expo-file-system";

import { discardFile } from "./saveFile";

/**
 * O que o app deixa no cache com dado da pessoa: exportações e extratos
 * recebidos por "Abrir com" (pelo começo do nome), e as pastas em que os
 * seletores do Expo copiam o arquivo, a foto ou a imagem escolhida. O resto do
 * cache é do próprio app, como as fontes em uso, e fica.
 */
const PERSONAL_PREFIXES = ["economize-", "extrato-recebido-"];
const PICKER_FOLDERS = ["DocumentPicker", "ImagePicker", "Camera"];

/** Apaga esses arquivos. Nunca rejeita; na web não há pasta de cache. */
export async function clearCachedFiles(): Promise<void> {
  const pasta = FileSystem.cacheDirectory;
  if (!pasta) return;
  let nomes: string[];
  try {
    nomes = await FileSystem.readDirectoryAsync(pasta);
  } catch {
    return;
  }
  await Promise.all(
    nomes
      .filter(
        (nome) =>
          PICKER_FOLDERS.includes(nome) ||
          PERSONAL_PREFIXES.some((prefixo) => nome.startsWith(prefixo)),
      )
      .map((nome) => discardFile(`${pasta}${nome}`)),
  );
}
