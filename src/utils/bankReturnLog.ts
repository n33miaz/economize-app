import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Os retornos da conexão bancária que este aparelho já tratou: os que tiveram
 * resposta final do servidor e os erros já mostrados.
 *
 * <p>O Android pode entregar de novo, num processo novo, o link que já foi
 * tratado (reabrir pelos apps recentes repete o link que abriu o app). Um
 * registro repetido conta no servidor como reconexão concluída, então a
 * repetição tem de parar aqui.
 *
 * <p>O identificador sozinho não basta: reconectar um banco traz o MESMO. Por
 * isso cada conexão iniciada põe no endereço de volta a própria marca, e o que
 * se compara é o par. A marca viaja no link, e não só no aparelho, porque a
 * repetição pode chegar com outra conexão já iniciada.
 *
 * <p>Guarda só o par (no erro, um nome fixo no lugar do identificador, e nunca
 * o texto): nenhum token e nada que diga de quem é a conexão. Mora
 * no AsyncStorage para sair junto em "apagar dados locais".
 */
const CHAVE = "@economize_bank_returns";

/** Quantos retornos lembrar; o link repetido é sempre um dos recentes. */
const TETO = 10;

/** O parâmetro do endereço de volta que leva a marca. */
export const MARCA_DA_CONEXAO = "conexao";

/** O que faz as vezes do identificador num retorno de erro. */
export const RETORNO_COM_ERRO = "#erro";

/** A marca de uma conexão que começa agora. */
export const novaMarca = (): string => String(Date.now());

/** A marca que o link trouxe; vazia num link sem ela. */
export function marcaDoLink(url: string): string {
  const query = url.split("#")[0].split("?")[1];
  return new URLSearchParams(query ?? "").get(MARCA_DA_CONEXAO) ?? "";
}

const entrada = (itemId: string, marca: string) => `${marca}:${itemId}`;

async function ler(): Promise<string[]> {
  try {
    const lista = JSON.parse((await AsyncStorage.getItem(CHAVE)) ?? "[]");
    return Array.isArray(lista) ? lista : [];
  } catch {
    // Sem a memória, o retorno segue: perder uma conexão nova é pior do que
    // registrar uma repetida
    return [];
  }
}

export async function jaTratado(
  itemId: string,
  marca: string,
): Promise<boolean> {
  return (await ler()).includes(entrada(itemId, marca));
}

export async function lembrarTratado(
  itemId: string,
  marca: string,
): Promise<void> {
  const nova = entrada(itemId, marca);
  const lista = [nova, ...(await ler()).filter((e) => e !== nova)];
  try {
    await AsyncStorage.setItem(CHAVE, JSON.stringify(lista.slice(0, TETO)));
  } catch {
    // sem onde guardar, uma repetição é registrada de novo
  }
}
