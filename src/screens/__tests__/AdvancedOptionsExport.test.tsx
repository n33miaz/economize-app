// O backup das Opções avançadas é da sessão que o pediu. O authStore e a
// limpeza da saída são os de verdade; só as buscas e o disco são trocados.
import React from "react";
import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";
import { act, fireEvent, render } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AdvancedOptions from "../AdvancedOptions";
import { useAuthStore } from "../../store/authStore";
import { useBankStore } from "../../store/bankStore";
import { useCategoriesStore } from "../../store/categoriesStore";
import { useToastStore } from "../../store/toastStore";
import { useUserStore } from "../../store/userStore";
import { useWalletStore } from "../../store/walletStore";
import * as Haptics from "../../utils/haptics";
import { downloadBlobOnWeb } from "../../utils/saveFile";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: jest.fn(),
  readDirectoryAsync: jest.fn().mockResolvedValue([]),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true }),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  writeAsStringAsync: jest.fn(),
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(),
    createFileAsync: jest.fn(),
  },
}));
jest.mock("../../utils/saveFile", () => ({
  ...jest.requireActual("../../utils/saveFile"),
  downloadBlobOnWeb: jest.fn(),
}));
jest.mock("../../utils/haptics", () => ({
  ...jest.requireActual("../../utils/haptics"),
  notificationAsync: jest.fn(),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
    getState: () => ({ index: 0, routes: [{ name: "OpcoesAvancadas" }] }),
  }),
  useRoute: () => ({ params: {} }),
  useIsFocused: () => true,
  useFocusEffect: () => {},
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
const baixar = downloadBlobOnWeb as jest.Mock;
const vibrar = Haptics.notificationAsync as jest.Mock;
const compartilhar = jest.spyOn(Share, "share");
const original = Platform.OS;
const plataforma = (os: string) =>
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });
const sessao = () => useAuthStore.getState();
const aviso = () => useToastStore.getState().message;

/** O que acontece à sessão no passo em teste; só na primeira vez. */
let noMeio: () => void;
const acontece = () => {
  const agora = noMeio;
  noMeio = () => {};
  agora();
};
const lerExtrato = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  plataforma("android");
  sessao().completeLogin(ANA, "Ana");
  useToastStore.getState().reset();
  noMeio = () => {};
  const pronta = async () => {};
  useUserStore.setState({ fetchMe: pronta });
  useWalletStore.setState({ fetchTransactions: pronta });
  useCategoriesStore.setState({
    items: [{ id: "c1", name: "Mercado" }] as never,
    fetch: pronta,
  });
  lerExtrato.mockReset().mockResolvedValue(true);
  useBankStore.setState({ ensureHistory: lerExtrato });
  fs.makeDirectoryAsync.mockReset().mockResolvedValue(undefined);
  fs.writeAsStringAsync.mockReset().mockResolvedValue(undefined);
  saf.requestDirectoryPermissionsAsync.mockReset().mockResolvedValue({
    granted: true,
    directoryUri: "content://pasta",
  });
  saf.createFileAsync.mockReset().mockResolvedValue("content://pasta/novo");
  compartilhar
    .mockReset()
    .mockResolvedValue({ action: "sharedAction" } as never);
});
afterEach(() => plataforma(original));

/** Toca em exportar e espera a exportação inteira terminar. */
const exportar = async () => {
  const { getByText } = render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <AdvancedOptions />
    </SafeAreaProvider>,
  );
  await act(async () => {
    fireEvent.press(getByText("Exportar meus dados"));
    await new Promise((ok) => setTimeout(ok, 20));
  });
};

const naLeitura = (historicoInteiro = true) =>
  lerExtrato.mockImplementation(async () => {
    acontece();
    return historicoInteiro;
  });
const naEscolhaDaPasta = () =>
  saf.requestDirectoryPermissionsAsync.mockImplementation(async () => {
    acontece();
    return { granted: true, directoryUri: "content://pasta" };
  });
const naCriacao = () =>
  saf.createFileAsync.mockImplementation(async () => {
    acontece();
    return "content://pasta/novo";
  });
const naGravacao = () =>
  fs.writeAsStringAsync.mockImplementation(async () => acontece());

