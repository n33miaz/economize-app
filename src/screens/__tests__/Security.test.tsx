import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import {
  SafeAreaProvider,
  type Metrics,
} from "react-native-safe-area-context";

import Security from "../Security";
import * as api from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { useConfirmStore } from "../../store/confirmStore";
import { useToastStore } from "../../store/toastStore";

// O `set` do store copia o espião para o estado novo, e o `mockRestore`
// só devolve o original ao objeto antigo: sem repor aqui, o showToast
// dos testes seguintes seria o dublê sem implementação, que não mostra nada
const realShowToast = useToastStore.getState().showToast;

jest.mock("../../services/api", () => ({
  __esModule: true,
  default: {},
  getMfaStatus: jest.fn(),
  startMfaSetup: jest.fn(),
  activateMfa: jest.fn(),
  rotateMfaRecoveryCodes: jest.fn(),
  disableMfa: jest.fn(),
}));

// O PageContainer e o ScreenHeader consultam a navegação; sem estas portas o
// componente estoura antes de qualquer asserção
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
    // O ScreenHeader lê o estado da pilha para decidir se desenha a seta
    getState: () => ({ index: 1, routes: [{ name: "Profile" }, { name: "Segurança" }] }),
  }),
  useRoute: () => ({ params: {} }),
  useIsFocused: () => true,
  useFocusEffect: (efeito: () => void | (() => void)) => {
    const React = require("react");
    React.useEffect(efeito, []);
  },
}));

const mocked = api as jest.Mocked<typeof api>;

const METRICAS: Metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const montar = () =>
  render(
    <SafeAreaProvider initialMetrics={METRICAS}>
      <Security />
    </SafeAreaProvider>,
  );

/** O cadastro pede a senha antes de falar com o servidor. */
const pedirCadastro = (tela: ReturnType<typeof montar>, senha = SENHA) => {
  fireEvent.press(tela.getByLabelText("Ativar verificação em duas etapas"));
  fireEvent.changeText(tela.getByLabelText("Sua senha"), senha);
  fireEvent.press(tela.getByLabelText("Continuar cadastro"));
};

const pedirCodigos = (tela: ReturnType<typeof montar>, senha = SENHA) => {
  fireEvent.press(tela.getByLabelText("Gerar novos códigos de recuperação"));
  fireEvent.changeText(tela.getByLabelText("Sua senha"), senha);
  fireEvent.press(tela.getByLabelText("Gerar novos códigos"));
};

const SENHA = "senha-de-teste";

const DESLIGADO = {
  enabled: false,
  pendingConfirmation: false,
  confirmedAt: null,
  recoveryCodesRemaining: 0,
};

const LIGADO = {
  enabled: true,
  pendingConfirmation: false,
  confirmedAt: "2026-09-05T12:00:00Z",
  recoveryCodesRemaining: 10,
};

/**
 * A tela de verificação em duas etapas.
 *
 * <p>O que ela precisa acertar, acima de tudo, é a SEPARAÇÃO entre "cadastro
 * começado" e "fator ativo". Confundir os dois é o jeito de trancar o dono
 * para fora da própria conta: o login passaria a exigir um código que o
 * aparelho dele nunca gerou.
 */
