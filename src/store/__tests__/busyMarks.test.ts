// A marca de ocupado (`isLoading`, `isSaving`, `isLinking`…) quando a sessão
// acaba no meio do pedido.
//
// A troca de senha renova o token sem limpar store nenhum: a resposta do
// pedido antigo volta como "sessão encerrada", e só quem ligou a marca pode
// desligá-la. Já quando OUTRA sessão entrou, a limpeza desligou tudo, e uma
// marca ligada é de quem entrou: a resposta atrasada não pode tocar nela.
import * as services from "../../services/api";
import { SessionEndedError } from "../../services/requestFailure";
import { clearSessionData } from "../sessionReset";
import { useAccountsStore } from "../accountsStore";
import { useAiSettingsStore } from "../aiSettingsStore";
import { useAnalyticsStore } from "../analyticsStore";
import { useBankStore } from "../bankStore";
import { useCatalogStore } from "../catalogStore";
import { useCategoriesStore } from "../categoriesStore";
import { useCommitmentsStore } from "../commitmentsStore";
import { useConnectorStore } from "../connectorStore";
import { useFamilyStore } from "../familyStore";
import { useImportSourcesStore } from "../importSourcesStore";
import { useInstallmentsStore } from "../installmentsStore";
import { useInvestmentStore } from "../investmentStore";
import { useNewsStore } from "../newsStore";
import { useRecurrenceStore } from "../recurrenceStore";
import { useReportsStore } from "../reportsStore";
import { useReviewStore } from "../reviewStore";
import { useUserStore } from "../userStore";
import { useWalletStore } from "../walletStore";
import { useWishStore } from "../wishStore";

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: "file:///extrato.ofx", name: "extrato.ofx" }],
  })),
}));

// A rede inteira é uma só promessa, que o teste recusa quando quiser
let mockResposta: Promise<never>;
let recusar: (erro: unknown) => void = () => {};
jest.mock("../../services/api", () => {
  const real = jest.requireActual("../../services/api");
  const pedir = () => mockResposta;
  const dublado = Object.fromEntries(
    Object.entries(real).map(([nome, valor]) => [
      nome,
      typeof valor === "function" &&
      /^(get|list|create|update|delete|save|sync|apply|confirm|recategorize|test|upload|register|unlink)[A-Z]/.test(
        nome,
      ) &&
      nome !== "getApiErrorStatus"
        ? pedir
        : valor,
    ]),
  );
  return {
    ...dublado,
    __esModule: true,
    default: { get: pedir, post: pedir, put: pedir, delete: pedir },
  };
});

interface Store {
  getState: () => object;
  setState: (parcial: never) => void;
  getInitialState: () => object;
}

const JANELA = { month: "2026-08" } as never;
const ESCOLHA = { transactionIds: ["t1"], categoryId: "c1" } as never;

