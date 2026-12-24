import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

import { saveFileOnDevice } from "../saveFile";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true }),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  EncodingType: { Base64: "base64" },
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest
      .fn()
      .mockResolvedValue({ granted: true, directoryUri: "content://pasta" }),
    createFileAsync: jest.fn().mockResolvedValue("content://pasta/novo"),
  },
}));

const original = Platform.OS;
const backup = {
  fileName: "economize-dados-2026-11-13.json",
  mimeType: "application/json",
  text: "{}",
};
const NO_CACHE = "file:///cache/economize-dados-2026-11-13.json";

describe("saveFileOnDevice no iOS: o backup em texto não fica no cache", () => {
  beforeEach(() => {
    Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
    jest.clearAllMocks();
  });
  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      value: original,
      configurable: true,
    });
  });

  it.each(["sharedAction", "dismissedAction"])(
    "apaga o arquivo depois de %s",
    async (action) => {
      jest.spyOn(Share, "share").mockResolvedValue({ action } as never);

      await saveFileOnDevice(backup);

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(NO_CACHE, {
        idempotent: true,
      });
    },
  );

  it("apaga o arquivo também quando compartilhar falha", async () => {
    jest.spyOn(Share, "share").mockRejectedValue(new Error("falhou"));

    await expect(saveFileOnDevice(backup)).rejects.toThrow("falhou");

    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(NO_CACHE, {
      idempotent: true,
    });
  });
});

describe("saveFileOnDevice no Android: uma falha não deixa arquivo vazio", () => {
  const zip = {
    fileName: "economize-meus-dados-2026-11-13.zip",
    mimeType: "application/zip",
    sourceUri: "file:///cache/economize-meus-dados-2026-11-13.zip",
  };

  beforeEach(() => {
    Object.defineProperty(Platform, "OS", {
      value: "android",
      configurable: true,
    });
    jest.clearAllMocks();
  });
  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      value: original,
      configurable: true,
    });
  });

  it("leitura que falha: nada é criado na pasta da pessoa", async () => {
    (FileSystem.readAsStringAsync as jest.Mock).mockRejectedValueOnce(
      new Error("não leu"),
    );

    await expect(saveFileOnDevice(zip)).rejects.toThrow("não leu");

    expect(
      FileSystem.StorageAccessFramework.createFileAsync,
    ).not.toHaveBeenCalled();
    expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
  });

  it.each([
    ["ZIP", zip],
    ["backup em texto", backup],
  ])("escrita que falha (%s): só o arquivo criado sai", async (_, arquivo) => {
    (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValueOnce("UEs=");
    (FileSystem.writeAsStringAsync as jest.Mock).mockRejectedValueOnce(
      new Error("não gravou"),
    );

    await expect(saveFileOnDevice(arquivo)).rejects.toThrow("não gravou");

    expect((FileSystem.deleteAsync as jest.Mock).mock.calls).toEqual([
      ["content://pasta/novo", { idempotent: true }],
    ]);
  });

  it.each([
    ["já não existe", () => Promise.resolve({ exists: false })],
    ["não pôde ser conferido", () => Promise.reject(new Error("sem acesso"))],
  ])("arquivo criado que %s: nada é apagado", async (_, info) => {
    (FileSystem.getInfoAsync as jest.Mock).mockImplementationOnce(info);
    (FileSystem.writeAsStringAsync as jest.Mock).mockRejectedValueOnce(
      new Error("não gravou"),
    );

    await expect(saveFileOnDevice(backup)).rejects.toThrow("não gravou");

    expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
  });
});
