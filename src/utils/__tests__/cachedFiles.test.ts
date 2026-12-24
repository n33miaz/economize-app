// A limpeza da abertura: o que uma execução anterior deixou sai, e o que esta
// criou fica.
import * as FileSystem from "expo-file-system";

import { clearLeftoverExports } from "../cachedFiles";
import { withOwnCacheFile } from "../saveFile";

jest.mock("expo-file-system", () => ({
  __esModule: true,
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

const fs = FileSystem as unknown as {
  cacheDirectory: string | null;
  makeDirectoryAsync: jest.Mock;
  readDirectoryAsync: jest.Mock;
  deleteAsync: jest.Mock;
};

let cache: Set<string>;
const nomeDe = (uri: string) =>
  uri.replace("file:///cache/", "").split("/")[0];

beforeEach(() => {
  fs.cacheDirectory = "file:///cache/";
  cache = new Set([
    "economize-1700000000000-1",
    "economize-1700000000000-2",
    "extrato-recebido-1700000000000",
    "DocumentPicker",
    "ImagePicker",
    "Camera",
    "ExponentAsset-abc.ttf",
  ]);
  fs.makeDirectoryAsync.mockReset().mockImplementation(async (uri: string) => {
    cache.add(nomeDe(uri));
  });
  fs.readDirectoryAsync.mockReset().mockImplementation(async () => [...cache]);
  fs.deleteAsync.mockReset().mockImplementation(async (uri: string) => {
    cache.delete(nomeDe(uri));
  });
});

const DO_APP = [
  "extrato-recebido-1700000000000",
  "DocumentPicker",
  "ImagePicker",
  "Camera",
  "ExponentAsset-abc.ttf",
];

describe("clearLeftoverExports", () => {
  it("apaga as pastas de exportação de uma execução anterior, e só elas", async () => {
    await clearLeftoverExports();

    expect([...cache]).toEqual(DO_APP);
  });

  it("não toca na pasta de uma exportação em curso", async () => {
    let terminar!: () => void;
    let pasta = "";
    const entrega = withOwnCacheFile("dados.zip", (uri) => {
      pasta = nomeDe(uri);
      return new Promise<void>((ok) => (terminar = ok));
    });
    await new Promise((ok) => setTimeout(ok, 0));

    await clearLeftoverExports();
    expect([...cache]).toEqual([...DO_APP, pasta]);

    terminar();
    await entrega;
    expect([...cache]).toEqual(DO_APP);
  });

  it("não toca na pasta criada enquanto o cache era lido", async () => {
    let listar!: () => void;
    fs.readDirectoryAsync.mockImplementation(async () => {
      await new Promise<void>((ok) => (listar = ok));
      return [...cache];
    });
    const limpeza = clearLeftoverExports();
    let pasta = "";
    await withOwnCacheFile("dados.zip", async (uri) => {
      pasta = nomeDe(uri);
      listar();
      await limpeza;
      expect([...cache]).toEqual([...DO_APP, pasta]);
    });
  });

  it.each([
    ["a leitura", () => fs.readDirectoryAsync],
    ["a remoção", () => fs.deleteAsync],
  ])("%s falha: nada muda, e nada rejeita", async (_, operacao) => {
    operacao().mockRejectedValue(new Error("disco"));
    const antes = [...cache];

    await expect(clearLeftoverExports()).resolves.toBeUndefined();

    expect([...cache]).toEqual(antes);
  });

  it("na web não há pasta de cache, e nada é lido", async () => {
    fs.cacheDirectory = null;

    await expect(clearLeftoverExports()).resolves.toBeUndefined();

    expect(fs.readDirectoryAsync).not.toHaveBeenCalled();
  });
});
