import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import {
  SafeAreaProvider,
  type Metrics,
} from "react-native-safe-area-context";

import * as FileSystem from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import DeleteAccountSheet from "../DeleteAccountSheet";
import { deleteMyAccount, getMfaStatus } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { useToastStore } from "../../store/toastStore";

jest.mock("../../services/api", () => ({
  __esModule: true,
  default: {},
  getMfaStatus: jest.fn(),
  deleteMyAccount: jest.fn(),
  ACCOUNT_DELETED_MESSAGE: "Sua conta foi excluída.",
}));

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  readDirectoryAsync: jest.fn().mockResolvedValue([]),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

const fs = FileSystem as unknown as {
  readDirectoryAsync: jest.Mock;
  deleteAsync: jest.Mock;
};

const mockExcluir = deleteMyAccount as jest.MockedFunction<
  typeof deleteMyAccount
>;
const mockStatus = getMfaStatus as jest.MockedFunction<typeof getMfaStatus>;

const mfa = (enabled: boolean) =>
  ({
    enabled,
    pendingConfirmation: false,
    confirmedAt: null,
    recoveryCodesRemaining: 0,
  }) as never;

const METRICAS: Metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const montar = (onClose = jest.fn()) =>
  render(
    <SafeAreaProvider initialMetrics={METRICAS}>
      <DeleteAccountSheet visible onClose={onClose} />
    </SafeAreaProvider>,
  );

const botao = (tela: ReturnType<typeof montar>) =>
  tela.getByLabelText("Excluir minha conta para sempre");

describe("DeleteAccountSheet", () => {
  beforeEach(() => {
    mockExcluir.mockReset();
    mockStatus.mockReset();
    useAuthStore.setState({
      token: "t",
      userName: "Titular",
      lastUserKey: "u1",
    } as never);
    useToastStore.setState({ message: null } as never);
  });

  it("explica que é permanente e não deixa excluir sem a senha", async () => {
    mockStatus.mockResolvedValue(mfa(false));
    const tela = montar();

    expect(tela.getByText(/É permanente/)).toBeTruthy();
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    fireEvent.press(botao(tela));

    expect(mockExcluir).not.toHaveBeenCalled();
  });

  it("com 2FA ligado, exige o código e o envia junto com a senha", async () => {
    mockStatus.mockResolvedValue(mfa(true));
    mockExcluir.mockResolvedValue(undefined);
    const tela = montar();
    await waitFor(() =>
      expect(tela.getByText("Código de verificação")).toBeTruthy(),
    );

    fireEvent.changeText(tela.getByLabelText("Sua senha"), "minha-senha");
    fireEvent.press(botao(tela));
    expect(mockExcluir).not.toHaveBeenCalled();

    fireEvent.changeText(
      tela.getByLabelText("Código de verificação"),
      " 123456 ",
    );
    await act(async () => {
      fireEvent.press(botao(tela));
    });

    expect(mockExcluir).toHaveBeenCalledWith("minha-senha", "123456");
  });

  it("aceito pelo servidor: logout local completo, e esquece quem foi", async () => {
    mockStatus.mockResolvedValue(mfa(false));
    mockExcluir.mockResolvedValue(undefined);
    const onClose = jest.fn();
    const tela = montar(onClose);
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());

    fireEvent.changeText(tela.getByLabelText("Sua senha"), "minha-senha");
    await act(async () => {
      fireEvent.press(botao(tela));
    });

    expect(mockExcluir).toHaveBeenCalledWith("minha-senha", undefined);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().lastUserKey).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it("dois toques mandam UM pedido só", async () => {
    mockStatus.mockResolvedValue(mfa(false));
    let soltar!: () => void;
    mockExcluir.mockReturnValue(
      new Promise<void>((resolve) => {
        soltar = resolve;
      }),
    );
    const tela = montar();
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    fireEvent.changeText(tela.getByLabelText("Sua senha"), "minha-senha");

    await act(async () => {
      fireEvent.press(botao(tela));
      fireEvent.press(botao(tela));
      soltar();
    });

    expect(mockExcluir).toHaveBeenCalledTimes(1);
  });

  it("recusado (senha errada, casa com membros): mostra o motivo e a sessão fica", async () => {
    mockStatus.mockResolvedValue(mfa(false));
    mockExcluir.mockRejectedValue({
      response: {
        status: 409,
        data: { detail: "Você criou uma casa que tem outros membros." },
      },
    });
    const tela = montar();
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    fireEvent.changeText(tela.getByLabelText("Sua senha"), "minha-senha");

    await act(async () => {
      fireEvent.press(botao(tela));
    });

    expect(useAuthStore.getState().token).toBe("t");
    expect(useToastStore.getState().message).toMatch(/casa/);
  });

  const excluirCom = async (senha: string) => {
    mockStatus.mockResolvedValue(mfa(false));
    const tela = montar();
    await waitFor(() => expect(mockStatus).toHaveBeenCalled());
    fireEvent.changeText(tela.getByLabelText("Sua senha"), senha);
    await act(async () => {
      fireEvent.press(botao(tela));
    });
  };

  it("aceito: esquece o segredo que dispensa o segundo fator neste aparelho", async () => {
    mockExcluir.mockResolvedValue(undefined);
    (SecureStore.deleteItemAsync as jest.Mock).mockClear();

    await excluirCom("minha-senha");

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
      "_economize_device_token",
    );
  });

  it("aceito: apaga do cache os arquivos da pessoa, e só eles", async () => {
    mockExcluir.mockResolvedValue(undefined);
    fs.deleteAsync.mockClear();
    fs.readDirectoryAsync.mockResolvedValueOnce([
      "economize-meus-dados-2026-11-13.zip",
      "economize-dados-2026-11-13.json",
      "extrato-recebido-1763040000000",
      "DocumentPicker",
      "ImagePicker",
      "Camera",
      "ExponentAsset-abc.ttf",
    ]);

    await excluirCom("minha-senha");

    expect(fs.deleteAsync.mock.calls.map(([uri]) => uri)).toEqual([
      "file:///cache/economize-meus-dados-2026-11-13.zip",
      "file:///cache/economize-dados-2026-11-13.json",
      "file:///cache/extrato-recebido-1763040000000",
      "file:///cache/DocumentPicker",
      "file:///cache/ImagePicker",
      "file:///cache/Camera",
    ]);
  });

  it("aceito: cache ilegível não vira aviso de que a exclusão falhou", async () => {
    mockExcluir.mockResolvedValue(undefined);
    fs.readDirectoryAsync.mockRejectedValueOnce(new Error("sem acesso"));

    await excluirCom("minha-senha");

    expect(useAuthStore.getState().token).toBeNull();
    expect(useToastStore.getState().message).toBe("Sua conta foi excluída.");
  });

  it("sem confirmação do servidor: diz que a conta pode já ter sido excluída", async () => {
    mockExcluir.mockRejectedValue({
      isAxiosError: true,
      code: "ERR_NETWORK",
      config: { method: "delete" },
    });

    await excluirCom("minha-senha");

    expect(useAuthStore.getState().token).toBe("t");
    expect(useToastStore.getState().message).toMatch(
      /conta pode já ter sido excluída/,
    );
  });

  it("senha só de espaços não sai do aparelho: o servidor a recusa", async () => {
    await excluirCom("   ");

    expect(mockExcluir).not.toHaveBeenCalled();
  });
});