describe("Security", () => {
  let showToastSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    showToastSpy = jest
      .spyOn(useToastStore.getState(), "showToast")
      .mockImplementation(() => {});
    useConfirmStore.setState({ request: null });
  });

  afterEach(() => {
    showToastSpy.mockRestore();
    useToastStore.setState({ showToast: realShowToast });
  });

  it("desligada, oferece ativar e diz o que protege a conta hoje", async () => {
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);

    const { getByLabelText, getByText } = montar();

    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
    expect(getByText("Só a senha protege sua conta hoje.")).toBeTruthy();
    expect(getByLabelText("Ativar verificação em duas etapas")).toBeTruthy();
  });

  it("ativar mostra a chave para cadastrar, e ainda NÃO liga o fator", async () => {
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);
    mocked.startMfaSetup.mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/Economize%21:ana%40x.com?secret=JBSWY3DPEHPK3PXP",
    });

    const tela = montar();
    const { getByLabelText, getByText } = tela;
    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());

    pedirCadastro(tela);

    await waitFor(() => expect(getByText("JBSWY3DPEHPK3PXP")).toBeTruthy());
    // o cartão de estado continua dizendo "Desligada": o fator só passa a
    // valer quando um código conferir
    expect(getByText("Desligada")).toBeTruthy();
    expect(getByLabelText("Código de 6 dígitos")).toBeTruthy();
  });

  it("o botão de confirmar só libera com os 6 dígitos", async () => {
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);
    mocked.startMfaSetup.mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/x",
    });

    const tela = montar();
    const { getByLabelText, getByText } = tela;
    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
    pedirCadastro(tela);
    await waitFor(() => expect(getByLabelText("Código de 6 dígitos")).toBeTruthy());

    fireEvent.changeText(getByLabelText("Código de 6 dígitos"), "123");
    fireEvent.press(getByLabelText("Confirmar e ativar"));

    expect(mocked.activateMfa).not.toHaveBeenCalled();
  });

  it("confirmar ativa e mostra os códigos de recuperação uma única vez", async () => {
    mocked.getMfaStatus
      .mockResolvedValueOnce(DESLIGADO)
      .mockResolvedValue(LIGADO);
    mocked.startMfaSetup.mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/x",
    });
    mocked.activateMfa.mockResolvedValue(["AAAA111111", "BBBB222222"]);

    const tela = montar();
    const { getByLabelText, getByText } = tela;
    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
    pedirCadastro(tela);
    await waitFor(() => expect(getByLabelText("Código de 6 dígitos")).toBeTruthy());

    fireEvent.changeText(getByLabelText("Código de 6 dígitos"), "123456");
    fireEvent.press(getByLabelText("Confirmar e ativar"));

    await waitFor(() => expect(getByText("AAAA111111")).toBeTruthy());
    expect(mocked.activateMfa).toHaveBeenCalledWith("123456");
    expect(getByText("Ativada")).toBeTruthy();
    expect(getByText("BBBB222222")).toBeTruthy();
  });

  it("código errado avisa e mantém o cadastro aberto", async () => {
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);
    mocked.startMfaSetup.mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/x",
    });
    mocked.activateMfa.mockRejectedValue(new Error("400"));

    const tela = montar();
    const { getByLabelText, getByText } = tela;
    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
    pedirCadastro(tela);
    await waitFor(() => expect(getByLabelText("Código de 6 dígitos")).toBeTruthy());

    fireEvent.changeText(getByLabelText("Código de 6 dígitos"), "000000");
    fireEvent.press(getByLabelText("Confirmar e ativar"));

    await waitFor(() =>
      expect(showToastSpy).toHaveBeenCalledWith(
        expect.stringContaining("Código inválido"),
        "error",
      ),
    );
    // refazer o cadastro do zero por um dígito errado seria cruel
    expect(getByLabelText("Código de 6 dígitos")).toBeTruthy();
  });

  it("ligada, mostra quantos códigos restam e o caminho para desligar", async () => {
    mocked.getMfaStatus.mockResolvedValue(LIGADO);

    const { getByLabelText, getByText } = montar();

    await waitFor(() => expect(getByText("Ativada")).toBeTruthy());
    expect(getByText("Restam 10 códigos de recuperação.")).toBeTruthy();
    expect(getByLabelText("Desligar verificação em duas etapas")).toBeTruthy();
  });

  it("desligar sem senha nem abre a confirmação", async () => {
    mocked.getMfaStatus.mockResolvedValue(LIGADO);

    const { getByLabelText, getByText } = montar();
    await waitFor(() => expect(getByText("Ativada")).toBeTruthy());

    fireEvent.press(getByLabelText("Desligar verificação em duas etapas"));

    expect(useConfirmStore.getState().request).toBeNull();
    expect(mocked.disableMfa).not.toHaveBeenCalled();
  });

  it("desligar com senha pede confirmação antes de chamar o servidor", async () => {
    mocked.getMfaStatus
      .mockResolvedValueOnce(LIGADO)
      .mockResolvedValue(DESLIGADO);
    mocked.disableMfa.mockResolvedValue(undefined);

    const { getByLabelText, getByText } = montar();
    await waitFor(() => expect(getByText("Ativada")).toBeTruthy());

    fireEvent.changeText(getByLabelText("Sua senha"), "senha-da-ana");
    fireEvent.press(getByLabelText("Desligar verificação em duas etapas"));

    // Desarmar a proteção é destrutivo: nunca em um toque só
    expect(useConfirmStore.getState().request).not.toBeNull();
    expect(mocked.disableMfa).not.toHaveBeenCalled();

    await useConfirmStore.getState().request!.onConfirm();

    expect(mocked.disableMfa).toHaveBeenCalledWith("senha-da-ana");
    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
  });

  it("ativar pede a senha antes de chamar o servidor, e a envia", async () => {
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);
    mocked.startMfaSetup.mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/x",
    });

    const tela = montar();
    await waitFor(() => expect(tela.getByText("Desligada")).toBeTruthy());
    fireEvent.press(tela.getByLabelText("Ativar verificação em duas etapas"));

    expect(tela.getByLabelText("Sua senha").props.autoFocus).toBe(true);
    expect(mocked.startMfaSetup).not.toHaveBeenCalled();

    fireEvent.changeText(tela.getByLabelText("Sua senha"), SENHA);
    fireEvent.press(tela.getByLabelText("Continuar cadastro"));

    await waitFor(() => expect(tela.getByText("JBSWY3DPEHPK3PXP")).toBeTruthy());
    expect(mocked.startMfaSetup).toHaveBeenCalledWith(SENHA);
    expect(tela.queryByLabelText("Sua senha")).toBeNull();

    // Desistir do cadastro volta ao começo, e não ao formulário da senha
    fireEvent.press(tela.getByLabelText("Cancelar cadastro"));
    expect(tela.queryByLabelText("Sua senha")).toBeNull();
  });

  it("gerar novos códigos avisa que os de hoje morrem e envia a senha", async () => {
    mocked.getMfaStatus.mockResolvedValue(LIGADO);
    mocked.rotateMfaRecoveryCodes.mockResolvedValue(["ZZZZ999999"]);

    const tela = montar();
    await waitFor(() => expect(tela.getByText("Ativada")).toBeTruthy());
    fireEvent.press(tela.getByLabelText("Gerar novos códigos de recuperação"));

    // O lote guardado morre na hora: nunca em um toque só
    expect(tela.getByText(/deixam de valer na hora/)).toBeTruthy();
    expect(mocked.rotateMfaRecoveryCodes).not.toHaveBeenCalled();
    // Um campo de senha por vez: o de desligar sai enquanto este está aberto
    expect(tela.getAllByLabelText("Sua senha")).toHaveLength(1);
    expect(tela.getByLabelText("Sua senha").props.autoFocus).toBe(true);

    fireEvent.changeText(tela.getByLabelText("Sua senha"), SENHA);
    fireEvent.press(tela.getByLabelText("Gerar novos códigos"));

    await waitFor(() => expect(tela.getByText("ZZZZ999999")).toBeTruthy());
    expect(mocked.rotateMfaRecoveryCodes).toHaveBeenCalledWith(SENHA);
    await waitFor(() =>
      expect(tela.getByLabelText("Sua senha").props.value).toBe(""),
    );
  });

  it.each([
    ["cadastro", DESLIGADO, "Ativar verificação em duas etapas"],
    ["códigos novos", LIGADO, "Gerar novos códigos de recuperação"],
  ])("cancelar %s não chama o servidor e esquece a senha", async (_, estado, abrir) => {
    mocked.getMfaStatus.mockResolvedValue(estado);
    const tela = montar();
    await waitFor(() => expect(tela.getByLabelText(abrir)).toBeTruthy());

    fireEvent.press(tela.getByLabelText(abrir));
    fireEvent.changeText(tela.getByLabelText("Sua senha"), SENHA);
    fireEvent.press(tela.getByLabelText("Cancelar"));
    fireEvent.press(tela.getByLabelText(abrir));

    expect(tela.getByLabelText("Sua senha").props.value).toBe("");
    expect(mocked.startMfaSetup).not.toHaveBeenCalled();
    expect(mocked.rotateMfaRecoveryCodes).not.toHaveBeenCalled();
  });

  describe("com o cliente HTTP de verdade", () => {
    const real = jest.requireActual<typeof api>("../../services/api");
    const adaptadorOriginal = real.default.defaults.adapter;
    const adaptador = jest.fn();

    beforeEach(() => {
      adaptador.mockReset();
      real.default.defaults.adapter = adaptador;
      mocked.startMfaSetup.mockImplementation(real.startMfaSetup);
      mocked.rotateMfaRecoveryCodes.mockImplementation(
        real.rotateMfaRecoveryCodes,
      );
      useAuthStore.setState({ token: "sessao-de-teste" });
    });

    afterEach(() => {
      real.default.defaults.adapter = adaptadorOriginal;
      mocked.startMfaSetup.mockReset();
      mocked.rotateMfaRecoveryCodes.mockReset();
      useAuthStore.setState({ token: null });
    });

    it.each([
      ["/mfa/setup", DESLIGADO, "Desligada", pedirCadastro],
      ["/mfa/recovery-codes", LIGADO, "Ativada", pedirCodigos],
    ])(
      "%s leva a senha no corpo; o 400 fica no formulário e mantém a sessão",
      async (url, estado, cartao, pedir) => {
        mocked.getMfaStatus.mockResolvedValue(estado);
        adaptador.mockImplementation((config) =>
          Promise.reject(
            Object.assign(new Error("400"), {
              isAxiosError: true,
              config,
              response: {
                status: 400,
                data: { detail: "A senha não confere." },
                headers: {},
                config,
              },
            }),
          ),
        );
        const tela = montar();
        await waitFor(() => expect(tela.getByText(cartao)).toBeTruthy());

        pedir(tela);

        await waitFor(() =>
          expect(tela.getByText("A senha não confere.")).toBeTruthy(),
        );
        expect(adaptador).toHaveBeenCalledTimes(1);
        const pedido = adaptador.mock.calls[0][0];
        expect(pedido).toMatchObject({ method: "post", url });
        expect(JSON.parse(pedido.data)).toEqual({ password: SENHA });
        expect(tela.getByLabelText("Sua senha").props.value).toBe("");
        expect(useAuthStore.getState().token).toBe("sessao-de-teste");
      },
    );
  });

  async function desligarFalhando(erro: unknown) {
    mocked.getMfaStatus.mockResolvedValue(LIGADO);
    mocked.disableMfa.mockRejectedValue(erro);

    const tela = montar();
    const { getByLabelText, getByText } = tela;
    await waitFor(() => expect(getByText("Ativada")).toBeTruthy());
    fireEvent.changeText(getByLabelText("Sua senha"), "senha-da-ana");
    fireEvent.press(getByLabelText("Desligar verificação em duas etapas"));
    await useConfirmStore.getState().request!.onConfirm();
    return tela;
  }

  it("senha recusada pelo servidor diz 'Senha incorreta.'", async () => {
    const tela = await desligarFalhando({
      response: { status: 400, data: {} },
    });

    await waitFor(() =>
      expect(showToastSpy).toHaveBeenCalledWith("Senha incorreta.", "error"),
    );
    await waitFor(() =>
      expect(tela.getByLabelText("Sua senha").props.value).toBe(""),
    );
  });

  it("servidor com defeito ao desligar NÃO culpa a senha", async () => {
    await desligarFalhando({ response: { status: 500, data: {} } });

    await waitFor(() => expect(showToastSpy).toHaveBeenCalled());
    expect(showToastSpy).not.toHaveBeenCalledWith("Senha incorreta.", "error");
  });

  it("sem conexão ao desligar NÃO culpa a senha", async () => {
    await desligarFalhando({ code: "ERR_NETWORK", request: {} });

    await waitFor(() => expect(showToastSpy).toHaveBeenCalled());
    expect(showToastSpy).not.toHaveBeenCalledWith("Senha incorreta.", "error");
  });

  it("servidor fora do ar mostra o estado de erro, com repetir", async () => {
    mocked.getMfaStatus.mockRejectedValueOnce(new Error("offline"));
    mocked.getMfaStatus.mockResolvedValue(DESLIGADO);

    const { getByLabelText, getByText } = montar();

    await waitFor(() =>
      expect(
        getByText("Não conseguimos ler o estado da sua segurança."),
      ).toBeTruthy(),
    );

    fireEvent.press(getByLabelText("Tentar de novo"));

    await waitFor(() => expect(getByText("Desligada")).toBeTruthy());
  });
});
