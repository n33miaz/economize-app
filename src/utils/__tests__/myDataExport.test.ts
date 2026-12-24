import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

import { getApiErrorStatus } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { useFavoritesStore } from "../../store/favoritesStore";
import { waitForServer } from "../../store/serverStore";
import { useToastStore } from "../../store/toastStore";
import { useVersionStore } from "../../store/versionStore";
import { downloadMyData } from "../myDataExport";
import { userKeyFromToken } from "../sessionIdentity";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  downloadAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn().mockResolvedValue("UEsDBA=="),
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  EncodingType: { Base64: "base64" },
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(),
    createFileAsync: jest.fn(),
  },
}));

let mockToken = "t";

jest.mock("../../store/serverStore", () => ({
  ...jest.requireActual("../../store/serverStore"),
  waitForServer: jest.fn().mockResolvedValue(true),
}));
const mockEspera = waitForServer as jest.Mock;

// O tratamento das recusas é o de verdade: é o mesmo dos outros pedidos
jest.mock("../../services/api", () => ({
  ...jest.requireActual("../../services/api"),
  fetchMyDataZip: jest.fn(),
  myDataFileName: () => "economize-meus-dados-2026-11-13.zip",
  myDataExportRequest: () => ({
    url: "https://api.test/api/v1/users/me/export",
    headers: { Authorization: `Bearer ${mockToken}`, "X-App-Version": "2.4.0" },
  }),
}));

const fs = FileSystem as unknown as {
  downloadAsync: jest.Mock;
  deleteAsync: jest.Mock;
  readAsStringAsync: jest.Mock;
  writeAsStringAsync: jest.Mock;
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.Mock;
    createFileAsync: jest.Mock;
  };
};

const original = Platform.OS;
const plataforma = (os: string) =>
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });

const DESTINO = "file:///cache/economize-meus-dados-2026-11-13.zip";

