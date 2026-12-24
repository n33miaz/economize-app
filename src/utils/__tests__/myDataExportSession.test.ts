// De quem é a exportação em curso: uma troca de senha renova o token da mesma
// entrada, e uma saída a encerra. Store, cliente HTTP e interceptors são os de
// verdade; só o fio e o disco são trocados.
import { act, renderHook } from "@testing-library/react-native";
import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";
import type { InternalAxiosRequestConfig } from "axios";

import api from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { waitForServer } from "../../store/serverStore";
import { downloadMyData, useMyDataExportRunning } from "../myDataExport";
import { downloadBlobOnWeb } from "../saveFile";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  downloadAsync: jest.fn(),
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  readDirectoryAsync: jest.fn().mockResolvedValue([]),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true }),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  EncodingType: { Base64: "base64" },
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(),
    createFileAsync: jest.fn(),
  },
}));
jest.mock("../../store/serverStore", () => ({
  ...jest.requireActual("../../store/serverStore"),
  waitForServer: jest.fn(),
}));
jest.mock("../saveFile", () => ({
  ...jest.requireActual("../saveFile"),
  downloadBlobOnWeb: jest.fn(),
}));

const jwt = (sub: string, serie: number) =>
  `h.${Buffer.from(JSON.stringify({ sub, serie })).toString("base64url")}.s`;
const ANA = jwt("ana@example.com", 1);
const ANA_DEPOIS = jwt("ana@example.com", 2);
const BIA = jwt("bia@example.com", 1);

const fs = FileSystem as jest.Mocked<typeof FileSystem>;
const saf = fs.StorageAccessFramework as unknown as {
  requestDirectoryPermissionsAsync: jest.Mock;
  createFileAsync: jest.Mock;
};
const acordar = waitForServer as jest.Mock;
const adaptador = jest.fn();
const adaptadorOriginal = api.defaults.adapter;
const original = Platform.OS;
const plataforma = (os: string) =>
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });

const sessao = () => useAuthStore.getState();
const trocarSenha = () => sessao().renewSession(ANA_DEPOIS, "Ana");
const tokensUsados = () =>
  fs.downloadAsync.mock.calls.map(([, , o]) => o?.headers?.Authorization);

/** O que acontece à sessão no passo em teste; só na primeira vez. */
let noMeio: () => void;
const acontece = () => {
  const agora = noMeio;
  noMeio = () => {};
  agora();
};

beforeEach(() => {
  jest.clearAllMocks();
  plataforma("android");
  sessao().completeLogin(ANA, "Ana");
  noMeio = () => {};
  acordar.mockReset().mockResolvedValue(true);
  fs.downloadAsync.mockReset().mockResolvedValue({ status: 200 } as never);
  fs.readAsStringAsync.mockReset().mockResolvedValue("UEsDBA==");
  fs.writeAsStringAsync.mockReset().mockResolvedValue(undefined);
  saf.requestDirectoryPermissionsAsync.mockReset().mockResolvedValue({
    granted: true,
    directoryUri: "content://pasta",
  });
  saf.createFileAsync.mockReset().mockResolvedValue("content://pasta/novo");
  jest
    .spyOn(Share, "share")
    .mockReset()
    .mockResolvedValue({ action: "sharedAction" } as never);
  adaptador
    .mockReset()
    .mockImplementation(async (config: InternalAxiosRequestConfig) => {
      acontece();
      return { data: "zip", status: 200, statusText: "", headers: {}, config };
    });
  api.defaults.adapter = adaptador;
});
afterEach(() => plataforma(original));
afterAll(() => {
  api.defaults.adapter = adaptadorOriginal;
});

/** Cada espera da exportação no Android, com `acontece` dentro dela. */
const PASSOS: [string, () => void][] = [
  [
    "enquanto o servidor acorda",
    () =>
      acordar.mockImplementation(async () => {
        acontece();
        return true;
      }),
  ],
  [
    "durante o download",
    () =>
      fs.downloadAsync.mockImplementation(async () => {
        acontece();
        return { status: 200 } as never;
      }),
  ],
  [
    "na escolha da pasta",
    () =>
      saf.requestDirectoryPermissionsAsync.mockImplementation(async () => {
        acontece();
        return { granted: true, directoryUri: "content://pasta" };
      }),
  ],
  [
    "durante a leitura",
    () =>
      fs.readAsStringAsync.mockImplementation(async () => {
        acontece();
        return "UEsDBA==";
      }),
  ],
  [
    "durante a gravação",
    () =>
      fs.writeAsStringAsync.mockImplementation(async () => {
        acontece();
      }),
  ],
];

