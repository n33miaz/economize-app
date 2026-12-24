import React from "react";
import { Linking, Platform } from "react-native";
import { create } from "zustand";
import { useAppUnlocked } from "../components/BiometricGate";
import {
  navigateToStatement,
  type StatementNavigator,
} from "../routes/navigateToStatement";
import { useAuthStore } from "../store/authStore";
import { parseConnectReturn, useConnectorStore } from "../store/connectorStore";
import { useOpeningStore } from "../store/openingStore";
import { useToastStore } from "../store/toastStore";
import {
  jaTratado,
  lembrarTratado,
  MARCA_DA_CONEXAO,
  marcaDoLink,
} from "../utils/bankReturnLog";
import * as Haptics from "../utils/haptics";

type Retorno =
  | { itemId: string; marca: string }
  | Exclude<
      NonNullable<ReturnType<typeof parseConnectReturn>>,
      { itemId: string } | { cancelado: true }
    >;

interface VisitaState {
  /** O retorno lido e ainda não tratado. */
  retorno: Retorno | null;
  /**
   * De quem é o retorno à espera: a última pessoa com sessão neste aparelho
   * quando ele chegou. `undefined` é "ainda não se sabe".
   */
  dono: string | null | undefined;
  /**
   * O último endereço inicial lido neste processo. É comparado, e não só
   * marcado como lido: o Android pode destruir a tela e manter o processo, e
   * o link seguinte chega como um endereço inicial novo.
   */
  aberturaLida: string | null;
  /** A conexão foi registrada e falta levar a pessoa ao Extrato. */
  conectado: boolean;
}

/**
 * O que se sabe do retorno nesta visita. Mora fora do componente porque as
 * rotas podem ser remontadas (a troca de senha obrigatória faz isso), e fora
 * do connectorStore porque aquele é zerado em toda entrada — e o retorno que
 * chegou sem sessão tem justamente de atravessar o login.
 */
export const useBankReturnVisit = create<VisitaState>(() => ({
  retorno: null,
  dono: undefined,
  aberturaLida: null,
  conectado: false,
}));

/** Guarda o retorno, se a URL for um. Diz se era. */
function receber(url: string | null | undefined): boolean {
  const lido = parseConnectReturn(url);
  if (!url || !lido) return false;
  // Fechar o widget não é erro: nada a fazer nem a dizer
  if ("cancelado" in lido) return true;
  const retorno =
    "itemId" in lido ? { ...lido, marca: marcaDoLink(url) } : lido;
  useBankReturnVisit.setState({ retorno, dono: undefined });
  return true;
}

/**
 * Devolve à espera um retorno que não chegou a ser registrado. Só com dono
 * conhecido, para a próxima entrada decidir; um retorno mais novo prevalece.
 */
function devolver(retorno: Retorno, dono: string | null): void {
  if (dono === null || useBankReturnVisit.getState().retorno) return;
  useBankReturnVisit.setState({ retorno, dono });
}

/** O endereço sem o retorno: sai o fragmento e a marca, fica o resto. */
function semRetorno(pathname: string, search: string): string {
  const query = new URLSearchParams(search);
  if (!query.has(MARCA_DA_CONEXAO)) return pathname + search;
  query.delete(MARCA_DA_CONEXAO);
  const resto = query.toString();
  return resto ? `${pathname}?${resto}` : pathname;
}

async function concluir(retorno: Retorno): Promise<void> {
  const { showToast } = useToastStore.getState();
  if ("erro" in retorno) {
    showToast(retorno.erro, "error");
    return;
  }
  const { itemId, marca } = retorno;
  const { token: tokenDeQuemPediu, lastUserKey: quemPediu } =
    useAuthStore.getState();
  if (await jaTratado(itemId, marca)) return;
  // A sessão trocou durante a leitura do disco: a próxima entrada decide
  if (useAuthStore.getState().token !== tokenDeQuemPediu) {
    devolver(retorno, quemPediu);
    return;
  }
  const conectou = await useConnectorStore.getState().finishConnect(itemId);
  if (!conectou && useConnectorStore.getState().sessaoVencida) {
    devolver(retorno, quemPediu);
    return;
  }
  await lembrarTratado(itemId, marca);
  // O registro leva o tempo da rede: quem saiu nesse meio-tempo não recebe
  // aviso nem é levado a tela nenhuma
  const { token, lastUserKey } = useAuthStore.getState();
  if (!token || lastUserKey !== quemPediu) return;
  if (!conectou) {
    showToast(
      useConnectorStore.getState().error || "Não foi possível conectar.",
      "error",
    );
    return;
  }
  useBankReturnVisit.setState({ conectado: true });
}