const PEDIDOS: [string, Store, () => Promise<unknown>][] = [
  ["accounts: contas", useAccountsStore, () => useAccountsStore.getState().fetchAccounts()],
  ["accounts: faturas", useAccountsStore, () => useAccountsStore.getState().fetchInvoices("a1")],
  ["aiSettings: carregar", useAiSettingsStore, () => useAiSettingsStore.getState().load()],
  ["aiSettings: salvar", useAiSettingsStore, () => useAiSettingsStore.getState().save("OPENROUTER" as never, "m", "k")],
  ["aiSettings: remover", useAiSettingsStore, () => useAiSettingsStore.getState().remove()],
  ["aiSettings: testar", useAiSettingsStore, () => useAiSettingsStore.getState().test({} as never)],
  ["analytics: período", useAnalyticsStore, () => useAnalyticsStore.getState().fetchMonthly("2026-08")],
  ["bank: primeira carga", useBankStore, () => useBankStore.getState().fetchTransactions(true)],
  [
    "bank: recarga",
    useBankStore,
    () => {
      useBankStore.setState({ historyComplete: true });
      return useBankStore.getState().fetchTransactions(true);
    },
  ],
  ["bank: importar", useBankStore, () => useBankStore.getState().importStatement()],
  [
    "bank: arquivo recebido",
    useBankStore,
    () => {
      useBankStore.setState({ arquivoRecebido: "file:///extrato.ofx" });
      return useBankStore.getState().importarArquivoRecebido();
    },
  ],
  ["catalog: lista", useCatalogStore, () => useCatalogStore.getState().fetch([] as never)],
  [
    "catalog: mais itens",
    useCatalogStore,
    () => {
      useCatalogStore.setState({
        page: { hasMore: true, nextCursor: "c", rankEpoch: 1 } as never,
      });
      return useCatalogStore.getState().fetchMore([] as never);
    },
  ],
  ["categories: lista", useCategoriesStore, () => useCategoriesStore.getState().fetch()],
  ["categories: criar", useCategoriesStore, () => useCategoriesStore.getState().create({} as never)],
  ["categories: salvar", useCategoriesStore, () => useCategoriesStore.getState().update("c1", {} as never)],
  ["categories: remover", useCategoriesStore, () => useCategoriesStore.getState().remove("c1")],
  ["commitments", useCommitmentsStore, () => useCommitmentsStore.getState().fetchCommitments()],
  [
    "connector: endereço da conexão",
    useConnectorStore,
    () => {
      useConnectorStore.setState({
        status: {
          enabled: true,
          configured: true,
          itemCount: 0,
          widget: { scriptUrl: "https://cdn.exemplo.test/w.js", kind: "exemplo" },
        },
      });
      return useConnectorStore.getState().buildConnectUrl("economize://");
    },
  ],
  ["connector: registro", useConnectorStore, () => useConnectorStore.getState().finishConnect("x")],
  ["connector: sincronização", useConnectorStore, () => useConnectorStore.getState().runSync()],
  ["family: casa", useFamilyStore, () => useFamilyStore.getState().fetchFamily()],
  ["family: análise", useFamilyStore, () => useFamilyStore.getState().fetchAnalytics(JANELA)],
  ["family: extrato", useFamilyStore, () => useFamilyStore.getState().fetchTransactions({ range: JANELA })],
  ["importSources", useImportSourcesStore, () => useImportSourcesStore.getState().fetchSources()],
  ["installments", useInstallmentsStore, () => useInstallmentsStore.getState().fetchInstallments()],
  ["investment: fatia", useInvestmentStore, () => useInvestmentStore.getState().fetchSummary()],
  ["investment: cotação", useInvestmentStore, () => useInvestmentStore.getState().fetchQuote("AAPL")],
  ["investment: sincronização", useInvestmentStore, () => useInvestmentStore.getState().sync()],
  ["news", useNewsStore, () => useNewsStore.getState().fetch()],
  ["recurrence: séries", useRecurrenceStore, () => useRecurrenceStore.getState().fetchSeries()],
  ["recurrence: descartadas", useRecurrenceStore, () => useRecurrenceStore.getState().fetchDismissed()],
  ["recurrence: previsão", useRecurrenceStore, () => useRecurrenceStore.getState().fetchForecast(3, 0)],
  ["reports: lista", useReportsStore, () => useReportsStore.getState().fetch("MONTHLY" as never)],
  ["reports: gerar", useReportsStore, () => useReportsStore.getState().generate("MONTHLY" as never, "a", "b")],
  ["review: fila", useReviewStore, () => useReviewStore.getState().fetchQueue()],
  ["review: aplicar", useReviewStore, () => useReviewStore.getState().apply([ESCOLHA])],
  ["review: aplicar em levas", useReviewStore, () => useReviewStore.getState().applyMany([ESCOLHA])],
  ["review: reexaminar", useReviewStore, () => useReviewStore.getState().recategorize()],
  ["review: confirmar tudo", useReviewStore, () => useReviewStore.getState().confirmAll()],
  ["user: perfil", useUserStore, () => useUserStore.getState().fetchMe()],
  ["user: nome", useUserStore, () => useUserStore.getState().updateName("Nome")],
  ["wallet: lista", useWalletStore, () => useWalletStore.getState().fetchTransactions(true)],
  ["wallet: adicionar", useWalletStore, () => useWalletStore.getState().addTransaction({} as never)],
  ["wallet: remover", useWalletStore, () => useWalletStore.getState().removeTransaction("w1")],
  ["wish: lista", useWishStore, () => useWishStore.getState().fetch()],
  ["wish: renda", useWishStore, () => useWishStore.getState().fetchIncome()],
  ["wish: comprometido", useWishStore, () => useWishStore.getState().fetchCommitted()],
  ["wish: padrão", useWishStore, () => useWishStore.getState().fetchIncomePattern()],
];

/** O nome de uma marca de ocupado, no estado ou dentro de uma fatia dele. */
const MARCA =
  /^(is[A-Z]\w*ing(More|History|Dismissed|Items|Stats)?|loading|syncing)$/;

/** As marcas ligadas, com o caminho de cada uma (`invoices.a1.isLoading`). */
function ligadas(valor: unknown, caminho = "", dentroDeMarca = false): string[] {
  if (valor === true && dentroDeMarca) return [caminho];
  if (!valor || typeof valor !== "object" || valor instanceof Map) return [];
  return Object.entries(valor).flatMap(([chave, v]) =>
    ligadas(
      v,
      caminho ? `${caminho}.${chave}` : chave,
      dentroDeMarca || MARCA.test(chave),
    ),
  );
}

beforeEach(() => {
  mockResposta = new Promise((_resolve, reject) => {
    recusar = reject;
  });
  mockResposta.catch(() => {});
  PEDIDOS.forEach(([, store]) =>
    store.setState(store.getInitialState() as never),
  );
});

it("o dublê cobre a rede", () => {
  expect(services.getAccounts()).toBe(mockResposta);
});

describe("a sessão acaba no meio do pedido", () => {
  it.each(PEDIDOS)("%s solta a marca de ocupado", async (_nome, store, pedir) => {
    const pedido = pedir().catch(() => undefined);
    expect(ligadas(store.getState())).not.toEqual([]);

    recusar(new SessionEndedError());
    await pedido;

    expect(ligadas(store.getState())).toEqual([]);
  });

  it.each(PEDIDOS)("%s não solta a marca de quem entrou", async (_nome, store, pedir) => {
    const antigo = pedir().catch(() => undefined);
    const recusarAntigo = recusar;
    // chega ao pedido de rede antes de a sessão trocar
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    clearSessionData();
    expect(ligadas(store.getState())).toEqual([]);

    mockResposta = new Promise(() => {});
    void pedir();
    const deQuemEntrou = ligadas(store.getState());
    expect(deQuemEntrou).not.toEqual([]);

    recusarAntigo(new SessionEndedError());
    await antigo;

    expect(ligadas(store.getState())).toEqual(deQuemEntrou);
  });
});
