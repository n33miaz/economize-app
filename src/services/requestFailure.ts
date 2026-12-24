import axios from "axios";

/**
 * Leitura única de uma falha de requisição.
 *
 * O app tinha a mania de gritar "servidores instáveis" para qualquer erro —
 * inclusive para um 404 de negócio e para um GET que a própria tela já sabia
 * explicar. Este módulo é a régua: o interceptor decide se AVISA, os stores
 * decidem o que ESCREVER no `ErrorState`, e os dois partem da mesma leitura.
 *
 * Ele é puro de propósito — não conhece o cliente HTTP, nem store, nem tela —
 * para ser testável ponta a ponta e para os stores poderem importá-lo sem
 * arrastar o `api.ts` inteiro (que os testes de store dublam por completo).
 */

export type RequestFailureKind =
  /** O navegador sabe que está sem rede (`navigator.onLine === false`). */
  | "offline"
  /** Sem resposta, ou 502/503 do proxy da hospedagem: a API está subindo. */
  | "waking"
  /** 429 — o servidor pediu calma. */
  | "rate-limited"
  /** 401/403 — a sessão acabou. */
  | "unauthorized"
  /** 426 — versão do app vencida; outra frente cuida da tela disso. */
  | "upgrade"
  /** 5xx que não é hibernação: o servidor tropeçou. */
  | "server"
  /** 4xx de negócio: a resposta explica, e quem chamou é que mostra. */
  | "client"
  /**
   * A resposta chegou depois de a sessão que a pediu ter acabado. Não é falha:
   * é uma resposta sem destinatário, e ninguém deve ser avisado dela.
   */
  | "session-ended"
  /** Não é falha HTTP (erro de código, cancelamento): não há o que repetir. */
  | "unknown";

export interface RequestFailure {
  kind: RequestFailureKind;
  /** Frase pronta para a tela, no tom da casa: sem culpar o servidor à toa. */
  message: string;
  /** Repetir o MESMO pedido, sem mudar nada, tem chance de dar certo? */
  retryable: boolean;
  /** Status HTTP; null quando nem houve resposta. */
  status: number | null;
  /** `Retry-After` em segundos, quando o 429 veio com o cabeçalho. */
  retryAfterSeconds: number | null;
}

export const FAILURE_MESSAGES: Record<RequestFailureKind, string> = {
  offline: "Você está offline. Verifique a conexão e tente de novo.",
  waking: "O servidor está acordando. Aguarde alguns segundos e tente de novo.",
  "rate-limited": "Muitas solicitações em pouco tempo. Aguarde alguns segundos.",
  unauthorized: "Sua sessão expirou. Faça login novamente.",
  upgrade: "Atualize o aplicativo para continuar.",
  server: "Não conseguimos concluir agora. Já estamos tentando de novo.",
  client: "Não foi possível concluir a solicitação.",
  // Vazia de propósito: não há o que dizer a ninguém. O toast ignora frase
  // vazia e o `ErrorState` das telas só aparece com frase — é assim que quem
  // trata erro genérico deixa este passar sem saber que ele existe
  "session-ended": "",
  unknown: "Não foi possível concluir.",
};

/**
 * Gravação que ficou sem confirmação. "Tente de novo" aqui seria o conselho
 * errado: a primeira tentativa pode ter chegado, e a segunda gravaria em dobro.
 */
export const UNCONFIRMED_WRITE_MESSAGE =
  "O servidor não confirmou. O registro pode ter sido salvo: confira antes de tentar de novo.";

/**
 * A resposta de uma sessão que já acabou.
 *
 * <p>O interceptor da API rejeita com isto toda resposta (boa ou ruim) de uma
 * requisição que saiu com um token que já não é o atual: quem saiu da conta
 * não pode ter o extrato escrito no store de quem entrou, nem derrubar a
 * sessão nova com um 401 atrasado.
 *
 * <p><b>Por que REJEITA, e não fica pendente para sempre.</b> A primeira
 * versão devolvia uma promessa que nunca resolvia — e travava quem esperava
 * num `finally`: o diálogo de confirmação ficava "ocupado" por cima da tela
 * de login, porque a exclusão confirmada nunca voltava. Toda espera tem de
 * terminar.
 *
 * <p>Tem a cara de um cancelamento do axios (`code` e `__CANCEL__`), para
 * `axios.isCancel()` e qualquer código que já ignora cancelamento tratarem
 * como tal. Classe própria, e não `CanceledError`, porque este módulo é puro
 * e os testes que dublam o axios inteiro não teriam de onde herdar.
 */
