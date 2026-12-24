// O retorno da conexão bancária chega pela raiz do app, e não pela aba que a
// iniciou: na web o navegador carrega o site de novo, e no aparelho o sistema
// pode ter fechado o app nesse meio-tempo. Aqui as rotas são as de verdade,
// com a tela de Extrato de verdade: o que se prova é que o retorno é lido
// esteja a pessoa onde estiver.
import React from "react";
import { act, render } from "@testing-library/react-native";
import axios from "axios";
import { Linking, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AsyncStorage from "@react-native-async-storage/async-storage";

import Routes from "../routes";
import api from "../services/api";
import { useAccountsStore } from "../store/accountsStore";
import { useAuthStore } from "../store/authStore";
import { useBankReturnStore } from "../store/bankReturnStore";
import { useBankStore } from "../store/bankStore";
import { useCategoriesStore } from "../store/categoriesStore";
import {
  useConnectorStore,
  type FinishConnectResult,
} from "../store/connectorStore";
import { useOpeningStore } from "../store/openingStore";
import { useToastStore } from "../store/toastStore";
import { useVersionStore } from "../store/versionStore";
import { clearLocalData } from "../utils/localData";
import { userKeyFromToken } from "../utils/sessionIdentity";

const mockFocada = { atual: "" };

// As outras telas não participam: um dublê que só diz qual delas está em foco
jest.mock("../components/ScreenErrorBoundary", () => {
  const ReactLib = require("react");
  const { useRoute, useIsFocused } = require("@react-navigation/native");
  const Tela = () => {
    const rota = useRoute();
    const foco = useIsFocused();
    ReactLib.useEffect(() => {
      if (foco) mockFocada.atual = rota.name;
    }, [foco, rota.name]);
    return null;
  };
  const Extrato = require("../screens/BankIntegration").default;
  return {
    __esModule: true,
    withScreenBoundary: (Componente: unknown) =>
      Componente === Extrato
        ? () =>
            ReactLib.createElement(
              ReactLib.Fragment,
              null,
              ReactLib.createElement(Tela),
              ReactLib.createElement(Extrato),
            )
        : Tela,
  };
});

jest.mock("../components/MarketNewsTicker", () => () => null);
jest.mock("../components/AssistantFAB", () => ({
  ...jest.requireActual("../components/AssistantFAB"),
  __esModule: true,
  default: () => null,
}));
jest.mock("../routes/SideRail", () => () => null);

// O esquema vem do manifesto do build, que não existe no jest
jest.mock("expo-linking", () => ({ createURL: () => "economize:///" }));

let mockLiberado = true;
jest.mock("../components/BiometricGate", () => ({
  useAppUnlocked: () => mockLiberado,
}));

const SUCESSO = "Banco conectado. Sincronize para trazer as transações.";
const TENTE_NO_APARELHO =
  "O banco autorizou, mas a conexão ainda não foi registrada. Volte à página do banco e toque em \"Voltar ao aplicativo\".";
const TENTE_NO_SITE =
  "O banco autorizou, mas a conexão ainda não foi registrada. Conecte de novo pelo Extrato em instantes.";
const METRICAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/** Um JWT de mentira: só o `sub` importa para saber de quem é a sessão. */
const tokenDe = (quem: string) =>
  `x.${Buffer.from(JSON.stringify({ sub: `${quem}@exemplo.test` })).toString("base64")}.x`;

const finishConnect = jest.fn();
const showToast = jest.fn();
const osOriginal = Platform.OS;
const redeOriginal = api.defaults.adapter;
const janela = globalThis as unknown as { location?: unknown; history?: unknown };
let ouvintes: ((evento: { url: string }) => void)[] = [];

function comUrlInicial(url: string | null) {
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue(url);
}

/** O navegador na raiz do site, com o retorno no endereço. */
function noSite(hash: string, search = "", pathname = "/") {
  Platform.OS = "web";
  const location = {
    origin: "https://site.test",
    pathname,
    search,
    hash,
    get href() {
      return `https://site.test${this.pathname}${this.search}${this.hash}`;
    },
  };
  janela.location = location;
  janela.history = {
    state: null,
    replaceState: jest.fn((_estado: unknown, _titulo: string, url: string) => {
      // Como o navegador: endereço de outra origem é recusado com exceção
      if (new URL(url, location.href).origin !== location.origin) {
        throw new Error("SecurityError");
      }
      location.hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
    }),
  };
  // O react-native-web devolve aqui o endereço da CARGA da página, para sempre
  comUrlInicial(location.href);
  return location;
}

function entrar(quem = "pessoa") {
  act(() => {
    useAuthStore.getState().completeLogin(tokenDe(quem), "Pessoa");
    useOpeningStore.setState({ done: true });
  });
  dublarStores();
}

// Entrar limpa os stores da sessão; os dublês voltam depois
function dublarStores() {
  const nada = jest.fn().mockResolvedValue(undefined);
  act(() => {
    useBankStore.setState({ fetchTransactions: nada } as never);
    useAccountsStore.setState({ fetchAccounts: nada } as never);
    useCategoriesStore.setState({ fetch: nada } as never);
    useConnectorStore.setState({
      finishConnect,
      checkStatus: nada,
      fetchItems: nada,
    } as never);
    useToastStore.setState({ showToast } as never);
  });
}

async function assentar() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      jest.advanceTimersByTime(200);
      await Promise.resolve();
    });
  }
}

