// O que o aparelho faz quando a exclusão da conta termina sem a resposta dela.
//
// Cliente HTTP, interceptors e stores são os de verdade; só o fio é trocado.
import { AxiosError } from "axios";
import type { InternalAxiosRequestConfig } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import {
  DELETION_PROOF_DELAY_MS,
  decideDeletion,
  readDeletionMark,
} from "../accountDeletion";
import api, { deleteMyAccount } from "../api";
import { describeSaveFailure } from "../requestFailure";
import { useAiStore } from "../../store/aiStore";
import { useAuthStore } from "../../store/authStore";
import { useFavoritesStore } from "../../store/favoritesStore";
import { useToastStore } from "../../store/toastStore";
import { readDeviceToken, saveDeviceToken } from "../../utils/deviceIdentity";
import { userKeyFromToken } from "../../utils/sessionIdentity";

jest.mock("expo-file-system", () => ({
  cacheDirectory: "file:///cache/",
  readDirectoryAsync: jest.fn().mockResolvedValue(["economize-1", "fonte.ttf"]),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../store/serverStore", () => ({
  healthUrlFrom: (url: string) => url,
  waitForServer: jest.fn().mockResolvedValue(true),
}));

const jwt = (sub: string, serie = "1") =>
  `h.${Buffer.from(JSON.stringify({ sub, serie })).toString("base64url")}.s`;
const ANA = jwt("ana@example.com");
const BIA = jwt("bia@example.com");
const CHAVE_ANA = userKeyFromToken(ANA);
const ENCERRADA =
  "Sessão encerrada depois do pedido de exclusão. Se a conta ainda existir, entre de novo e repita o pedido.";
const DIA_MS = 24 * 60 * 60 * 1000;

type Resposta = number | "timeout" | Promise<number>;
let respostas: Record<string, Resposta>;
let tokenDoLogin = ANA;
const original = api.defaults.adapter;
const cofre = SecureStore.setItemAsync as jest.Mock;

