// O retorno da conexão bancária chega pela raiz do app, e não pela aba que a
// iniciou: na web o navegador carrega o site de novo, e no aparelho o sistema
// pode ter fechado o app nesse meio-tempo. Aqui as rotas são as de verdade,
// com a tela de Extrato de verdade: o que se prova é que o retorno é lido
// esteja a pessoa onde estiver.
import React from "react";
import { act, render } from "@testing-library/react-native";
import { Linking, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useBankReturnVisit } from "../hooks/useBankReturn";
import Routes from "../routes";
import { useAccountsStore } from "../store/accountsStore";
import { useAuthStore } from "../store/authStore";
import { useBankStore } from "../store/bankStore";
import { useCategoriesStore } from "../store/categoriesStore";
import { useConnectorStore } from "../store/connectorStore";
import { useOpeningStore } from "../store/openingStore";
import { useToastStore } from "../store/toastStore";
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
const janela = globalThis as unknown as { location?: unknown; history?: unknown };
let ouvintes: ((evento: { url: string }) => void)[] = [];

function comUrlInicial(url: string | null) {
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue(url);
}

/** O navegador na raiz do site, com o retorno no endereço. */
function noSite(hash: string, search = "") {
  Platform.OS = "web";
  const location = {
    origin: "https://site.test",
    pathname: "/",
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

/** O que uma carga nova da página esquece. */
function esquecerVisita() {
  useBankReturnVisit.setState({
    retorno: null,
    aberturaLida: false,
    conectado: false,
  });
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
  finishConnect.mockReset().mockResolvedValue(true);
  showToast.mockReset();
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
  dublarStores();
});

afterEach(() => {
  Platform.OS = osOriginal;
  delete janela.location;
  delete janela.history;
  jest.useRealTimers();
  jest.restoreAllMocks();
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
    finishConnect.mockImplementation(async () => {
      useConnectorStore.setState({ error: "Não foi possível registrar a conexão." });
      return false;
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
    let terminar: (ok: boolean) => void = () => {};
    finishConnect.mockReturnValue(
      new Promise<boolean>((resolve) => {
        terminar = resolve;
      }),
    );
    noSite("#item=conexao-1");
    abrir();
    await assentar();

    act(() => useAuthStore.setState({ token: null }));
    await act(async () => terminar(false));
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
});