/** O que uma carga nova da página, ou um processo novo, esquece. */
function esquecerVisita() {
  useBankReturnStore.setState(useBankReturnStore.getInitialState(), true);
}

/** O disco do aparelho, que atravessa um processo novo. */
function comDisco() {
  const disco = new Map<string, string>();
  (AsyncStorage.getItem as jest.Mock).mockImplementation(
    async (chave: string) => disco.get(chave) ?? null,
  );
  (AsyncStorage.setItem as jest.Mock).mockImplementation(
    async (chave: string, valor: string) => {
      disco.set(chave, valor);
    },
  );
  return disco;
}

/** No lugar do status: o pedido nem chegou ao servidor. */
const SEM_REDE = 0;

/**
 * O registro de verdade, com o interceptor de verdade: só a rede é dublê.
 * Devolve os identificadores enviados e quem decide cada resposta.
 */
function comRede(responder: (vez: number) => Promise<number>) {
  const enviados: string[] = [];
  api.defaults.adapter = (async (config: { url: string; data: string }) => {
    // O resto do app também busca coisas: aqui só o registro tem resposta
    if (config.url !== "/connectors/items") return new Promise(() => {});
    enviados.push(JSON.parse(config.data).itemId);
    const status = await responder(enviados.length);
    if (status === SEM_REDE) {
      throw Object.assign(new Error("Network Error"), {
        config,
        code: "ERR_NETWORK",
      });
    }
    const response = { status, data: {}, headers: {}, config };
    if (status < 400) return response;
    throw Object.assign(new Error(`status ${status}`), { config, response });
  }) as never;
  finishConnect.mockImplementation(
    useConnectorStore.getInitialState().finishConnect,
  );
  return enviados;
}

/** O link que chega com o app aberto. */
async function chegar(url: string) {
  act(() => ouvintes.forEach((ouvinte) => ouvinte({ url })));
  await assentar();
}

/** Só as mensagens do retorno; o interceptor fala pelo mesmo aviso. */
const vezesDita = (frase: string) =>
  showToast.mock.calls.filter(([dita]) => dita === frase).length;

/** O app aberto por um link num processo novo. */
async function processoNovo(url: string | null) {
  esquecerVisita();
  comUrlInicial(url);
  const tela = abrir();
  await assentar();
  return tela;
}

const abrir = () =>
  render(
    <SafeAreaProvider initialMetrics={METRICAS}>
      <Routes />
    </SafeAreaProvider>,
  );

