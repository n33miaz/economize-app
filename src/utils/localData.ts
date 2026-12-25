import AsyncStorage from "@react-native-async-storage/async-storage";

import { useAuthStore } from "../store/authStore";
import { useBankReturnStore } from "../store/bankReturnStore";
import { usePreferencesStore } from "../store/preferencesStore";
import { clearPersonalData } from "../store/sessionReset";
import { clearCachedFiles } from "./cachedFiles";
import { forgetDeviceToken } from "./deviceIdentity";

// Apaga o rastro local do app (EC-104): o storage inteiro e o estado em
// memória dos stores, terminando no logout — que troca a árvore de navegação
// para o Login. A ordem importa: com o storage limpo primeiro, cada reset
// regrava apenas os defaults, o estado de primeira instalação.
//
// A diferença para um logout comum: o disco inteiro (inclusive o segredo que
// dispensa o segundo fator neste aparelho), as preferências do APARELHO, e o
// que é da pessoa e só existe aqui — a conversa com o Nino, os favoritos —,
// que um logout comum guarda para a volta dela. O cache do servidor (extrato,
// carteira, contas, carrinho) é apagado pelo `logout()`, pelo manifesto de
// `store/sessionReset`. A lista que vivia aqui, store por store, saiu: era uma
// segunda cópia do mesmo inventário, e foi com duas cópias que o `logout()` ficou
// sem limpar o extrato.
export async function clearLocalData(): Promise<void> {
  await AsyncStorage.clear();
  // O segredo do aparelho confiável saiu do AsyncStorage para o cofre do
  // sistema, e o `clear()` acima não alcança o cofre: sem isto, "apagar dados
  // locais" deixaria o aparelho reconhecido e o segundo fator dispensado. A
  // sessão no cofre é sobrescrita pelo `logout()` do fim. As exportações e os
  // extratos recebidos são arquivos, e o `clear()` também não chega neles
  await Promise.all([forgetDeviceToken(), clearCachedFiles()]);

  // reset() zera inclusive biometricChoiceMade: sem dados locais, o modal do
  // login volta a oferecer a escolha da biometria — coerente com um app recém
  // instalado
  usePreferencesStore.getState().reset();

  // "Apagar dados locais" não espera a próxima pessoa para decidir: apaga
  // agora, e esquece quem foi a última — senão o `set` do logout abaixo
  // regravaria no disco recém-limpo o rastro de quem usou o aparelho
  clearPersonalData();
  // Também o retorno do banco que esperava pela primeira pessoa a entrar
  useBankReturnStore.getState().reset();
  useAuthStore.setState({ lastUserKey: null, pendingDeletion: null });

  useAuthStore.getState().logout();
}

/**
 * A conta foi excluída no servidor, ou pode ter sido (exclusão sem resposta, e
 * a sessão acabou): apaga daqui tudo o que era dela.
 *
 * <p>Vai além do logout, que guarda para a volta da pessoa a conversa com o
 * Nino, os favoritos e o segredo que dispensa o segundo fator: não há volta. E
 * para antes do `clearLocalData`: tema, idioma e tranca são do APARELHO, que
 * outra pessoa pode usar.
 *
 * <p>A sessão cai primeiro, sem esperar nada; o que depende de disco vem
 * depois e não rejeita, porque a exclusão já aconteceu e nenhuma falha daqui
 * pode ser lida como falha dela.
 */
export async function forgetDeletedAccount(): Promise<void> {
  clearPersonalData();
  // Também o retorno do banco que esperava pela primeira pessoa a entrar
  useBankReturnStore.getState().reset();
  useAuthStore.setState({ lastUserKey: null, pendingDeletion: null });
  useAuthStore.getState().logout();
  await Promise.all([forgetDeviceToken(), clearCachedFiles()]);
}