describe("downloadMyData no aparelho", () => {
  afterEach(() => {
    plataforma(original);
    mockToken = "t";
    jest.clearAllMocks();
  });

  it("baixa com a sessão e a versão, e apaga o arquivo do cache no fim", async () => {
    plataforma("ios");
    fs.downloadAsync.mockResolvedValue({ status: 200 });
    const compartilhar = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction" } as never);

    await expect(downloadMyData()).resolves.toBe(true);

    expect(fs.downloadAsync).toHaveBeenCalledWith(
      "https://api.test/api/v1/users/me/export",
      DESTINO,
      { headers: { Authorization: "Bearer t", "X-App-Version": "2.4.0" } },
    );
    expect(compartilhar).toHaveBeenCalledWith(
      expect.objectContaining({ url: DESTINO }),
    );
    expect(fs.deleteAsync).toHaveBeenCalledWith(DESTINO, { idempotent: true });
  });

  it("no Android grava o ZIP binário pelo SAF, em base64", async () => {
    plataforma("android");
    fs.downloadAsync.mockResolvedValue({ status: 200 });
    fs.StorageAccessFramework.requestDirectoryPermissionsAsync.mockResolvedValue(
      { granted: true, directoryUri: "content://pasta" },
    );
    fs.StorageAccessFramework.createFileAsync.mockResolvedValue(
      "content://pasta/arquivo",
    );

    await expect(downloadMyData()).resolves.toBe(true);

    expect(fs.StorageAccessFramework.createFileAsync).toHaveBeenCalledWith(
      "content://pasta",
      "economize-meus-dados-2026-11-13",
      "application/zip",
    );
    expect(fs.writeAsStringAsync).toHaveBeenCalledWith(
      "content://pasta/arquivo",
      "UEsDBA==",
      { encoding: "base64" },
    );
    expect(fs.deleteAsync).toHaveBeenCalledWith(DESTINO, { idempotent: true });
  });

  it("resposta que não é 200 vira erro com o status, e o cache é limpo", async () => {
    plataforma("ios");
    fs.downloadAsync.mockResolvedValue({ status: 429 });

    await expect(downloadMyData()).rejects.toMatchObject({
      response: { status: 429 },
    });
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it("folha de compartilhar cancelada: o cache é limpo do mesmo jeito", async () => {
    plataforma("ios");
    fs.downloadAsync.mockResolvedValue({ status: 200 });
    jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "dismissedAction" } as never);

    await downloadMyData();

    expect(fs.deleteAsync).toHaveBeenCalledWith(DESTINO, { idempotent: true });
  });

  it("no Android, desistir da pasta devolve false e limpa o cache", async () => {
    plataforma("android");
    fs.downloadAsync.mockResolvedValue({ status: 200 });
    fs.StorageAccessFramework.requestDirectoryPermissionsAsync.mockResolvedValue(
      { granted: false },
    );

    await expect(downloadMyData()).resolves.toBe(false);

    expect(fs.deleteAsync).toHaveBeenCalledWith(DESTINO, { idempotent: true });
  });

  it("download que não chega ao servidor é lido como falta de rede", async () => {
    plataforma("ios");
    fs.downloadAsync.mockRejectedValue(new Error("Unable to resolve host"));

    await expect(downloadMyData()).rejects.toMatchObject({
      code: "ERR_NETWORK",
    });
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it("sessão trocada durante o download: o arquivo não é entregue", async () => {
    plataforma("ios");
    const compartilhar = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction" } as never);
    fs.downloadAsync.mockImplementation(async () => {
      mockToken = "de-outra-pessoa";
      return { status: 200 };
    });

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });
    expect(compartilhar).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it("401: encerra a sessão, como em qualquer outro pedido", async () => {
    plataforma("android");
    useAuthStore.setState({ token: "t", userName: "Ana" });
    fs.downloadAsync.mockResolvedValue({ status: 401 });

    await expect(downloadMyData()).rejects.toBeTruthy();

    expect(useAuthStore.getState().token).toBeNull();
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it.each([
    ["vencido: sessão expirada, e a marca fica", -60, true],
    ["ainda válido: encerra sem afirmar a exclusão", 60, false],
  ])(
    "401 com uma exclusão sem resposta, token %s",
    async (_caso, segundos, vencido) => {
      plataforma("android");
      const exp = Math.floor(Date.now() / 1000) + segundos;
      mockToken = `h.${Buffer.from(
        JSON.stringify({ sub: "ana@example.com", exp }),
      ).toString("base64url")}.s`;
      const conta = userKeyFromToken(mockToken);
      useAuthStore.setState({ token: mockToken, pendingDeletion: conta });
      useFavoritesStore.setState({ favorites: ["USD"] });
      useToastStore.getState().reset();
      fs.downloadAsync.mockResolvedValue({ status: 401 });

      await expect(downloadMyData()).rejects.toBeTruthy();

      expect(useAuthStore.getState().token).toBeNull();
      expect(useAuthStore.getState().pendingDeletion).toBe(
        vencido ? conta : null,
      );
      expect(useFavoritesStore.getState().favorites).toEqual(
        vencido ? ["USD"] : [],
      );
      expect(useToastStore.getState().message).toMatch(
        vencido
          ? /^Sua sessão expirou/
          : /^Sessão encerrada depois do pedido de exclusão/,
      );
    },
  );

  it("401 de quem saiu não encerra a sessão de quem entrou", async () => {
    plataforma("android");
    useAuthStore.setState({ token: "de-outra-pessoa", userName: "Bia" });
    fs.downloadAsync.mockResolvedValue({ status: 401 });
    fs.readAsStringAsync.mockImplementationOnce(async () => {
      mockToken = "de-outra-pessoa";
      return "{}";
    });

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });

    expect(useAuthStore.getState().token).toBe("de-outra-pessoa");
  });

  it("426: abre a tela de atualização, com a versão mínima da resposta", async () => {
    plataforma("android");
    useAuthStore.setState({ token: "t", userName: "Ana" });
    const markUpgradeRequired = jest.fn();
    useVersionStore.setState({ markUpgradeRequired });
    fs.downloadAsync.mockResolvedValue({ status: 426 });
    fs.readAsStringAsync.mockResolvedValueOnce('{"minVersion":"9.9.9"}');

    await expect(downloadMyData()).rejects.toBeTruthy();

    expect(markUpgradeRequired).toHaveBeenCalledWith({ minVersion: "9.9.9" });
    expect(useAuthStore.getState().token).toBe("t");
  });

  it.each([409, 429])("o status %i chega a quem mostra a falha", async (status) => {
    plataforma("android");
    fs.downloadAsync.mockResolvedValue({ status });

    const erro = await downloadMyData().catch((e) => e);

    expect(getApiErrorStatus(erro)).toBe(status);
  });

  it("espera o servidor acordar antes de baixar", async () => {
    plataforma("android");
    let acordou!: (ok: boolean) => void;
    mockEspera.mockReturnValueOnce(new Promise((ok) => (acordou = ok)));
    fs.downloadAsync.mockResolvedValue({ status: 409 });

    const pedido = downloadMyData().catch((e) => e);
    await new Promise((ok) => setTimeout(ok, 10));
    expect(mockEspera).toHaveBeenCalledWith(
      expect.stringMatching(/\/actuator\/health$/),
    );
    expect(fs.downloadAsync).not.toHaveBeenCalled();

    acordou(true);
    await pedido;
    expect(fs.downloadAsync).toHaveBeenCalledTimes(1);
  });

  it("servidor que não acorda é lido como falta de resposta, sem baixar", async () => {
    plataforma("android");
    mockEspera.mockResolvedValueOnce(false);

    await expect(downloadMyData()).rejects.toMatchObject({
      code: "ERR_NETWORK",
    });
    expect(fs.downloadAsync).not.toHaveBeenCalled();
  });
});
