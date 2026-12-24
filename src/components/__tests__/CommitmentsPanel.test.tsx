import React from "react";
import { StyleSheet } from "react-native";
import { AxiosError, type AxiosResponse } from "axios";
import { act, fireEvent, render } from "@testing-library/react-native";

import CommitmentsPanel from "../CommitmentsPanel";
import api, {
  type CommitmentsPanel as Panel,
  type CommitmentMonth,
} from "../../services/api";
import { useCommitmentsStore } from "../../store/commitmentsStore";
import { usePreferencesStore } from "../../store/preferencesStore";

const mes = (over: Partial<CommitmentMonth>): CommitmentMonth => ({
  month: "2026-12",
  partial: false,
  installments: 100,
  debts: 800,
  total: 900,
  shareOfIncome: 18,
  aboveThreshold: false,
  ...over,
});

const painel = (over: Partial<Panel> = {}): Panel => ({
  thresholdPct: 40,
  income: { amount: 5000, origin: "SOURCES", sources: 1, ignoredSources: 0 },
  months: [
    mes({ month: "2026-11", partial: true, total: 850, shareOfIncome: 17 }),
    mes({}),
  ],
  peakSharePct: 18,
  aboveThreshold: false,
  ...over,
});

const montar = (over: Partial<Panel> = {}) =>
  render(<CommitmentsPanel panel={painel(over)} onRegisterIncome={jest.fn()} />);