describe("troca de senha durante a exportação", () => {
  it.each(PASSOS)("%s: o arquivo é entregue", async (_, preparar) => {
    preparar();
    noMeio = trocarSenha;

    await expect(downloadMyData()).resolves.toBe(true);

    expect(sessao().token).toBe(ANA_DEPOIS);
    expect(fs.writeAsStringAsync).toHaveBeenCalledWith(
      "content://pasta/novo",
      "UEsDBA==",
      { encoding: "base64" },
    );
    expect(fs.deleteAsync).not.toHaveBeenCalledWith(
      "content://pasta/novo",
      expect.anything(),
    );
  });

  it("antes de o download sair: ele leva o token novo", async () => {
    PASSOS[0][1]();
    noMeio = trocarSenha;

    await downloadMyData();

    expect(tokensUsados()).toEqual([`Bearer ${ANA_DEPOIS}`]);
  });

  it.each([401, 403])(
    "o token antigo é recusado (%i): baixa de novo com o novo, e a sessão fica",
    async (status) => {
      fs.downloadAsync.mockImplementationOnce(async () => {
        trocarSenha();
        return { status } as never;
      });

      await expect(downloadMyData()).resolves.toBe(true);

      expect(tokensUsados()).toEqual([`Bearer ${ANA}`, `Bearer ${ANA_DEPOIS}`]);
      expect(sessao().token).toBe(ANA_DEPOIS);
    },
  );

  it("o token novo também é recusado: a sessão acaba, sem outra tentativa", async () => {
    fs.downloadAsync.mockImplementation(async () => {
      if (sessao().token === ANA) trocarSenha();
      return { status: 401 } as never;
    });

    await expect(downloadMyData()).rejects.toBeTruthy();

    expect(fs.downloadAsync).toHaveBeenCalledTimes(2);
    expect(sessao().token).toBeNull();
  });

  it("a trava continua: outro toque não pede nada", async () => {
    let soltar!: () => void;
    fs.downloadAsync.mockReturnValue(
      new Promise((ok) => (soltar = () => ok({ status: 200 } as never))),
    );
    const pedido = downloadMyData();
    await new Promise((ok) => setTimeout(ok, 10));
    trocarSenha();

    const segundo = downloadMyData().catch((e) => e);
    await new Promise((ok) => setTimeout(ok, 10));
    const pedidos = fs.downloadAsync.mock.calls.length;
    soltar();

    await expect(pedido).resolves.toBe(true);
    await expect(segundo).resolves.toBe(false);
    expect(pedidos).toBe(1);
  });

  it("no iOS, durante o download: o arquivo é compartilhado", async () => {
    plataforma("ios");
    PASSOS[1][1]();
    noMeio = trocarSenha;

    await expect(downloadMyData()).resolves.toBe(true);

    expect(Share.share).toHaveBeenCalledTimes(1);
  });

  it("na web, durante o download: o arquivo é entregue", async () => {
    plataforma("web");
    noMeio = trocarSenha;

    await expect(downloadMyData()).resolves.toBe(true);

    expect(downloadBlobOnWeb).toHaveBeenCalledTimes(1);
  });
});

describe("useMyDataExportRunning numa tela montada", () => {
  /** Uma exportação parada no download, com a tela já mostrando que ela corre. */
  const comExportacaoEmCurso = async () => {
    let soltar!: () => void;
    fs.downloadAsync.mockReturnValue(
      new Promise((ok) => (soltar = () => ok({ status: 200 } as never))),
    );
    const { result } = renderHook(() => useMyDataExportRunning());
    let pedido!: Promise<unknown>;
    await act(async () => {
      pedido = downloadMyData().catch((e) => e);
    });
    expect(result.current).toBe(true);
    const terminar = () =>
      act(async () => {
        soltar();
        await pedido;
      });
    return { result, terminar };
  };

  it("uma nova entrada com o mesmo token solta a tela", async () => {
    const { result, terminar } = await comExportacaoEmCurso();

    act(() => sessao().completeLogin(ANA, "Ana"));

    expect(result.current).toBe(false);
    await terminar();
  });

  it("a troca de senha a mantém até o fim", async () => {
    const { result, terminar } = await comExportacaoEmCurso();

    act(trocarSenha);

    expect(result.current).toBe(true);
    await terminar();
    expect(result.current).toBe(false);
  });
});

const FINS: [string, () => void][] = [
  ["a pessoa sai", () => sessao().logout()],
  [
    "outra pessoa entra",
    () => {
      sessao().logout();
      sessao().completeLogin(BIA, "Bia");
    },
  ],
  [
    "a mesma pessoa sai e entra de novo",
    () => {
      sessao().logout();
      sessao().completeLogin(ANA_DEPOIS, "Ana");
    },
  ],
];

describe.each(FINS)("%s durante a exportação", (_fim, encerrar) => {
  it.each(PASSOS)("%s: o arquivo é descartado", async (_, preparar) => {
    preparar();
    noMeio = encerrar;

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });

    // o que chegou a ser criado na pasta escolhida sai dela
    expect(
      fs.deleteAsync.mock.calls.filter(([uri]) => uri === "content://pasta/novo"),
    ).toHaveLength(saf.createFileAsync.mock.calls.length);
  });

  it("na criação do arquivo: nada é gravado, e o arquivo vazio sai", async () => {
    saf.createFileAsync.mockImplementation(async () => {
      acontece();
      return "content://pasta/novo";
    });
    noMeio = encerrar;

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });

    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalledWith("content://pasta/novo", {
      idempotent: true,
    });
  });

  it("no iOS, com a folha de compartilhar aberta: quem pediu não é avisado", async () => {
    plataforma("ios");
    (Share.share as jest.Mock).mockImplementation(async () => {
      acontece();
      return { action: "sharedAction" };
    });
    noMeio = encerrar;

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });
  });

  it("na web: o arquivo é descartado, sem outro pedido", async () => {
    plataforma("web");
    noMeio = encerrar;

    await expect(downloadMyData()).rejects.toMatchObject({
      sessionEnded: true,
    });

    expect(adaptador).toHaveBeenCalledTimes(1);
    expect(downloadBlobOnWeb).not.toHaveBeenCalled();
  });
});