/**
 * EC-106: o retorno da ponte de conexão bancária.
 *
 * Vive na RAIZ da navegação, e não na aba de Extrato que inicia a conexão: na
 * web a ponte devolve para a raiz do site, que carrega de novo e abre no
 * Início; no aparelho o sistema pode ter fechado o app enquanto a pessoa
 * estava no banco. Nos dois casos aquela aba ainda não existe.
 *
 * Aqui o retorno é lido uma vez e espera o que faltar: a sessão ser
 * restaurada, a pessoa entrar, o app ser destrancado, as rotas ficarem prontas.
 *
 * @param pronto o container de navegação já aceita `navigate`
 */
export function useBankReturn(
  navegador: StatementNavigator,
  pronto: boolean,
): void {
  const retorno = useBankReturnVisit((s) => s.retorno);
  const hidratado = useAuthStore((s) => s.hasHydrated);
  const temSessao = useAuthStore((s) => Boolean(s.token));
  const pessoa = useAuthStore((s) => s.lastUserKey);
  const conectado = useBankReturnVisit((s) => s.conectado);
  const cortinaSaiu = useOpeningStore((s) => s.done);
  const liberado = useAppUnlocked();

  // Layout, e não `useEffect`: o container de navegação grava o próprio
  // endereço num efeito, e o retorno tem de sair da barra antes disso
  React.useLayoutEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const { href, pathname, search } = window.location;
    if (!receber(href)) return;
    // Limpo depois de ler, para o F5 não reprocessar
    window.history.replaceState(
      window.history.state,
      "",
      semRetorno(pathname, search),
    );
  }, []);

  React.useEffect(() => {
    // Na web a URL inicial é a da carga da página e não muda mais: o endereço
    // lido acima é a única entrada
    if (Platform.OS === "web") return;

    let chegouAgora = false;
    const inscricao = Linking.addEventListener("url", ({ url }) => {
      if (receber(url)) chegouAgora = true;
    });
    Linking.getInitialURL()
      .then((url) => {
        // O mesmo endereço é a mesma abertura: remontar as rotas não o relê
        if (!url || url === useBankReturnVisit.getState().aberturaLida) return;
        useBankReturnVisit.setState({ aberturaLida: url });
        if (!chegouAgora) receber(url);
      })
      .catch(() => {
        // sem URL inicial é o caso normal (o app abriu pelo ícone)
      });
    return () => inscricao.remove();
  }, []);

  React.useEffect(() => {
    if (!retorno || !hidratado) return;
    if (useBankReturnVisit.getState().dono === undefined) {
      useBankReturnVisit.setState({ dono: pessoa });
    }
    if (!temSessao || !liberado || !pronto) return;
    const { dono } = useBankReturnVisit.getState();
    // Consumido ANTES de tratar: só volta à espera se a sessão tiver vencido
    useBankReturnVisit.setState({ retorno: null, dono: undefined });
    // A conexão é de quem a autorizou. Se quem entrou é outra pessoa, ela não
    // pode aparecer na conta errada
    if (dono !== null && dono !== pessoa) return;
    void concluir(retorno);
  }, [retorno, hidratado, temSessao, pessoa, liberado, pronto]);

  React.useEffect(() => {
    if (!conectado) return;
    if (temSessao) {
      // A pilha é remontada quando a cortina de abertura sai, e a aba interna
      // escolhida antes disso se perde: o registro não espera, a ida espera
      if (!cortinaSaiu) return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigateToStatement(navegador);
      useToastStore
        .getState()
        .showToast(
          "Banco conectado. Sincronize para trazer as transações.",
          "success",
        );
    }
    // Sem sessão, quem conectou já saiu: não sobra aviso para quem entrar
    useBankReturnVisit.setState({ conectado: false });
  }, [conectado, temSessao, cortinaSaiu, navegador]);
}