export class SessionEndedError extends Error {
  readonly code = "ERR_CANCELED";
  readonly __CANCEL__ = true;
  readonly sessionEnded = true;

  constructor() {
    super("Resposta de uma sessão encerrada");
    this.name = "SessionEndedError";
  }
}

/** Pela marca, e não por `instanceof`: sobrevive a módulo carregado duas vezes. */
export function isSessionEnded(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { sessionEnded?: unknown }).sessionEnded === true
  );
}

// Códigos com que o axios descreve "nem chegou lá": timeout, rede fora,
// conexão recusada ou derrubada. Cancelamento fica FORA — quem cancelou não
// quer que ninguém repita nada em nome dele.
const NO_RESPONSE_CODES = new Set([
  "ECONNABORTED",
  "ERR_NETWORK",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
]);

// Os dois status que o proxy da hospedagem devolve enquanto o container
// hibernado sobe. Só contam como "acordando" com o cabeçalho de roteamento
// junto: um 503 da própria API é tropeço dela, não soneca.
const WAKING_STATUSES = new Set([502, 503]);
const HOSTING_ROUTING_HEADER = "x-render-routing";

function readStatus(error: unknown): number | null {
  const status = (error as { response?: { status?: unknown } } | null)
    ?.response?.status;
  return typeof status === "number" ? status : null;
}

/**
 * Cabeçalho da resposta, tolerando as formas que os adaptadores devolvem:
 * `AxiosHeaders` (com `get`), objeto em minúsculas ou na forma canônica.
 */
export function readResponseHeader(
  error: unknown,
  name: string,
): string | null {
  const headers = (error as { response?: { headers?: unknown } } | null)
    ?.response?.headers as
    | (Record<string, unknown> & { get?: (key: string) => unknown })
    | undefined;
  if (!headers) return null;
  let raw: unknown =
    typeof headers.get === "function" ? headers.get(name) : undefined;
  if (raw === undefined || raw === null) {
    raw = headers[name.toLowerCase()] ?? headers[name];
  }
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  return text.length > 0 ? text : null;
}

/** O `detail` do ProblemDetail: a mensagem boa, quando o servidor a escreveu. */
function readDetail(error: unknown): string | null {
  const data = (
    error as { response?: { data?: { detail?: unknown } } } | null
  )?.response?.data;
  return typeof data?.detail === "string" && data.detail.trim().length > 0
    ? data.detail
    : null;
}

/**
 * Prefixo do `type` dos ProblemDetail que a PRÓPRIA API escreve (o
 * `GlobalExceptionHandler`). É o que separa "frase nossa, em pt-BR, pensada
 * para a pessoa" de qualquer outro corpo de erro.
 */
const OWN_PROBLEM_TYPE_PREFIX = "https://economize.app/erros/";
/**
 * O `type` do 500 genérico e do `ResponseStatusException` 5xx: o `detail`
 * dele é a frase fixa "erro inesperado" ou a reason phrase em inglês
 * ("Service Unavailable") — nada que diga à pessoa o que fazer.
 */
const INTERNAL_ERROR_TYPE = `${OWN_PROBLEM_TYPE_PREFIX}erro-interno`;
/**
 * 503 que a API levantou de propósito (`ServiceUnavailableException`): a
 * leitura de um banco falhou no provedor, ou falta configuração. O `detail`
 * já nomeia o banco e diz quando tentar de novo.
 */
const SERVICE_UNAVAILABLE_TYPE = `${OWN_PROBLEM_TYPE_PREFIX}servico-indisponivel`;

function readProblemType(error: unknown): string | null {
  const type = (error as { response?: { data?: { type?: unknown } } } | null)
    ?.response?.data?.type;
  return typeof type === "string" ? type : null;
}

