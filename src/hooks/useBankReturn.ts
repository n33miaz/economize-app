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
import * as Haptics from "../utils/haptics";

type Retorno = NonNullable<ReturnType<typeof parseConnectReturn>>;

interface VisitaState {
  /** O retorno lido e ainda não tratado. */
  retorno: Retorno | null;
  /** A URL que abriu o app já foi lida neste processo? */
  aberturaLida: boolean;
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
  aberturaLida: false,
  conectado: false,
}));

/** Guarda o retorno, se a URL for um. Diz se era. */
function receber(url: string | null | undefined): boolean {
  const retorno = parseConnectReturn(url);
  if (!retorno) return false;
  // Fechar o widget não é erro: nada a fazer nem a dizer
  if (!("cancelado" in retorno)) useBankReturnVisit.setState({ retorno });
  return true;
}

async function concluir(retorno: Retorno): Promise<void> {
  if ("cancelado" in retorno) return;
  const { showToast } = useToastStore.getState();
  if ("erro" in retorno) {
    showToast(retorno.erro, "error");
    return;
  }
  const quemPediu = useAuthStore.getState().lastUserKey;
  const conectou = await useConnectorStore
    .getState()
    .finishConnect(retorno.itemId);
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
  // De quem é o retorno à espera: a última pessoa com sessão neste aparelho
  // quando ele chegou. `undefined` é "ainda não há retorno"
  const dono = React.useRef<string | null | undefined>(undefined);

  // Layout, e não `useEffect`: o container de navegação grava o próprio
  // endereço num efeito, e o retorno tem de sair da barra antes disso
  React.useLayoutEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const { href, pathname, search } = window.location;
    if (!receber(href)) return;
    // Limpo depois de ler, para o F5 não reprocessar
    window.history.replaceState(window.history.state, "", pathname + search);
  }, []);

  React.useEffect(() => {
    // Na web a URL inicial é a da carga da página e não muda mais: o endereço
    // lido acima é a única entrada
    if (Platform.OS === "web") return;

    let chegouAgora = false;
    const inscricao = Linking.addEventListener("url", ({ url }) => {
      if (receber(url)) chegouAgora = true;
    });
    if (!useBankReturnVisit.getState().aberturaLida) {
      useBankReturnVisit.setState({ aberturaLida: true });
      Linking.getInitialURL()
        .then((url) => {
          if (!chegouAgora) receber(url);
        })
        .catch(() => {
          // sem URL inicial é o caso normal (o app abriu pelo ícone)
        });
    }
    return () => inscricao.remove();
  }, []);

  React.useEffect(() => {
    if (!retorno) {
      dono.current = undefined;
      return;
    }
    if (!hidratado) return;
    if (dono.current === undefined) dono.current = pessoa;
    if (!temSessao || !liberado || !pronto) return;
    // Consumido ANTES de tratar: nada daqui para a frente o processa de novo
    useBankReturnVisit.setState({ retorno: null });
    // A conexão é de quem a autorizou. Se quem entrou é outra pessoa, ela não
    // pode aparecer na conta errada
    if (dono.current !== null && dono.current !== pessoa) return;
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
