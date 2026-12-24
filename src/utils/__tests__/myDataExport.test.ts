import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

import { downloadMyData } from "../myDataExport";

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

jest.mock("../../services/api", () => ({
  __esModule: true,
  default: {},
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
});
