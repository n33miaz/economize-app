import * as FileSystem from "expo-file-system";

import { EXPORT_PREFIX, discardFile, isOwnExportFolder } from "./saveFile";

/**
 * O que o app deixa no cache com dado da pessoa: exportações e extratos
 * recebidos por "Abrir com" (pelo começo do nome), e as pastas em que os
 * seletores do Expo copiam o arquivo, a foto ou a imagem escolhida. O resto do
 * cache é do próprio app, como as fontes em uso, e fica.
 */
const PERSONAL_PREFIXES = [EXPORT_PREFIX, "extrato-recebido-"];
const PICKER_FOLDERS = ["DocumentPicker", "ImagePicker", "Camera"];

/** Apaga do cache o que `matches` escolher. Nunca rejeita; na web não há pasta. */
async function clearFromCache(
  matches: (nome: string) => boolean,
): Promise<void> {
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
      .filter(matches)
      .map((nome) => discardFile(`${pasta}${nome}`)),
  );
}

/** Apaga todos esses arquivos. */
export const clearCachedFiles = (): Promise<void> =>
  clearFromCache(
    (nome) =>
      PICKER_FOLDERS.includes(nome) ||
      PERSONAL_PREFIXES.some((prefixo) => nome.startsWith(prefixo)),
  );

/**
 * Na abertura do app: apaga as exportações que uma execução anterior não chegou
 * a apagar, porque o app foi fechado com a folha de compartilhar ou o seletor de
 * pasta aberto. Extratos recebidos e cópias dos seletores ficam: uma tela ainda
 * pode precisar deles.
 */
export const clearLeftoverExports = (): Promise<void> =>
  clearFromCache(
    (nome) => nome.startsWith(EXPORT_PREFIX) && !isOwnExportFolder(nome),
  );
