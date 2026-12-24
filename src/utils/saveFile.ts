import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

/**
 * Entregar um arquivo à pessoa — o mesmo caminho para o backup JSON das
 * Opções avançadas e para o ZIP de "Baixar meus dados".
 */

/**
 * Web: Blob + âncora. O navegador não tem o share sheet nativo confiável, e
 * isto funciona em todos, sem lib nova.
 */
export function downloadBlobOnWeb(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revogar na mesma volta do `click()` cancela o download no Safari: ele só
  // começa a ler o blob depois. Um segundo de folga basta e não vaza nada
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface DeviceFile {
  fileName: string;
  mimeType: string;
  /** Conteúdo em texto (o backup JSON)... */
  text?: string;
  /** ...ou um arquivo já baixado no cache do app (o ZIP, que é binário). */
  sourceUri?: string;
  /**
   * Conferido depois de cada espera, antes de gravar e de compartilhar: lança
   * quando o arquivo já não deve ser entregue, e o que tiver sido criado na
   * pasta escolhida é apagado.
   */
  ensureWanted?: () => void;
}

/** Apaga sem reclamar: a limpeza nunca pode esconder o resultado da entrega. */
export async function discardFile(uri: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // o cache é do sistema, que o esvazia sozinho quando precisar
  }
}

/** Começo do nome de toda pasta de exportação no cache. */
export const EXPORT_PREFIX = "economize-";

/** As pastas que ESTA execução do app criou; as outras são de uma anterior. */
const ownFolders = new Set<string>();

export const isOwnExportFolder = (name: string): boolean =>
  ownFolders.has(name);

/**
 * Empresta a `use` um endereço no cache que nenhuma outra entrega tem, e apaga
 * só ele no fim, dê certo ou não: são dados financeiros da pessoa.
 *
 * <p>O que é único é a PASTA, e não o arquivo: o share sheet do iOS mostra e
 * salva o nome do próprio arquivo. O prefixo é o que `cachedFiles` procura: se o
 * app for fechado com a folha aberta, quem apaga a pasta é a abertura seguinte.
 */
export async function withOwnCacheFile<T>(
  fileName: string,
  use: (uri: string) => Promise<T>,
): Promise<T> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) throw new Error("Sem pasta de cache neste ambiente.");
  const nome = `${EXPORT_PREFIX}${Date.now()}-${ownFolders.size + 1}`;
  // Anotada antes de existir: a limpeza da abertura nunca a vê sem dono
  ownFolders.add(nome);
  const pasta = `${cache}${nome}/`;
  try {
    await FileSystem.makeDirectoryAsync(pasta, { intermediates: true });
    return await use(`${pasta}${fileName}`);
  } finally {
    await discardFile(pasta);
  }
}

/**
 * Apaga o arquivo recém-criado na pasta que a pessoa escolheu, e só ele.
 *
 * <p>Confere antes que ele existe: no Android, para um endereço que já não leva
 * a arquivo nenhum, o `deleteAsync` recorre à PASTA escolhida.
 */
async function discardCreatedFile(uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri).catch(() => null);
  if (info?.exists && !info.isDirectory) await discardFile(uri);
}

/**
 * Entrega o arquivo como ARQUIVO no aparelho, e não como texto do share sheet.
 *
 * `Share.share({ message })` atravessa o Binder do Android, que tem teto de
 * ~1 MB por transação: o extrato de dois anos passa disso e o app morria com
 * TransactionTooLargeException. Por isso o conteúdo vai para o disco e só o
 * endereço circula.
 *
 * - iOS: grava no cache (ou usa o já baixado) e compartilha a URL do arquivo
 *   (o share sheet do iOS aceita `url` local e oferece "Salvar em Arquivos").
 * - Android: o `Share` do React Native ignora `url` ali, e o `expo-sharing`
 *   não está instalado. O caminho sem dependência nova é o Storage Access
 *   Framework do próprio expo-file-system: a pessoa escolhe a pasta
 *   (Downloads, Drive...) e o arquivo é gravado lá direto. Binário atravessa
 *   em base64, que é a única codificação binária do módulo.
 *
 * Devolve `false` quando a pessoa desistiu de escolher a pasta.
 */
export async function saveFileOnDevice(file: DeviceFile): Promise<boolean> {
  if (Platform.OS === "android") {
    const saf = FileSystem.StorageAccessFramework;
    const permissao = await saf.requestDirectoryPermissionsAsync();
    if (!permissao.granted) return false;
    // Lido antes de criar: uma leitura que falha não deixa arquivo vazio
    const base64 =
      file.text === undefined && file.sourceUri
        ? await FileSystem.readAsStringAsync(file.sourceUri, {
            encoding: FileSystem.EncodingType.Base64,
          })
        : undefined;
    file.ensureWanted?.();
    // O SAF acrescenta a extensão pelo tipo: passar "x.json" viraria "x.json.json"
    const uri = await saf.createFileAsync(
      permissao.directoryUri,
      file.fileName.replace(/\.[a-z0-9]+$/i, ""),
      file.mimeType,
    );
    try {
      file.ensureWanted?.();
      if (base64 !== undefined) {
        await FileSystem.writeAsStringAsync(uri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } else if (file.text !== undefined) {
        await FileSystem.writeAsStringAsync(uri, file.text);
      }
      file.ensureWanted?.();
    } catch (error) {
      await discardCreatedFile(uri);
      throw error;
    }
    return true;
  }
  const share = async (url: string) => {
    file.ensureWanted?.();
    await Share.share({ title: file.fileName, url });
    return true;
  };
  // Um `sourceUri` é de quem baixou, e quem baixou o apaga
  if (file.sourceUri) return share(file.sourceUri);
  return withOwnCacheFile(file.fileName, async (uri) => {
    file.ensureWanted?.();
    await FileSystem.writeAsStringAsync(uri, file.text ?? "");
    return share(uri);
  });
}