const semAviso = () => {
  expect(aviso()).toBe("");
  expect(vibrar).not.toHaveBeenCalled();
};

const FINS: [string, () => void][] = [
  ["a sessão acaba", () => sessao().logout()],
  [
    "outra conta entra",
    () => {
      sessao().logout();
      sessao().completeLogin(BIA, "Bia");
    },
  ],
  [
    "a mesma conta sai e entra de novo",
    () => {
      sessao().logout();
      sessao().completeLogin(ANA_DEPOIS, "Ana");
    },
  ],
];

describe.each(FINS)("%s durante o backup", (_fim, encerrar) => {
  beforeEach(() => {
    noMeio = encerrar;
  });

  it("entre duas leituras: a pasta nem é pedida, e nada é avisado", async () => {
    naLeitura();
    await exportar();

    expect(saf.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
    semAviso();
  });

  it("entre duas leituras, sem o extrato inteiro: nada é avisado", async () => {
    naLeitura(false);
    await exportar();
    semAviso();
  });

  it("com a escolha da pasta aberta: nada é gravado nem avisado", async () => {
    naEscolhaDaPasta();
    await exportar();

    expect(saf.createFileAsync).not.toHaveBeenCalled();
    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
    semAviso();
  });

  it("na criação do arquivo: nada é gravado, e o arquivo vazio sai", async () => {
    naCriacao();
    await exportar();

    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalledWith("content://pasta/novo", {
      idempotent: true,
    });
    semAviso();
  });

  it("durante a gravação: o arquivo sai da pasta, e nada é avisado", async () => {
    naGravacao();
    await exportar();

    expect(fs.deleteAsync).toHaveBeenCalledWith("content://pasta/novo", {
      idempotent: true,
    });
    semAviso();
  });

  it("a escolha da pasta falha: nada é avisado", async () => {
    saf.requestDirectoryPermissionsAsync.mockImplementation(async () => {
      acontece();
      throw new Error("falhou");
    });
    await exportar();
    semAviso();
  });

  it("no iOS, ao criar a pasta do cache: nada é gravado nem compartilhado", async () => {
    plataforma("ios");
    fs.makeDirectoryAsync.mockImplementation(async () => acontece());
    await exportar();

    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
    expect(compartilhar).not.toHaveBeenCalled();
    semAviso();
  });

  it("no iOS, durante a gravação: nada é compartilhado, e o cache é limpo", async () => {
    plataforma("ios");
    naGravacao();
    await exportar();

    expect(compartilhar).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalledWith(
      expect.stringMatching(/^file:\/\/\/cache\/economize-[^/]+\/$/),
      { idempotent: true },
    );
    semAviso();
  });

  it("no iOS, com a folha de compartilhar aberta: nada é avisado", async () => {
    plataforma("ios");
    compartilhar.mockImplementation(async () => {
      acontece();
      return { action: "sharedAction" } as never;
    });
    await exportar();
    semAviso();
  });

  it("na web, entre duas leituras: nada é baixado nem avisado", async () => {
    plataforma("web");
    naLeitura();
    await exportar();

    expect(baixar).not.toHaveBeenCalled();
    semAviso();
  });
});

describe("troca de senha durante o backup: ele termina normalmente", () => {
  beforeEach(() => {
    noMeio = () => sessao().renewSession(ANA_DEPOIS, "Ana");
  });

  it.each([
    ["entre duas leituras", naLeitura],
    ["com a escolha da pasta aberta", naEscolhaDaPasta],
    ["durante a gravação", naGravacao],
  ])("%s", async (_, preparar) => {
    preparar();
    await exportar();

    expect(sessao().token).toBe(ANA_DEPOIS);
    expect(fs.writeAsStringAsync).toHaveBeenCalledWith(
      "content://pasta/novo",
      expect.stringContaining("Mercado"),
    );
    expect(fs.deleteAsync).not.toHaveBeenCalled();
    expect(aviso()).toMatch(/pasta escolhida/);
  });

  it("na web, entre duas leituras", async () => {
    plataforma("web");
    naLeitura();
    await exportar();

    expect(sessao().token).toBe(ANA_DEPOIS);
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(aviso()).toMatch(/confira seus downloads/);
  });
});