describe("CommitmentsPanel", () => {
  beforeEach(() => usePreferencesStore.setState({ hideBalance: false }));

  it("lista os meses com valor e percentual, sem aviso abaixo do limite", () => {
    const { getByText, queryByText } = render(
      <CommitmentsPanel panel={painel()} onRegisterIncome={jest.fn()} />,
    );

    expect(getByText("Parcelas e compromissos")).toBeTruthy();
    expect(getByText(/restante/)).toBeTruthy();
    expect(getByText("R$ 900,00")).toBeTruthy();
    expect(getByText("18%")).toBeTruthy();
    expect(getByText(/Renda de R\$ 5\.000,00 · cadastrada/)).toBeTruthy();
    expect(queryByText(/Passa de/)).toBeNull();
  });

  it("avisa quando passa do limite e diz que é referência", () => {
    const { getByText } = render(
      <CommitmentsPanel
        panel={painel({
          income: { amount: 2000, origin: "MEASURED", sources: 1, ignoredSources: 0 },
          months: [mes({ total: 900, shareOfIncome: 45, aboveThreshold: true })],
          peakSharePct: 45,
          aboveThreshold: true,
        })}
        onRegisterIncome={jest.fn()}
      />,
    );

    expect(getByText("Passa de 40% da renda em 1 mês")).toBeTruthy();
    expect(getByText(/referência, não uma regra/)).toBeTruthy();
    expect(getByText("45%")).toBeTruthy();
    expect(getByText(/medida no extrato/)).toBeTruthy();
  });

  it("sem renda não mostra percentual e leva ao cadastro", () => {
    const onRegisterIncome = jest.fn();
    const { getByText, queryByText } = render(
      <CommitmentsPanel
        panel={painel({
          income: { amount: null, origin: "NONE", sources: 0, ignoredSources: 0 },
          months: [mes({ shareOfIncome: null })],
          peakSharePct: null,
        })}
        onRegisterIncome={onRegisterIncome}
      />,
    );

    expect(queryByText("18%")).toBeNull();
    expect(queryByText(/Renda de/)).toBeNull();
    fireEvent.press(getByText("Cadastrar renda"));
    expect(onRegisterIncome).toHaveBeenCalledTimes(1);
  });

  it("some quando não há compromisso nenhum", () => {
    const { toJSON } = render(
      <CommitmentsPanel
        panel={painel({ months: [mes({ total: 0, installments: 0, debts: 0 })] })}
        onRegisterIncome={jest.fn()}
      />,
    );

    expect(toJSON()).toBeNull();
  });

  it("avisa que o percentual não conta fonte de renda sem valor", () => {
    const uma = montar({
      income: { amount: 5000, origin: "SOURCES", sources: 1, ignoredSources: 1 },
    });
    expect(uma.getByText(/^1 fonte de renda sem valor ficou de fora/)).toBeTruthy();
    uma.unmount();

    const duas = montar({
      income: { amount: 5000, origin: "SOURCES", sources: 1, ignoredSources: 2 },
    });
    expect(duas.getByText(/^2 fontes de renda sem valor ficaram de fora/)).toBeTruthy();
    duas.unmount();

    expect(montar().queryByText(/de fora/)).toBeNull();
  });

  it("renda cadastrada sem valor não é tratada como falta de cadastro", () => {
    const { getByText, queryByText } = montar({
      income: { amount: null, origin: "NONE", sources: 0, ignoredSources: 1 },
      months: [mes({ shareOfIncome: null })],
      peakSharePct: null,
    });

    expect(getByText(/renda cadastrada está sem valor/)).toBeTruthy();
    expect(getByText("Revisar renda")).toBeTruthy();
    expect(queryByText(/Sem renda cadastrada/)).toBeNull();
    expect(queryByText(/%/)).toBeNull();
  });

  it("esconde os valores com a chave de privacidade, também no leitor de tela", () => {
    usePreferencesStore.setState({ hideBalance: true });
    const { queryByText, queryByLabelText, getAllByLabelText } = montar();

    expect(queryByText(/R\$/)).toBeNull();
    expect(queryByLabelText(/R\$/)).toBeNull();
    // Os dois meses e a linha da renda
    expect(getAllByLabelText(/valor oculto/)).toHaveLength(3);
  });

  it("percentual logo acima do limite não aparece igual ao limite", () => {
    const { getByText } = montar({
      months: [mes({ shareOfIncome: 40.4, aboveThreshold: true })],
      peakSharePct: 40.4,
      aboveThreshold: true,
    });

    expect(getByText("40,4%")).toBeTruthy();
  });

  it("o leitor de tela ouve o mês por extenso e o aviso, que na tela é cor", () => {
    const { getByLabelText } = montar({
      months: [mes({ shareOfIncome: 45, aboveThreshold: true })],
      aboveThreshold: true,
    });

    expect(
      getByLabelText(
        /^dezembro de 2026: R\$\s900,00, 45% da renda, acima da referência de 40%$/,
      ),
    ).toBeTruthy();
  });

  it("texto grande quebra linha em vez de cortar, e o botão tem 44 de toque", () => {
    const { getByText, unmount } = montar();
    for (const texto of [/Parcelas e compromissos/, /restante/, /Renda de/]) {
      expect(getByText(texto).props.numberOfLines).toBeUndefined();
    }
    expect(StyleSheet.flatten(getByText("18%").props.style).width).toBeUndefined();
    unmount();

    const semRenda = montar({
      income: { amount: null, origin: "NONE", sources: 0, ignoredSources: 0 },
    });
    const botao = semRenda.getByLabelText("Cadastrar renda");
    expect(StyleSheet.flatten(botao.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  it("mostra os doze meses, inclusive o que não tem nada", () => {
    const { getAllByLabelText, getByText } = montar({
      months: Array.from({ length: 12 }, (_, i) =>
        mes({
          month: `2027-${String(i + 1).padStart(2, "0")}`,
          ...(i === 5 ? { total: 0, installments: 0, debts: 0, shareOfIncome: 0 } : {}),
        }),
      ),
    });

    expect(getAllByLabelText(/da renda$/)).toHaveLength(12);
    expect(getByText("R$ 0,00")).toBeTruthy();
  });
});

describe("compromissos: pedido e guarda", () => {
  const store = () => useCommitmentsStore.getState();
  let get: jest.SpyInstance;

  beforeEach(() => {
    store().reset();
    get = jest.spyOn(api, "get");
  });
  afterEach(() => get.mockRestore());

  it("pede o caminho e o parâmetro do contrato", async () => {
    get.mockResolvedValue({ data: painel() });
    await store().fetchCommitments();

    expect(get).toHaveBeenCalledWith("/analytics/commitments", {
      params: { months: 6 },
    });
    expect(store().panel).toEqual(painel());
  });

  it("servidor ainda sem a rota (404) esconde o painel e não é erro", async () => {
    useCommitmentsStore.setState({ panel: painel() });
    get.mockRejectedValue(
      new AxiosError("404", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 404,
      } as AxiosResponse),
    );
    await store().fetchCommitments();

    expect(store().error).toBeNull();
    expect(store().panel).toBeNull();
    expect(store().isLoading).toBe(false);
  });

  it("sem rede mantém a última resposta", async () => {
    useCommitmentsStore.setState({ panel: painel() });
    get.mockRejectedValue(new AxiosError("sem rede", "ERR_NETWORK"));
    await store().fetchCommitments();

    expect(store().panel).toEqual(painel());
    expect(store().error).toBeTruthy();
    expect(store().isLoading).toBe(false);
  });

  it("quem foi mexer na renda volta para uma conta nova", async () => {
    get.mockResolvedValue({ data: painel() });
    await store().fetchCommitments();
    await store().fetchCommitments();
    expect(get).toHaveBeenCalledTimes(1);

    act(() => store().invalidate());
    expect(store().panel).toEqual(painel());
    await store().fetchCommitments();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