const adaptador = async (config: InternalAxiosRequestConfig) => {
  const status = await respostas[`${config.method} ${config.url}`];
  if (status === "timeout") {
    throw new AxiosError("timeout", "ECONNABORTED", config);
  }
  const response = {
    data: { token: tokenDoLogin, name: "Ana" },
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
/** De quem é a marca de agora. */
const marca = () => useAuthStore.getState().pendingDeletion?.account ?? null;
const favoritos = () => useFavoritesStore.getState().favorites;
const aviso = () => useToastStore.getState().message;

/** O que está no disco agora: a última gravação do cofre. */
const noDisco = () => {
  const gravacoes = cofre.mock.calls.filter(([k]) => k === "_auth_storage");
  return JSON.parse(gravacoes[gravacoes.length - 1][1]).state;
};

beforeEach(() => {
  respostas = { "get /users/me": 401 };
  tokenDoLogin = ANA;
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
  const AGORA = 1_800_000_000_000;
  const LIMITE = DELETION_PROOF_DELAY_MS;
  const EU = { account: "eu", at: AGORA - LIMITE };
  const OUTRA = { account: "outra", at: AGORA - LIMITE };
  const VALIDO = false;
  const VENCIDO = true;
  // [situação, veio da exclusão?, token do pedido, marca antes, marca depois, fim]
  it.each([
    ["1ª tentativa", true, VALIDO, null, null, "expired"],
    ["1ª tentativa", true, VENCIDO, null, null, "expired"],
    ["repetição de uma tentativa sem resposta", true, VALIDO, EU, null, "unconfirmed"],
    ["repetição de uma tentativa sem resposta", true, VENCIDO, EU, EU, "expired"],
    ["outro pedido, sem marca", false, VALIDO, null, null, "expired"],
    ["outro pedido, sem marca", false, VENCIDO, null, null, "expired"],
    ["outro pedido, com a marca", false, VALIDO, EU, null, "unconfirmed"],
    ["outro pedido, com a marca", false, VENCIDO, EU, EU, "expired"],
    ["outro pedido, marca de outra conta", false, VALIDO, OUTRA, OUTRA, "expired"],
    ["outro pedido, marca de outra conta", false, VENCIDO, OUTRA, OUTRA, "expired"],
  ] as const)(
    "401: %s (exclusão: %s, token vencido: %s)",
    (_, deletion, tokenExpired, before, mark, end) => {
      expect(
        decideDeletion({
          deletion,
          status: 401,
          before,
          account: "eu",
          tokenExpired,
          now: AGORA,
        }),
      ).toEqual({ mark, end });
    },
  );

  // [situação, veio da exclusão?, status, marca antes, marca depois, fim da sessão]
  it.each([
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
    ["500", true, 500, null, { account: "eu", at: AGORA }, null],
    ["sem resposta", true, null, null, { account: "eu", at: AGORA }, null],
    ["repetição sem resposta: vale a hora dela", true, null, EU, { account: "eu", at: AGORA }, null],
    ["resposta boa e posterior", false, 200, EU, null, null],
    ["resposta boa, marca de outra conta", false, 200, OUTRA, OUTRA, null],
  ] as const)("%s", (_, deletion, status, before, mark, end) => {
    expect(
      decideDeletion({ deletion, status, before, account: "eu", now: AGORA }),
    ).toEqual({ mark, end });
  });

  // [situação, hora da marca, a sessão é nova?, hora da marca que fica]
  it.each([
    ["dentro do limite: fica", AGORA - LIMITE + 1, false, AGORA - LIMITE + 1],
    ["no limite: sai", AGORA - LIMITE, false, undefined],
    ["hora no futuro (o relógio voltou): conta a partir de agora", AGORA + 1, false, AGORA],
    ["sem hora (versão anterior): conta a partir de agora", null, false, AGORA],
    ["sessão nova dentro do limite: sai", AGORA, true, undefined],
    ["sessão nova, hora no futuro: sai", AGORA + 1, true, undefined],
    ["sessão nova, sem hora: sai", null, true, undefined],
  ] as const)("resposta boa, marca %s", (_, at, newSession, fica) => {
    expect(
      decideDeletion({
        deletion: false,
        status: 200,
        before: { account: "eu", at },
        account: "eu",
        newSession,
        now: AGORA,
      }),
    ).toEqual({
      mark: fica === undefined ? null : { account: "eu", at: fica },
      end: null,
    });
  });

  it.each([400, 409])("%i dentro do limite: a marca sai na hora", (status) => {
    expect(
      decideDeletion({
        deletion: true,
        status,
        before: { account: "eu", at: AGORA },
        account: "eu",
        now: AGORA,
      }).mark,
    ).toBeNull();
  });
});

describe("readDeletionMark: só o que o app grava", () => {
  it.each([
    ["a marca de hoje", { account: "eu", at: 5 }, { account: "eu", at: 5 }],
    ["a marca sem hora", { account: "eu", at: null }, { account: "eu", at: null }],
    ["o texto da versão anterior", "eu", { account: "eu", at: null }],
    ["nada", null, null],
    ["conta que não é texto", { account: 7, at: 5 }, null],
    ["conta vazia", { account: "", at: 5 }, null],
    ["texto vazio", "", null],
    ["hora que não é número", { account: "eu", at: NaN }, { account: "eu", at: null }],
    // `1e999` num JSON é lido como infinito
    ["hora infinita", JSON.parse('{"account":"eu","at":1e999}'), { account: "eu", at: null }],
    ["hora infinita para trás", JSON.parse('{"account":"eu","at":-1e999}'), { account: "eu", at: null }],
  ])("%s", (_, gravada, lida) => {
    expect(readDeletionMark(gravada)).toEqual(lida);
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
    expect(noDisco().pendingDeletion?.account).toBe(CHAVE_ANA);

    gravou();
    await pedido;
    expect(envio).toHaveBeenCalledTimes(1);
  });

  it("depois de um timeout, o 401 seguinte limpa o aparelho, sem afirmar a exclusão", async () => {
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
    expect(aviso()).toBe(ENCERRADA);
  });

  it("o 401 de outro pedido durante a exclusão limpa o aparelho", async () => {
    let responder!: (status: number) => void;
    respostas["delete /users/me"] = new Promise((ok) => (responder = ok));
    const exclusao = deleteMyAccount("senha").catch((e) => e);
    await new Promise((ok) => setTimeout(ok, 10));

    await api.get("/users/me").catch(() => {});
    expect(favoritos()).toEqual([]);
    expect(aviso()).toBe(ENCERRADA);

    responder(204);
    await expect(exclusao).resolves.toMatchObject({ sessionEnded: true });
    expect(useAuthStore.getState().lastUserKey).toBeNull();
    expect(aviso()).toBe(ENCERRADA);
  });

  describe("o app é fechado e aberto de novo", () => {
    const lerCofre = SecureStore.getItemAsync as jest.Mock;
    const apagarDoCofre = SecureStore.deleteItemAsync as jest.Mock;
    const conversa = () => useAiStore.getState().messages.map((m) => m.text);
    let guardado: Map<string, string>;
    let relogio: jest.SpyInstance;
    let agora: number;

    /** Um token de 24 horas, emitido agora, como o do servidor. */
    const tokenDeUmDia = () =>
      `h.${Buffer.from(
        JSON.stringify({
          sub: "ana@example.com",
          exp: Math.floor((agora + DIA_MS) / 1000),
        }),
      ).toString("base64url")}.s`;

    beforeEach(() => {
      guardado = new Map();
      cofre.mockImplementation(async (k, v) => void guardado.set(k, v));
      lerCofre.mockImplementation(async (k) => guardado.get(k) ?? null);
      apagarDoCofre.mockImplementation(async (k) => void guardado.delete(k));
      agora = 1_800_000_000_000;
      relogio = jest.spyOn(Date, "now").mockImplementation(() => agora);
    });
    afterEach(() => {
      relogio.mockRestore();
      lerCofre.mockReset().mockResolvedValue(null);
      apagarDoCofre.mockReset().mockResolvedValue(undefined);
    });

    /** Entra, pede a exclusão sem rede, fecha o app e abre `depois` ms após entrar. */
    const excluirSemRedeEReabrir = async (depois: number) => {
      const token = tokenDeUmDia();
      entrar(token);
      await saveDeviceToken("aparelho-conhecido");
      useAiStore.setState({
        messages: [{ id: "1", text: "oi, Nino", isUser: true, timestamp: agora }],
      });
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});

      const disco = guardado.get("_auth_storage")!;
      useAuthStore.setState({
        token: null,
        lastUserKey: null,
        pendingDeletion: null,
      });
      guardado.set("_auth_storage", disco);
      agora += depois;
      await useAuthStore.persist.rehydrate();
      expect(useAuthStore.getState().token).toBe(token);
      expect(marca()).toBe(CHAVE_ANA);

      await api.get("/users/me").catch(() => {});
      expect(useAuthStore.getState().token).toBeNull();
    };

    it("token vencido: o 401 da abertura é sessão expirada, e nada é apagado", async () => {
      await excluirSemRedeEReabrir(DIA_MS + 60_000);

      expect(aviso()).toMatch(/sessão expirou/);
      expect(marca()).toBe(CHAVE_ANA);
      expect(conversa()).toEqual(["oi, Nino"]);
      expect(favoritos()).toEqual(["USD"]);
      expect(await readDeviceToken()).toBe("aparelho-conhecido");

      tokenDoLogin = tokenDeUmDia();
      respostas["post /auth/login"] = 200;
      respostas["get /users/me"] = 200;
      await useAuthStore.getState().login("ana@example.com", "senha");
      await api.get("/users/me");

      expect(marca()).toBeNull();
      expect(noDisco().pendingDeletion).toBeNull();
      expect(conversa()).toEqual(["oi, Nino"]);
      expect(favoritos()).toEqual(["USD"]);
      expect(await readDeviceToken()).toBe("aparelho-conhecido");
    });

    it("token ainda válido: a marca sobrevive a fechar o app, e o 401 da abertura limpa", async () => {
      await excluirSemRedeEReabrir(60_000);

      expect(aviso()).toBe(ENCERRADA);
      expect(marca()).toBeNull();
      expect(conversa()).not.toContain("oi, Nino");
      expect(favoritos()).toEqual([]);
      expect(await readDeviceToken()).toBeNull();
    });

    /** Fecha o app e abre de novo, com o disco como ficou (ou o que for dado). */
    const reabrir = async (pendingDeletion?: unknown) => {
      const disco = JSON.parse(guardado.get("_auth_storage")!);
      if (pendingDeletion !== undefined) {
        disco.state.pendingDeletion = pendingDeletion;
      }
      useAuthStore.setState({ token: null, pendingDeletion: null });
      guardado.set("_auth_storage", JSON.stringify(disco));
      await useAuthStore.persist.rehydrate();
    };
    const minutos = (n: number) => (agora += n * 60_000);
    const conferirConta = async () => {
      respostas["get /users/me"] = 200;
      await api.get("/users/me");
    };

    it("a marca resiste a uma resposta boa dentro do limite, e sai depois dele", async () => {
      entrar(tokenDeUmDia());
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});

      minutos(5);
      await conferirConta();
      expect(marca()).toBe(CHAVE_ANA);

      await reabrir();
      minutos(4);
      await conferirConta();
      expect(marca()).toBe(CHAVE_ANA);
      expect(noDisco().pendingDeletion.account).toBe(CHAVE_ANA);

      minutos(1);
      await conferirConta();
      expect(marca()).toBeNull();
      expect(noDisco().pendingDeletion).toBeNull();
    });

    it("a exclusão que terminou depois de uma resposta boa ainda limpa o aparelho", async () => {
      entrar(tokenDeUmDia());
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});
      await conferirConta();

      minutos(1);
      respostas["get /users/me"] = 401;
      await api.get("/users/me").catch(() => {});

      expect(favoritos()).toEqual([]);
      expect(aviso()).toBe(ENCERRADA);
    });

    it("o limite conta da última tentativa", async () => {
      entrar(tokenDeUmDia());
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});
      minutos(9);
      await deleteMyAccount("senha").catch(() => {});

      minutos(9);
      await conferirConta();
      expect(marca()).toBe(CHAVE_ANA);
    });

    it("o relógio que voltou não prende a marca para sempre", async () => {
      entrar(tokenDeUmDia());
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});

      minutos(-365 * 24 * 60);
      await conferirConta();
      expect(marca()).toBe(CHAVE_ANA);
      await reabrir();
      minutos(10);
      await conferirConta();
      expect(marca()).toBeNull();
    });

    it("marca gravada sem hora: um 401 com o token válido ainda limpa", async () => {
      entrar(tokenDeUmDia());
      await reabrir(CHAVE_ANA);
      expect(marca()).toBe(CHAVE_ANA);

      await api.get("/users/me").catch(() => {});

      expect(marca()).toBeNull();
      expect(favoritos()).toEqual([]);
      expect(aviso()).toBe(ENCERRADA);
    });

    it("marca gravada sem hora: as respostas boas a tiram, com o mesmo limite", async () => {
      entrar(tokenDeUmDia());
      await reabrir(CHAVE_ANA);

      await conferirConta();
      expect(marca()).toBe(CHAVE_ANA);
      minutos(10);
      await conferirConta();
      expect(marca()).toBeNull();
    });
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

  it("o 401 da segunda tentativa, com o token válido, limpa o aparelho", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    respostas["delete /users/me"] = 401;
    await deleteMyAccount("senha").catch(() => {});

    expect(useAuthStore.getState().token).toBeNull();
    expect(marca()).toBeNull();
    expect(favoritos()).toEqual([]);
    expect(aviso()).toBe(ENCERRADA);
  });

  it.each([426, 429])(
    "%i na repetição não responde pela tentativa anterior: a marca volta",
    async (status) => {
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});
      respostas["delete /users/me"] = status;
      await deleteMyAccount("senha").catch(() => {});
      expect(marca()).toBe(CHAVE_ANA);
      expect(noDisco().pendingDeletion?.account).toBe(CHAVE_ANA);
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
    const depois = Date.now() + DELETION_PROOF_DELAY_MS;
    const relogio = jest.spyOn(Date, "now").mockReturnValue(depois);
    await api.get("/users/me");
    relogio.mockRestore();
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
    useAuthStore.getState().logout("refused");
    expect(marca()).toBe(CHAVE_ANA);

    await useAuthStore.getState().login("ana@example.com", "senha");

    expect(marca()).toBeNull();
    expect(favoritos()).toEqual(["USD"]);
  });

  it("senha errada no login não é resposta da exclusão", async () => {
    respostas["delete /users/me"] = "timeout";
    respostas["post /auth/login"] = 401;
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().logout("refused");

    await useAuthStore.getState().login("ana@example.com", "x").catch(() => {});

    expect(marca()).toBe(CHAVE_ANA);
    expect(favoritos()).toEqual(["USD"]);
  });

  it("a marca de uma conta não toca nos dados de outra", async () => {
    respostas["delete /users/me"] = "timeout";
    await deleteMyAccount("senha").catch(() => {});
    useAuthStore.getState().logout("refused");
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

  describe("sair à mão", () => {
    const arrumarAparelho = async () => {
      await saveDeviceToken("aparelho-conhecido");
      useAiStore.setState({
        messages: [{ id: "1", text: "oi, Nino", isUser: true, timestamp: 1 }],
      });
      (SecureStore.deleteItemAsync as jest.Mock).mockClear();
      (FileSystem.deleteAsync as jest.Mock).mockClear();
    };
    const conversa = () => useAiStore.getState().messages.map((m) => m.text);
    const passo = () => new Promise((ok) => setTimeout(ok, 10));

    it("com a marca da conta atual: limpa o aparelho como na exclusão confirmada", async () => {
      await arrumarAparelho();
      respostas["delete /users/me"] = "timeout";
      await deleteMyAccount("senha").catch(() => {});

      useAuthStore.getState().logout();
      await passo();

      expect(useAuthStore.getState()).toMatchObject({
        token: null,
        lastUserKey: null,
        pendingDeletion: null,
      });
      expect(noDisco().pendingDeletion).toBeNull();
      expect(conversa()).not.toContain("oi, Nino");
      expect(favoritos()).toEqual([]);
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
        "_economize_device_token",
      );
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "file:///cache/economize-1",
        { idempotent: true },
      );
    });

    it.each([
      ["com a marca de outra conta", { account: userKeyFromToken(BIA)!, at: 1 }],
      ["sem marca", null],
    ])("%s: é uma saída comum, e a marca fica", async (_, antes) => {
      await arrumarAparelho();
      useAuthStore.setState({ pendingDeletion: antes });

      useAuthStore.getState().logout();
      await passo();

      expect(useAuthStore.getState()).toMatchObject({
        token: null,
        lastUserKey: CHAVE_ANA,
        pendingDeletion: antes,
      });
      expect(conversa()).toEqual(["oi, Nino"]);
      expect(favoritos()).toEqual(["USD"]);
      expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });
  });
});