/**
 * O `detail` de um 5xx, só quando dá para mostrá-lo.
 *
 * <p>Num 4xx o `detail` é sempre a resposta de negócio da API e já era
 * mostrado. Num 5xx não: pode ser a reason phrase em inglês, a frase genérica
 * do 500, ou o corpo de um proxy. A regra é confiar no `type` — o
 * ProblemDetail tem de ser NOSSO (prefixo `economize.app/erros/`) e de uma
 * categoria classificada, não o `erro-interno` de quando algo quebrou sem
 * explicação. Foi assim que o 503 da sincronização ("Não foi possível ler
 * Nubank no provedor agora; nada foi importado") deixou de virar "Não
 * conseguimos concluir agora" e perder o nome do banco.
 */
function readTrustedServerDetail(error: unknown): string | null {
  const type = readProblemType(error);
  if (!type || !type.startsWith(OWN_PROBLEM_TYPE_PREFIX)) return null;
  if (type === INTERNAL_ERROR_TYPE) return null;
  return readDetail(error);
}

function browserIsOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function hadNoResponse(error: unknown): boolean {
  if (readStatus(error) !== null) return false;
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && NO_RESPONSE_CODES.has(code)) return true;
  // Erro do axios sem `response` é rede ou timeout; um `Error` qualquer (bug
  // de parse, promessa rejeitada à mão) não é — e repetir não o consertaria
  return (
    axios.isAxiosError(error) && !error.response && code !== "ERR_CANCELED"
  );
}

/** Métodos que só leem: repetir não muda nada no servidor. */
const READ_METHODS = new Set(["get", "head"]);

/**
 * O pedido pode ser refeito sem ninguém pedir? Leitura sempre; gravação só
 * quando quem chamou garantiu, com `replaySafe`, que a segunda chegada não
 * grava de novo.
 */
export function isReplaySafe(
  config: { method?: string; replaySafe?: boolean } | undefined,
): boolean {
  return (
    READ_METHODS.has((config?.method ?? "get").toLowerCase()) ||
    config?.replaySafe === true
  );
}

/** A frase da falha sem confirmação, conforme o pedido lia ou gravava. */
function unconfirmedMessage(error: unknown, kind: RequestFailureKind): string {
  const config = (
    error as { config?: { method?: string; replaySafe?: boolean } } | null
  )?.config;
  return isReplaySafe(config) ? FAILURE_MESSAGES[kind] : UNCONFIRMED_WRITE_MESSAGE;
}

function readRetryAfterSeconds(error: unknown): number | null {
  const raw = readResponseHeader(error, "Retry-After");
  if (raw === null) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) {
    return seconds >= 0 ? Math.ceil(seconds) : null;
  }
  // A outra forma prevista pelo protocolo é uma data HTTP
  const at = Date.parse(raw);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function failure(
  kind: RequestFailureKind,
  status: number | null,
  retryable: boolean,
  overrides: Partial<Pick<RequestFailure, "message" | "retryAfterSeconds">> = {},
): RequestFailure {
  return {
    kind,
    status,
    retryable,
    message: overrides.message ?? FAILURE_MESSAGES[kind],
    retryAfterSeconds: overrides.retryAfterSeconds ?? null,
  };
}

/**
 * Classifica a falha. Pura: mesma entrada, mesma saída — a única leitura de
 * ambiente é `navigator.onLine`, que é o que distingue "estou sem rede" de
 * "o servidor não respondeu", e só entra quando não houve resposta nenhuma.
 */
