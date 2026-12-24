// Quem pode ser repetido sozinho, e quem não pode.
//
// O cliente HTTP e os interceptors são os de verdade; só o fio é trocado, por
// um adaptador que falha do jeito que cada caso pede e conta as chegadas. A
// contagem é o que importa: cada chegada a mais de um POST é um lançamento
// gravado em dobro.
import { AxiosError } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";

import api, { uploadBankStatement, upsertShoppingTrip } from "../api";
import { UNCONFIRMED_WRITE_MESSAGE, describeSaveFailure } from "../requestFailure";
import { useAuthStore } from "../../store/authStore";
import { waitForServer } from "../../store/serverStore";
import { useToastStore } from "../../store/toastStore";

jest.mock("../../store/serverStore", () => ({
  healthUrlFrom: (url: string) => url,
  waitForServer: jest.fn(),
}));

const mockWait = waitForServer as jest.Mock;
const showToast = jest.fn();
const adapterOriginal = api.defaults.adapter;

type Falha = "timeout" | number;

/** Falha na primeira chegada e aceita as seguintes; devolve o contador. */
function falhaUmaVez(falha: Falha, headers: Record<string, string> = {}) {
  const chegadas: string[] = [];
  api.defaults.adapter = async (
    config: InternalAxiosRequestConfig,
  ): Promise<AxiosResponse> => {
    chegadas.push(`${config.method} ${config.url}`);
    if (chegadas.length > 1) {
      return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config };
    }
    if (falha === "timeout") {
      throw new AxiosError("timeout", "ECONNABORTED", config);
    }
    throw new AxiosError("falhou", "ERR_BAD_RESPONSE", config, null, {
      data: {},
      status: falha,
      statusText: "",
      headers,
      config,
    });
  };
  return chegadas;
}

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: 50 });
  mockWait.mockReset().mockResolvedValue(true);
  showToast.mockReset();
  useToastStore.setState({ showToast });
  useAuthStore.setState({ token: "sessao-a" });
});

afterEach(() => {
  jest.useRealTimers();
  api.defaults.adapter = adapterOriginal;
});

describe("gravação sem garantia: chega uma vez só", () => {
  it("POST que estourou o tempo não é reenviado", async () => {
    const chegadas = falhaUmaVez("timeout");
    await expect(api.post("/wallet/transactions", {})).rejects.toBeInstanceOf(AxiosError);
    expect(chegadas).toHaveLength(1);
  });

  it("POST que recebeu 500 não é reenviado", async () => {
    const chegadas = falhaUmaVez(500);
    await expect(api.post("/wallet/transactions", {})).rejects.toBeInstanceOf(AxiosError);
    expect(chegadas).toHaveLength(1);
    expect(mockWait).not.toHaveBeenCalled();
  });

  it.each(["put", "patch", "delete"] as const)("%s segue a mesma regra", async (metodo) => {
    const chegadas = falhaUmaVez("timeout");
    await expect(api[metodo]("/wishes/1")).rejects.toBeInstanceOf(AxiosError);
    expect(chegadas).toHaveLength(1);
  });

  it("503 do proxy da hospedagem também não reenvia", async () => {
    const chegadas = falhaUmaVez(503, { "x-render-routing": "wake" });
    await expect(api.post("/chat", {})).rejects.toBeInstanceOf(AxiosError);
    expect(chegadas).toHaveLength(1);
  });

  it("espera o servidor acordar e só então pede para conferir", async () => {
    falhaUmaVez("timeout");
    let acordou!: (ok: boolean) => void;
    mockWait.mockReturnValue(new Promise<boolean>((ok) => (acordou = ok)));
    const pedido = api.post("/wallet/transactions", {}).catch((e) => e);
    await jest.advanceTimersByTimeAsync(200);
    expect(mockWait).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();

    acordou(true);
    const erro = await pedido;
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(UNCONFIRMED_WRITE_MESSAGE, "warning");
    // A tela que pediu escreve a mesma frase, e não "tente de novo"
    expect(describeSaveFailure(erro, "Falha ao salvar.")).toBe(UNCONFIRMED_WRITE_MESSAGE);
  });

  it("depois de um 500 a tela também pede para conferir", async () => {
    falhaUmaVez(500);
    const erro = await api.post("/wallet/transactions", {}).catch((e) => e);
    expect(showToast).toHaveBeenCalledWith(UNCONFIRMED_WRITE_MESSAGE, "warning");
    expect(describeSaveFailure(erro, "Falha ao salvar.")).toBe(UNCONFIRMED_WRITE_MESSAGE);
  });

  it("sessão encerrada durante a espera sai sem aviso", async () => {
    const chegadas = falhaUmaVez("timeout");
    mockWait.mockImplementation(async () => {
      useAuthStore.setState({ token: "sessao-b" });
      return true;
    });
    await expect(api.post("/wallet/transactions", {})).rejects.toMatchObject({
      sessionEnded: true,
    });
    expect(chegadas).toHaveLength(1);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe("o que continua sendo repetido", () => {
  it.each<Falha>(["timeout", 500])("GET depois de %s roda duas vezes", async (falha) => {
    const chegadas = falhaUmaVez(falha);
    await expect(api.get("/bank-statements")).resolves.toMatchObject({ status: 200 });
    expect(chegadas).toHaveLength(2);
  });

  it("HEAD roda duas vezes", async () => {
    const chegadas = falhaUmaVez("timeout");
    await api.head("/bank-statements");
    expect(chegadas).toHaveLength(2);
  });

  it.each<Falha>(["timeout", 500])(
    "gravação marcada como segura roda duas vezes depois de %s",
    async (falha) => {
      const chegadas = falhaUmaVez(falha);
      await api.post("/qualquer", {}, { replaySafe: true });
      expect(chegadas).toHaveLength(2);
    },
  );

  it("429 com prazo curto repete até um POST: ele nem foi processado", async () => {
    const chegadas = falhaUmaVez(429, { "retry-after": "1" });
    await api.post("/wallet/transactions", {});
    expect(chegadas).toHaveLength(2);
  });

  it("extrato, compra do mercado e login são os marcados", async () => {
    let chegadas = falhaUmaVez("timeout");
    await uploadBankStatement({ uri: "file:///x.csv", name: "x.csv" } as never);
    expect(chegadas).toHaveLength(2);

    chegadas = falhaUmaVez("timeout");
    await upsertShoppingTrip({ clientId: "c1" } as never);
    expect(chegadas).toHaveLength(2);

    chegadas = falhaUmaVez("timeout");
    await api.post("/auth/login", {});
    expect(chegadas).toHaveLength(2);
  });

  it("o segundo passo do login não: o código só vale uma vez", async () => {
    const chegadas = falhaUmaVez("timeout");
    await expect(api.post("/auth/login/mfa", {})).rejects.toBeInstanceOf(AxiosError);
    expect(chegadas).toHaveLength(1);
  });
});