beforeEach(() => {
  jest.useFakeTimers();
  mockFocada.atual = "";
  mockLiberado = true;
  ouvintes = [];
  esquecerVisita();
  finishConnect.mockReset().mockResolvedValue({ caso: "conectado" });
  showToast.mockReset();
  // Nenhum teste fala com a API de verdade: ela recusa o token de mentira, e
  // o 401 atrasado encerraria a sessão no meio de outro teste
  api.defaults.adapter = () => new Promise(() => {});
  jest.spyOn(Linking, "addEventListener").mockImplementation(((
    _evento: string,
    ouvinte: (evento: { url: string }) => void,
  ) => {
    ouvintes.push(ouvinte);
    return {
      remove: () => {
        ouvintes = ouvintes.filter((o) => o !== ouvinte);
      },
    };
  }) as never);
  comUrlInicial(null);
  useAuthStore.setState({
    hasHydrated: true,
    token: tokenDe("pessoa"),
    userName: "Pessoa",
    lastUserKey: null,
  });
  useOpeningStore.setState({ done: true });
  useVersionStore.setState(useVersionStore.getInitialState(), true);
  dublarStores();
});

afterEach(() => {
  Platform.OS = osOriginal;
  api.defaults.adapter = redeOriginal;
  delete janela.location;
  delete janela.history;
  jest.useRealTimers();
  jest.restoreAllMocks();
  (AsyncStorage.getItem as jest.Mock).mockImplementation(async () => null);
  (AsyncStorage.setItem as jest.Mock).mockImplementation(async () => undefined);
});

