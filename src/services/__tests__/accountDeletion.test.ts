// O que o aparelho faz quando a exclusão da conta termina sem a resposta dela.
//
// Cliente HTTP, interceptors e stores são os de verdade; só o fio é trocado.
import { AxiosError } from "axios";
import type { InternalAxiosRequestConfig } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import api, { deleteMyAccount } from "../api";
import { useAuthStore } from "../../store/authStore";
import { useFavoritesStore } from "../../store/favoritesStore";
import { useToastStore } from "../../store/toastStore";
import { userKeyFromToken } from "../../utils/sessionIdentity";

jest.mock("../../store/serverStore", () => ({
  healthUrlFrom: (url: string) => url,
  waitForServer: jest.fn().mockResolvedValue(true),
}));

const jwt = (sub: string, serie = "1") =>
  `h.${Buffer.from(JSON.stringify({ sub, serie })).toString("base64url")}.s`;
const ANA = jwt("ana@example.com");
const BIA = jwt("bia@example.com");
const CHAVE_ANA = userKeyFromToken(ANA);
const EXCLUIDA = "Sua conta foi excluída.";

type Resposta = number | "timeout" | Promise<number>;
let respostas: Record<string, Resposta>;
const original = api.defaults.adapter;
const cofre = SecureStore.setItemAsync as jest.Mock;

const adaptador = async (config: InternalAxiosRequestConfig) => {
  const status = await respostas[`${config.method} ${config.url}`];
  if (status === "timeout") {
    throw new AxiosError("timeout", "ECONNABORTED", config);
  }
  const response = {
    data: { token: ANA, name: "Ana" },
    status,
    statusText: "",
    headers: {},
    config,
  };
  if (status >= 400) {
    throw new AxiosError("falhou", "ERR_BAD_RESPONSE", config, null, response);
  }
  return response;
};

const entrar = (token: string) =>
  useAuthStore.setState({
    token,
    userName: "Pessoa",
    lastUserKey: userKeyFromToken(token),
    pendingDeletion: null,
  });
const marca = () => useAuthStore.getState().pendingDeletion;
const favoritos = () => useFavoritesStore.getState().favorites;
const aviso = () => useToastStore.getState().message;

/** O que está no disco agora: a última gravação do cofre. */
const noDisco = () => {
  const gravacoes = cofre.mock.calls.filter(([k]) => k === "_auth_storage");
  return JSON.parse(gravacoes[gravacoes.length - 1][1]).state;
};

beforeEach(() => {
  respostas = { "get /users/me": 401 };
  api.defaults.adapter = adaptador as never;
  cofre.mockReset().mockResolvedValue(undefined);
  (SecureStore.deleteItemAsync as jest.Mock).mockClear();
  useToastStore.getState().reset();
  entrar(ANA);
  useFavoritesStore.setState({ favorites: ["USD"] });
});
afterAll(() => {
  api.defaults.adapter = original;
});