export function describeRequestFailure(error: unknown): RequestFailure {
  if (isSessionEnded(error)) return failure("session-ended", null, false);

  const status = readStatus(error);

  if (status === null) {
    if (!hadNoResponse(error)) return failure("unknown", null, false);
    if (browserIsOffline()) return failure("offline", null, true);
    return failure("waking", null, true, {
      message: unconfirmedMessage(error, "waking"),
    });
  }

  if (status === 401 || status === 403) {
    return failure("unauthorized", status, false);
  }
  if (status === 426) return failure("upgrade", status, false);
  if (status === 429) {
    return failure("rate-limited", status, true, {
      retryAfterSeconds: readRetryAfterSeconds(error),
    });
  }
  if (
    WAKING_STATUSES.has(status) &&
    readResponseHeader(error, HOSTING_ROUTING_HEADER) !== null
  ) {
    return failure("waking", status, true, {
      message: unconfirmedMessage(error, "waking"),
    });
  }
  if (status >= 500) {
    const detail = readTrustedServerDetail(error);
    if (detail === null) {
      return failure("server", status, true, {
        message: unconfirmedMessage(error, "server"),
      });
    }
    // O 503 classificado diz "agora não, tente em alguns minutos": repetir
    // em um segundo só refaria o trabalho todo (na sincronização, a leitura
    // de cada banco no provedor, gastando cota) para cair no mesmo lugar
    const retryable = readProblemType(error) !== SERVICE_UNAVAILABLE_TYPE;
    return failure("server", status, retryable, { message: detail });
  }

  return failure("client", status, false, {
    message: readDetail(error) ?? FAILURE_MESSAGES.client,
  });
}

/**
 * Mensagem para o `error` de um store que só LÊ.
 *
 * Falha de leitura não vira toast: a tela mostra um `ErrorState` com "tentar
 * de novo", e a frase precisa dizer o que aconteceu de verdade. Quando a
 * causa é de transporte (offline, servidor acordando, 429), a explicação do
 * domínio ("falha ao carregar extrato") esconderia justamente o que o usuário
 * consegue resolver — esperar, ou olhar o wi-fi. Nos outros casos a frase do
 * domínio é a melhor que existe, e é ela que fica.
 */
export function describeLoadFailure(error: unknown, fallback: string): string {
  const described = describeRequestFailure(error);
  switch (described.kind) {
    case "offline":
    case "waking":
    case "rate-limited":
    case "unauthorized":
      return described.message;
    // Frase vazia: o store de quem ENTROU não ganha um "falha ao carregar"
    // por causa de uma busca de quem saiu
    case "session-ended":
      return "";
    default:
      return fallback;
  }
}

/**
 * Mensagem para o `error` de um store que GRAVA (criar, salvar, remover).
 *
 * O `detail` do servidor diz a causa real — nome duplicado, por exemplo — e
 * vence a frase do domínio. Sem ele, vale a mesma leitura da falha de carga.
 * Vazia para a sessão encerrada: quem grava sai sem escrever nada.
 *
 * <p>Num 5xx o `detail` só vale se for confiável (ver
 * `readTrustedServerDetail`): antes qualquer `detail` passava, e um
 * `ResponseStatusException` chegava à tela como "Service Unavailable".
 */
export function describeSaveFailure(error: unknown, fallback: string): string {
  if (isSessionEnded(error)) return "";
  const status = readStatus(error);
  const detail =
    status !== null && status >= 500
      ? readTrustedServerDetail(error)
      : readDetail(error);
  if (detail !== null) return detail;
  // "Falha ao salvar" depois de um 5xx afirmaria o que ninguém sabe
  const { message } = describeRequestFailure(error);
  return message === UNCONFIRMED_WRITE_MESSAGE
    ? message
    : describeLoadFailure(error, fallback);
}

/** Teto da mensagem no log: o bastante para reconhecer, curto para não vazar. */
const LOG_MESSAGE_MAX = 120;

/**
 * Resumo de uma falha para o console, sem o que não pode sair do aparelho.
 *
 * <p>O erro do axios carrega `config.headers.Authorization` (o Bearer da
 * sessão) e `config.data` (a pergunta feita à IA, o valor digitado). Passar o
 * objeto inteiro ao `console.error` despejava tudo isso no logcat, no console
 * do navegador e em qualquer coletor de log ligado neles. Daqui sai só o que
 * ajuda a diagnosticar: status, código e a mensagem curta.
 */
export function summarizeErrorForLog(error: unknown): string {
  const status = readStatus(error);
  const code = (error as { code?: unknown } | null)?.code;
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const message =
    raw.length > LOG_MESSAGE_MAX ? `${raw.slice(0, LOG_MESSAGE_MAX)}…` : raw;
  const parts = [
    status !== null ? `status=${status}` : null,
    typeof code === "string" ? `code=${code}` : null,
    message ? message : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" ") : "erro sem detalhes";
}