describe("retorno da conexão bancária na raiz do app", () => {
  it("conclui a conexão quando o site abre na raiz, já com sessão", async () => {
    noSite("#item=conexao-1");

    abrir();
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(finishConnect).toHaveBeenCalledWith("conexao-1");
    expect(showToast).toHaveBeenCalledWith(SUCESSO, "success");
    expect(mockFocada.atual).toBe("Extrato");
  });

  it("tira o retorno do endereço, e recarregar não conclui de novo", async () => {
    const location = noSite("#item=conexao-1", "?origem=teste");

    const primeira = abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("");
    expect(location.search).toBe("?origem=teste");

    // Recarregar é memória nova com o endereço que ficou na barra
    primeira.unmount();
    finishConnect.mockClear();
    esquecerVisita();
    comUrlInicial(location.href);
    abrir();
    await assentar();

    expect(finishConnect).not.toHaveBeenCalled();
  });

  it("espera a sessão ser restaurada para concluir", async () => {
    useAuthStore.setState({ hasHydrated: false, token: null });
    noSite("#item=conexao-1");

    abrir();
    await assentar();
    expect(finishConnect).not.toHaveBeenCalled();

    act(() =>
      useAuthStore.setState({
        hasHydrated: true,
        token: tokenDe("pessoa"),
        lastUserKey: userKeyFromToken(tokenDe("pessoa")),
      }),
    );
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(mockFocada.atual).toBe("Extrato");
  });

  it("sem sessão nada é enviado, e a entrada na mesma visita conclui", async () => {
    useAuthStore.setState({
      token: null,
      lastUserKey: userKeyFromToken(tokenDe("pessoa")),
    });
    noSite("#item=conexao-1");

    abrir();
    await assentar();
    expect(finishConnect).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();

    entrar("pessoa");
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(finishConnect).toHaveBeenCalledWith("conexao-1");
    expect(mockFocada.atual).toBe("Extrato");
  });

  it("não entrega a conexão a outra pessoa que entre no mesmo aparelho", async () => {
    useAuthStore.setState({
      token: null,
      lastUserKey: userKeyFromToken(tokenDe("pessoa")),
    });
    noSite("#item=conexao-1");
    abrir();
    await assentar();

    entrar("outra");
    await assentar();

    expect(finishConnect).not.toHaveBeenCalled();
    expect(mockFocada.atual).toBe("Principal");
  });

  it("num aparelho que ninguém usou, a primeira pessoa a entrar conclui", async () => {
    useAuthStore.setState({ token: null, lastUserKey: null });
    noSite("#item=conexao-1");
    abrir();
    await assentar();

    entrar("pessoa");
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  it("trancado, espera; destrancou, conclui", async () => {
    mockLiberado = false;
    noSite("#item=conexao-1");
    const tela = abrir();
    await assentar();
    expect(finishConnect).not.toHaveBeenCalled();

    mockLiberado = true;
    tela.rerender(
      <SafeAreaProvider initialMetrics={METRICAS}>
        <Routes />
      </SafeAreaProvider>,
    );
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  it("cancelar volta em silêncio e deixa a pessoa onde estava", async () => {
    const location = noSite("#cancelado=1");

    abrir();
    await assentar();

    expect(finishConnect).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(mockFocada.atual).toBe("Principal");
    expect(location.hash).toBe("");
  });

  it("mostra o motivo que veio no retorno", async () => {
    noSite("#erro=O%20banco%20recusou%20a%20conex%C3%A3o.");

    abrir();
    await assentar();

    expect(finishConnect).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      "O banco recusou a conexão.",
      "error",
    );
  });

  it("diz por que o registro falhou, sem levar ao Extrato", async () => {
    finishConnect.mockResolvedValue({
      caso: "recusado",
      motivo: "Não foi possível registrar a conexão.",
    });
    noSite("#item=conexao-1");

    abrir();
    await assentar();

    expect(showToast).toHaveBeenCalledWith(
      "Não foi possível registrar a conexão.",
      "error",
    );
    expect(mockFocada.atual).toBe("Principal");
  });

  it("não fala com quem já saiu quando o registro termina", async () => {
    let terminar: (resultado: FinishConnectResult) => void = () => {};
    finishConnect.mockReturnValue(
      new Promise<FinishConnectResult>((resolve) => {
        terminar = resolve;
      }),
    );
    noSite("#item=conexao-1");
    abrir();
    await assentar();

    act(() => useAuthStore.setState({ token: null }));
    await act(async () => terminar({ caso: "tentarDeNovo" }));
    await assentar();

    expect(showToast).not.toHaveBeenCalled();
  });

  it("registra logo, e leva ao Extrato quando a cortina de abertura sai", async () => {
    useOpeningStore.setState({ done: false });
    noSite("#item=conexao-1");
    abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();

    act(() => useOpeningStore.getState().finish());
    await assentar();
    expect(showToast).toHaveBeenCalledWith(SUCESSO, "success");

    expect(mockFocada.atual).toBe("Extrato");
    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  it("no aparelho, conclui quando o link abre o app fechado, uma vez só", async () => {
    comUrlInicial("economize:///#item=conexao-2");

    const primeira = abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(finishConnect).toHaveBeenCalledWith("conexao-2");
    expect(mockFocada.atual).toBe("Extrato");

    // A URL inicial é a mesma enquanto o processo viver: remontar as rotas
    // (o que a troca de senha obrigatória faz) não pode reler o retorno
    primeira.unmount();
    abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  it("no aparelho, conclui quando o link chega com o app aberto", async () => {
    abrir();
    await assentar();
    expect(mockFocada.atual).toBe("Principal");

    act(() =>
      ouvintes.forEach((ouvinte) =>
        ouvinte({ url: "economize:///#item=conexao-3" }),
      ),
    );
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(finishConnect).toHaveBeenCalledWith("conexao-3");
    expect(mockFocada.atual).toBe("Extrato");
  });

  it("com o Extrato já aberto, o mesmo retorno tem um leitor só", async () => {
    abrir();
    await assentar();
    for (const item of ["conexao-3", "conexao-4"]) {
      act(() =>
        ouvintes.forEach((ouvinte) =>
          ouvinte({ url: `economize:///#item=${item}` }),
        ),
      );
      await assentar();
    }

    expect(finishConnect.mock.calls).toEqual([["conexao-3"], ["conexao-4"]]);
  });

  describe("com a sessão vencida", () => {
    beforeEach(() => {
      useAuthStore.setState({
        lastUserKey: userKeyFromToken(tokenDe("pessoa")),
      });
    });

    it("guarda o retorno até a mesma pessoa entrar de novo", async () => {
      const enviados = comRede(async (vez) => (vez === 1 ? 401 : 200));
      noSite("#item=x");
      abrir();
      await assentar();
      expect(enviados).toEqual(["x"]);
      expect(useAuthStore.getState().token).toBeNull();

      entrar("pessoa");
      await assentar();

      expect(enviados).toEqual(["x", "x"]);
      expect(mockFocada.atual).toBe("Extrato");
    });

    it("não entrega o retorno guardado a outra pessoa", async () => {
      const enviados = comRede(async (vez) => (vez === 1 ? 401 : 200));
      noSite("#item=x");
      abrir();
      await assentar();

      entrar("outra");
      await assentar();
      expect(enviados).toEqual(["x"]);

      // Descartado de vez: nem a volta da primeira o envia
      act(() => useAuthStore.getState().logout());
      entrar("pessoa");
      await assentar();
      expect(enviados).toEqual(["x"]);
    });

    it("guarda também quando outro pedido encerrou a sessão antes", async () => {
      let responder: (status: number) => void = () => {};
      const enviados = comRede((vez) =>
        vez === 1
          ? new Promise<number>((resolve) => {
              responder = resolve;
            })
          : Promise.resolve(200),
      );
      noSite("#item=x");
      abrir();
      await assentar();

      act(() => useAuthStore.getState().logout());
      await act(async () => responder(401));
      await assentar();
      entrar("pessoa");
      await assentar();

      expect(enviados).toEqual(["x", "x"]);
    });

    it("sessão encerrada antes do envio não manda o retorno por outra", async () => {
      let lerDisco: (valor: null) => void = () => {};
      (AsyncStorage.getItem as jest.Mock).mockReturnValue(
        new Promise((resolve) => {
          lerDisco = resolve;
        }),
      );
      const enviados = comRede(async () => 200);
      noSite("#item=x");
      abrir();
      await assentar();

      act(() => useAuthStore.getState().logout());
      entrar("outra");
      await act(async () => lerDisco(null));
      await assentar();

      expect(enviados).toEqual([]);
    });

    it("outro erro não guarda nada para a próxima entrada", async () => {
      comDisco();
      const link = "economize:///?conexao=1000#item=x";
      const enviados = comRede(async () => 404);
      await processoNovo(link);

      act(() => useAuthStore.getState().logout());
      entrar("pessoa");
      await assentar();
      expect(enviados).toEqual(["x"]);

      // A recusa é definitiva: nem o link entregue de novo repete o pedido
      await chegar(link);
      expect(enviados).toEqual(["x"]);
    });
  });

  describe("o mesmo link entregue de novo", () => {
    const LINK = "economize:///?conexao=1000#item=x";

    it("não conclui outra vez num processo novo", async () => {
      const disco = comDisco();
      const primeira = await processoNovo(LINK);
      expect(finishConnect).toHaveBeenCalledTimes(1);
      primeira.unmount();

      await processoNovo(LINK);

      expect(finishConnect).toHaveBeenCalledTimes(1);
      const guardado = [...disco.values()].join();
      expect(guardado).not.toContain(tokenDe("pessoa"));
      expect(guardado).not.toContain(userKeyFromToken(tokenDe("pessoa")));
    });

    it("não conclui outra vez com outra conexão no meio", async () => {
      comDisco();
      (await processoNovo(LINK)).unmount();
      (await processoNovo("economize:///?conexao=2000#item=y")).unmount();

      await processoNovo(LINK);

      expect(finishConnect.mock.calls).toEqual([["x"], ["y"]]);
    });

    it("deixa passar a reconexão, que traz o mesmo identificador", async () => {
      comDisco();
      (await processoNovo(LINK)).unmount();

      await processoNovo("economize:///?conexao=2000#item=x");

      expect(finishConnect.mock.calls).toEqual([["x"], ["x"]]);
    });

    it.each([
      ["503", 503],
      ["429", 429],
      ["408", 408],
      ["sem rede", SEM_REDE],
    ])("conclui no segundo toque depois de %s", async (_nome, falha) => {
      comDisco();
      // Sem resposta, o interceptor pergunta antes se o servidor está de pé
      jest.spyOn(axios, "get").mockResolvedValue({ status: 200 });
      const enviados = comRede(async (vez) => (vez === 1 ? falha : 200));
      await processoNovo(null);

      await chegar(LINK);
      expect(enviados).toEqual(["x"]);
      expect(vezesDita(TENTE_NO_APARELHO)).toBe(1);
      expect(mockFocada.atual).toBe("Principal");

      await chegar(LINK);
      expect(enviados).toEqual(["x", "x"]);
      expect(vezesDita(SUCESSO)).toBe(1);
      expect(mockFocada.atual).toBe("Extrato");

      // Agora sim houve resposta final
      await chegar(LINK);
      expect(enviados).toEqual(["x", "x"]);
    });

    it("com o app a atualizar, só a tela de atualização fala", async () => {
      comDisco();
      const enviados = comRede(async (vez) => (vez === 1 ? 426 : 200));
      await processoNovo(null);

      await chegar(LINK);
      expect(enviados).toEqual(["x"]);
      expect(useVersionStore.getState().status).toBe("upgrade-required");
      expect(showToast).not.toHaveBeenCalled();

      // O app atualizado é um processo novo, e o mesmo link ainda conclui
      act(() =>
        useVersionStore.setState(useVersionStore.getInitialState(), true),
      );
      await chegar(LINK);
      expect(enviados).toEqual(["x", "x"]);
      expect(vezesDita(SUCESSO)).toBe(1);
    });

    it("no site, que não tem tela de atualização, o 426 é explicado", async () => {
      comRede(async () => 426);
      noSite("#item=x", "?conexao=1000");

      abrir();
      await assentar();

      expect(vezesDita(TENTE_NO_SITE)).toBe(1);
    });

    it("conclui também quando a tela é recriada depois da falha", async () => {
      comDisco();
      const enviados = comRede(async (vez) => (vez === 1 ? 503 : 200));
      (await processoNovo(LINK)).unmount();
      expect(enviados).toEqual(["x"]);

      // O mesmo processo, com o mesmo link como endereço inicial
      abrir();
      await assentar();

      expect(enviados).toEqual(["x", "x"]);
      expect(mockFocada.atual).toBe("Extrato");
    });

    it("no site, a falha manda conectar de novo pelo Extrato", async () => {
      comRede(async () => 503);
      noSite("#item=x", "?conexao=1000");

      abrir();
      await assentar();

      expect(vezesDita(TENTE_NO_SITE)).toBe(1);
      expect(vezesDita(TENTE_NO_APARELHO)).toBe(0);
    });

    it("a recusa que não muda é enviada uma vez só", async () => {
      comDisco();
      const enviados = comRede(async () => 404);
      await processoNovo(null);

      await chegar(LINK);
      await chegar(LINK);

      expect(enviados).toEqual(["x"]);
      expect(showToast).toHaveBeenCalledTimes(1);
    });

    it("não envia nada durante o primeiro registro", async () => {
      comDisco();
      let responder: (status: number) => void = () => {};
      const enviados = comRede(
        () =>
          new Promise<number>((resolve) => {
            responder = resolve;
          }),
      );
      await processoNovo(null);

      await chegar(LINK);
      await chegar(LINK);
      expect(enviados).toEqual(["x"]);

      await act(async () => responder(200));
      await assentar();
      expect(enviados).toEqual(["x"]);
      expect(vezesDita(SUCESSO)).toBe(1);
    });

    it("mostra o erro uma vez, também num processo novo", async () => {
      const disco = comDisco();
      const erro = "economize:///?conexao=1000#erro=Recusado";
      (await processoNovo(erro)).unmount();
      expect(vezesDita("Recusado")).toBe(1);

      (await processoNovo(erro)).unmount();
      expect(vezesDita("Recusado")).toBe(1);
      expect([...disco.values()].join()).not.toContain("Recusado");

      // O de outra conexão é outro aviso
      await processoNovo("economize:///?conexao=2000#erro=Recusado");
      expect(vezesDita("Recusado")).toBe(2);
    });

    it("mostra sempre o erro que veio sem marca", async () => {
      comDisco();
      (await processoNovo("economize:///#erro=Recusado")).unmount();
      await processoNovo("economize:///#erro=Recusado");

      expect(vezesDita("Recusado")).toBe(2);
    });

    it("não conta como tratado o que a sessão vencida recusou", async () => {
      comDisco();
      const enviados = comRede(async (vez) => (vez === 1 ? 401 : 200));
      (await processoNovo(LINK)).unmount();
      entrar("pessoa");

      await processoNovo(LINK);

      expect(enviados).toEqual(["x", "x"]);
    });
  });

  it("tira do endereço também a marca da conexão", async () => {
    const location = noSite("#item=x", "?origem=teste&conexao=1000");

    abrir();
    await assentar();

    expect(finishConnect).toHaveBeenCalledWith("x");
    expect(
      (janela.history as { replaceState: jest.Mock }).replaceState,
    ).toHaveBeenCalledWith(null, "", `${location.pathname}?origem=teste`);
  });

  it("no aparelho, lê o link que chega com a tela recriada", async () => {
    const primeira = abrir();
    await assentar();
    expect(finishConnect).not.toHaveBeenCalled();
    primeira.unmount();

    // O sistema destruiu a tela e manteve o processo: o link vem como novo
    // endereço inicial, e não como evento
    comUrlInicial("economize:///#item=x");
    const segunda = abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
    expect(finishConnect).toHaveBeenCalledWith("x");

    segunda.unmount();
    abrir();
    await assentar();
    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  it("limpa o endereço que começa com duas barras", async () => {
    noSite("#item=x", "?origem=teste&conexao=1000", "//conta/banco");

    abrir();
    await assentar();

    expect(finishConnect).toHaveBeenCalledWith("x");
    expect(
      (janela.history as { replaceState: jest.Mock }).replaceState,
    ).toHaveBeenCalledWith(null, "", "/conta/banco?origem=teste");
  });

  it("telas remontadas durante o registro abrem o Extrato uma vez", async () => {
    let terminar: (resultado: FinishConnectResult) => void = () => {};
    finishConnect.mockReturnValue(
      new Promise<FinishConnectResult>((resolve) => {
        terminar = resolve;
      }),
    );
    comUrlInicial("economize:///#item=x");
    const primeira = abrir();
    await assentar();

    // A troca de senha obrigatória tira as rotas da tela e as devolve depois
    primeira.unmount();
    await act(async () => terminar({ caso: "conectado" }));
    expect(showToast).not.toHaveBeenCalled();
    mockFocada.atual = "";
    const segunda = abrir();
    await assentar();
    expect(mockFocada.atual).toBe("Extrato");
    expect(vezesDita(SUCESSO)).toBe(1);

    // Usado: remontar de novo não leva a pessoa outra vez
    segunda.unmount();
    abrir();
    await assentar();
    expect(mockFocada.atual).toBe("Principal");
    expect(vezesDita(SUCESSO)).toBe(1);
    expect(finishConnect).toHaveBeenCalledTimes(1);
  });

  describe("apagar os dados locais", () => {
    const LINK = "economize:///?conexao=1000#item=conexao-secreta";
    const memoria = () => JSON.stringify(useBankReturnStore.getState());

    it("esquece o endereço do retorno, sem relê-lo por outra pessoa", async () => {
      const primeira = await processoNovo(LINK);
      expect(finishConnect).toHaveBeenCalledTimes(1);

      await act(async () => clearLocalData());
      expect(memoria()).not.toContain("conexao-secreta");

      // O sistema ainda devolve o mesmo endereço inicial
      primeira.unmount();
      entrar("outra");
      abrir();
      await assentar();
      expect(finishConnect).toHaveBeenCalledTimes(1);
    });

    it("não traz de volta o retorno que estava sendo registrado", async () => {
      useAuthStore.setState({
        lastUserKey: userKeyFromToken(tokenDe("pessoa")),
      });
      let responder: (status: number) => void = () => {};
      comRede(
        () =>
          new Promise<number>((resolve) => {
            responder = resolve;
          }),
      );
      await processoNovo(LINK);

      await act(async () => clearLocalData());
      await act(async () => responder(401));
      await assentar();

      expect(memoria()).not.toContain("conexao-secreta");
    });
  });

  it("a troca de senha na mesma sessão mantém o retorno à espera", async () => {
    mockLiberado = false;
    await processoNovo("economize:///#item=x");
    expect(finishConnect).not.toHaveBeenCalled();

    act(() =>
      useAuthStore.getState().renewSession(`${tokenDe("pessoa")}2`, "Pessoa"),
    );
    mockLiberado = true;
    abrir();
    await assentar();

    expect(finishConnect).toHaveBeenCalledTimes(1);
  });
});