describe("exclusão da conta sem resposta", () => {
  it("a marca está no disco antes de o pedido sair", async () => {
    let gravou!: () => void;
    cofre.mockReturnValue(new Promise<void>((ok) => (gravou = ok)));
    const envio = jest.fn(adaptador);
    api.defaults.adapter = envio as never;
    respostas["delete /users/me"] = 204;

    const pedido = deleteMyAccount("senha");
    await new Promise((ok) => setTimeout(ok, 10));
    expect(envio).not.toHaveBeenCalled();
    expect(noDisco().pendingDeletion).toBe(CHAVE_ANA);

    gravou();
    await pedido;
    expect(envio).toHaveBeenCalledTimes(1);
  });

  it("depois de um timeout, o 401 seguinte limpa o aparelho", async () => {
    respostas["delete /users/me"] = "timeout";
    await expect(deleteMyAccount("senha")).rejects.toBeInstanceOf(AxiosError);
    expect(useAuthStore.getState().token).toBe(ANA);
    expect(favoritos()).toEqual(["USD"]);

    await expect(api.get("/users/me")).rejects.toMatchObject({
      sessionEnded: true,
    });

    expect(useAuthStore.getState()).toMatchObject({
      token: null,
      lastUserKey: null,
      pendingDeletion: null,
    });
    expect(favoritos()).toEqual([]);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
      "_economize_device_token",
    );
    expect(aviso()).toBe(EXCLUIDA);
  });

  it("o 401 de outro pedido durante a exclusão limpa o aparelho", async () => {
    let responder!: (status: number) => void;
    respostas["delete /users/me"] = new Promise((ok) => (responder = ok));
    const exclusao = deleteMyAccount("senha").catch((e) => e);
    await new Promise((ok) => setTimeout(ok, 10));

    await api.get("/users/me").catch(() => {});
    expect(favoritos()).toEqual([]);
    expect(aviso()).toBe(EXCLUIDA);

    responder(204);
    await expect(exclusao).resolves.toMatchObject({ sessionEnded: true });
    expect(useAuthStore.getState().lastUserKey).toBeNull();
    expect(aviso()).toBe(EXCLUIDA);
  });

  it("a marca sobrevive a fechar o app, e o 401 da abertura limpa", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    const disco = JSON.stringify({ state: noDisco(), version: 0 });

    useAuthStore.setState({
      token: null,
      lastUserKey: null,
      pendingDeletion: null,
    });
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(disco);
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().token).toBe(ANA);
    expect(marca()).toBe(CHAVE_ANA);

    await api.get("/users/me").catch(() => {});

    expect(favoritos()).toEqual([]);
    expect(aviso()).toBe(EXCLUIDA);
  });

  it.each([400, 409, 426, 429])(
    "recusa definitiva (%i) tira a marca, e a conta segue como estava",
    async (status) => {
      respostas["delete /users/me"] = status;
      await deleteMyAccount("senha").catch(() => {});
      expect(marca()).toBeNull();
      expect(noDisco().pendingDeletion).toBeNull();

      await api.get("/users/me").catch(() => {});

      expect(favoritos()).toEqual(["USD"]);
      expect(aviso()).toMatch(/sessão expirou/);
    },
  );

  it("um 500 não diz se a conta foi excluída: a marca fica", async () => {
    respostas["delete /users/me"] = 500;
    await deleteMyAccount("senha").catch(() => {});
    expect(marca()).toBe(CHAVE_ANA);
  });

  it("entrar de novo tira a marca: a conta existe", async () => {
    respostas["delete /users/me"] = "timeout";
    respostas["post /auth/login"] = 200;
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().logout();
    expect(marca()).toBe(CHAVE_ANA);

    await useAuthStore.getState().login("ana@example.com", "senha");

    expect(marca()).toBeNull();
    expect(favoritos()).toEqual(["USD"]);
  });

  it("senha errada no login não é resposta da exclusão", async () => {
    respostas["delete /users/me"] = "timeout";
    respostas["post /auth/login"] = 401;
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().logout();

    await useAuthStore.getState().login("ana@example.com", "x").catch(() => {});

    expect(marca()).toBe(CHAVE_ANA);
    expect(favoritos()).toEqual(["USD"]);
  });

  it("a marca de uma conta não toca nos dados de outra", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().logout();
    useAuthStore.getState().completeLogin(BIA, "Bia");
    useFavoritesStore.setState({ favorites: ["EUR"] });
    (AsyncStorage.removeItem as jest.Mock).mockClear();
    (SecureStore.deleteItemAsync as jest.Mock).mockClear();

    await api.get("/users/me").catch(() => {});

    expect(favoritos()).toEqual(["EUR"]);
    expect(useAuthStore.getState().lastUserKey).toBe(userKeyFromToken(BIA));
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(aviso()).toMatch(/sessão expirou/);
  });
});
