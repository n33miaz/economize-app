// O que o aparelho faz quando a exclusão da conta termina sem a resposta dela.
//
// Cliente HTTP, interceptors e stores são os de verdade; só o fio é trocado.
import { AxiosError } from "axios";
import type { InternalAxiosRequestConfig } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import { decideDeletion } from "../accountDeletion";
import api, { deleteMyAccount } from "../api";
import { describeSaveFailure } from "../requestFailure";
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

describe("decideDeletion: a decisão inteira", () => {
  const EU = "eu";
  const OUTRA = "outra";
  // [situação, veio da exclusão?, status, marca antes, marca depois, fim da sessão]
  it.each([
    ["1ª tentativa, 401 nela mesma", true, 401, null, null, "expired"],
    ["tentativa anterior sem resposta, 401 na nova", true, 401, EU, null, "deleted"],
    ["exclusão sem resposta, 401 em outro pedido", false, 401, EU, null, "deleted"],
    ["sem exclusão, 401 em outro pedido", false, 401, null, null, "expired"],
    ["exclusão de outra conta, 401 nesta", false, 401, OUTRA, OUTRA, "expired"],
    ["sem exclusão, 403 em outro pedido", false, 403, null, null, "expired"],
    ["1ª tentativa, 400", true, 400, null, null, null],
    ["1ª tentativa, 403", true, 403, null, null, null],
    ["1ª tentativa, 409", true, 409, null, null, null],
    ["1ª tentativa, 426", true, 426, null, null, null],
    ["1ª tentativa, 429", true, 429, null, null, null],
    ["repetição, 400: o servidor reconheceu a conta", true, 400, EU, null, null],
    ["repetição, 409: o servidor reconheceu a conta", true, 409, EU, null, null],
    ["repetição, 403", true, 403, EU, EU, null],
    ["repetição, 426", true, 426, EU, EU, null],
    ["repetição, 429", true, 429, EU, EU, null],
    ["recusa com a marca de outra conta", true, 400, OUTRA, OUTRA, null],
    ["500", true, 500, null, EU, null],
    ["sem resposta", true, null, null, EU, null],
    ["resposta boa e posterior", false, 200, EU, null, null],
    ["resposta boa, marca de outra conta", false, 200, OUTRA, OUTRA, null],
  ] as const)("%s", (_, deletion, status, before, mark, end) => {
    expect(decideDeletion({ deletion, status, before, account: EU })).toEqual({
      mark,
      end,
    });
  });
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

  it.each([400, 403, 409, 426, 429])(
    "recusa definitiva (%i) tira a marca, e a conta segue como estava",
    async (status) => {
      respostas["delete /users/me"] = status;
      await deleteMyAccount("senha").catch(() => {});
      expect(marca()).toBeNull();
      expect(noDisco().pendingDeletion).toBeNull();
      expect(useAuthStore.getState().token).toBe(ANA);

      await api.get("/users/me").catch(() => {});

      expect(favoritos()).toEqual(["USD"]);
      expect(aviso()).toMatch(/sessão expirou/);
    },
  );

  it("o 401 da primeira tentativa é sessão expirada: os dados ficam", async () => {
    respostas["delete /users/me"] = 401;
    await deleteMyAccount("senha").catch(() => {});

    expect(useAuthStore.getState().token).toBeNull();
    expect(marca()).toBeNull();
    expect(noDisco().pendingDeletion).toBeNull();
    expect(favoritos()).toEqual(["USD"]);
    expect(aviso()).toMatch(/sessão expirou/);
  });

  it("o 401 da segunda tentativa confirma a primeira, que ficou sem resposta", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    respostas["delete /users/me"] = 401;
    await deleteMyAccount("senha").catch(() => {});

    expect(useAuthStore.getState().token).toBeNull();
    expect(marca()).toBeNull();
    expect(favoritos()).toEqual([]);
    expect(aviso()).toBe(EXCLUIDA);
  });

  it.each([426, 429])(
    "%i na repetição não responde pela tentativa anterior: a marca volta",
    async (status) => {
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});
      respostas["delete /users/me"] = status;
      await deleteMyAccount("senha").catch(() => {});
      expect(marca()).toBe(CHAVE_ANA);
      expect(noDisco().pendingDeletion).toBe(CHAVE_ANA);
    },
  );

  it("um 403 sem motivo não diz que a sessão expirou: ela continua", async () => {
    respostas["delete /users/me"] = 403;
    const erro = await deleteMyAccount("senha").catch((e) => e);
    expect(describeSaveFailure(erro, "Não deu.")).toBe("Não deu.");
  });

  it("resposta boa de um pedido feito depois tira a marca: a conta existe", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    respostas["get /users/me"] = 200;
    await api.get("/users/me");
    expect(marca()).toBeNull();
    expect(noDisco().pendingDeletion).toBeNull();
  });

  it("resposta boa de rota que não é da conta não prova nada", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    respostas["get /indicators/all"] = 200;
    await api.get("/indicators/all");
    expect(marca()).toBe(CHAVE_ANA);
  });

  it("resposta boa de um pedido feito antes ou durante não tira a marca", async () => {
    const soltar: ((status: number) => void)[] = [];
    const aberta = () => new Promise<number>((ok) => soltar.push(ok));
    const passo = () => new Promise((ok) => setTimeout(ok, 10));

    respostas["get /users/me"] = aberta();
    const antes = api.get("/users/me");
    await passo();
    respostas["delete /users/me"] = aberta();
    const exclusao = deleteMyAccount("senha").catch(() => {});
    await passo();
    respostas["get /users/me"] = aberta();
    const durante = api.get("/users/me");
    await passo();

    soltar[1](500);
    await exclusao;
    soltar[0](200);
    soltar[2](200);
    await Promise.all([antes, durante]);

    expect(marca()).toBe(CHAVE_ANA);
  });

  it("trocar a senha tira a marca: a conta existe", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().renewSession(jwt("ana@example.com", "2"), "Ana");
    expect(marca()).toBeNull();

    await api.get("/users/me").catch(() => {});
    expect(favoritos()).toEqual(["USD"]);
    expect(aviso()).toMatch(/sessão expirou/);
  });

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
