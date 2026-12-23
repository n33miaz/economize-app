import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Os cabeçalhos de segurança do site, lidos do blueprint que os publica.
 *
 * <p>A sessão da web mora no `localStorage`: um script injetado a levaria. O
 * que impede isso é a política abaixo, e ela só vale enquanto ninguém a
 * afrouxar para "consertar" uma tela. Este teste é essa trava.
 *
 * <p>As páginas de `public/` têm script embutido, liberado pelo HASH. Mudou uma
 * linha do script, mudou o hash: o teste mostra o valor novo a colar no
 * `render.yaml`. Sem ele a página publicada pararia calada.
 */
const RAIZ = join(__dirname, "..", "..");
const PUBLIC = join(RAIZ, "public");
// O navegador normaliza o fim de linha antes de calcular o hash
const ler = (arquivo: string) => readFileSync(arquivo, "utf8").replace(/\r\n/g, "\n");

const regras = [
  ...ler(join(RAIZ, "render.yaml")).matchAll(
    /^ {6}- path: (\S+)\n {8}name: (\S+)\n {8}value: (.+)$/gm,
  ),
].map(([, path, name, value]) => ({ path, name, value: value.replace(/^"|"$/g, "") }));

const cabecalho = (path: string, name: string) =>
  regras.find((r) => r.path === path && r.name === name)?.value ?? "";

function diretivas(politica: string): Record<string, string[]> {
  return Object.fromEntries(
    politica
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter(([nome]) => nome)
      .map(([nome, ...fontes]) => [nome, fontes]),
  );
}

/** O hash de cada script embutido numa página, como a CSP o escreve. */
const hashesDe = (pagina: string) =>
  [...ler(join(PUBLIC, pagina)).matchAll(/<script[^>]*>([^]*?)<\/script[^>]*>/gi)].map(
    ([, corpo]) => `'sha256-${createHash("sha256").update(corpo).digest("base64")}'`,
  );

const doSite = diretivas(cabecalho("/*", "Content-Security-Policy"));
const doBanco = diretivas(
  cabecalho("/conectar-banco.html", "Content-Security-Policy-Report-Only"),
);

describe("cabeçalhos de segurança do site", () => {
  it.each([
    ["Referrer-Policy", "no-referrer"],
    ["X-Frame-Options", "DENY"],
  ])("%s vale para todas as rotas", (nome, valor) => {
    expect(cabecalho("/*", nome)).toBe(valor);
  });

  it("a câmera fica só para o próprio site", () => {
    const valor = cabecalho("/*", "Permissions-Policy");
    expect(valor).toContain("camera=(self)");
    expect(valor).toContain("microphone=()");
    expect(valor).toContain("geolocation=()");
  });

  it("a política do site fecha o que não é usado", () => {
    expect(doSite["default-src"]).toEqual(["'self'"]);
    expect(doSite["object-src"]).toEqual(["'none'"]);
    expect(doSite["base-uri"]).toEqual(["'self'"]);
    expect(doSite["frame-ancestors"]).toEqual(["'none'"]);
  });

  it("a API do build está em connect-src", () => {
    const [, api] = ler(join(RAIZ, "render.yaml")).match(
      /key: EXPO_PUBLIC_API_BASE_URL\n\s+value: (\S+)/,
    )!;
    expect(doSite["connect-src"]).toContain(new URL(api).origin);
  });

  it.each([
    ["do site", doSite],
    ["da página do banco", doBanco],
  ])("script sem unsafe-inline, unsafe-eval ou curinga na política %s", (_nome, politica) => {
    const scripts = politica["script-src"] ?? [];
    expect(scripts).toContain("'self'");
    for (const fonte of scripts) {
      // 'self', um hash, ou um caminho dentro de um host nomeado
      expect(fonte).toMatch(/^('self'|'sha256-[\w+/=]+'|https:\/\/[a-z0-9.-]+\/\S+)$/);
    }
  });

  it("todo script embutido em public/ está liberado pelo hash", () => {
    const paginas = readdirSync(PUBLIC).filter((f) => f.endsWith(".html"));
    const hashes = paginas.flatMap(hashesDe);
    expect(hashes.length).toBeGreaterThan(0);
    expect(doSite["script-src"]).toEqual(expect.arrayContaining(hashes));
    expect(doBanco["script-src"]).toEqual(
      expect.arrayContaining(hashesDe("conectar-banco.html")),
    );
  });

  it("nenhuma página usa manipulador de evento no HTML, que hash não libera", () => {
    for (const f of readdirSync(PUBLIC).filter((n) => n.endsWith(".html"))) {
      expect(ler(join(PUBLIC, f))).not.toMatch(/<[a-z][^>]*\son[a-z]+=/i);
    }
  });

  it("a política do site não bloqueia o que a página do banco declara usar", () => {
    // As duas chegam juntas na mesma página: a mais larga tem de conter a outra
    for (const nome of ["script-src", "frame-src", "connect-src"]) {
      expect(doBanco[nome]?.length).toBeGreaterThan(0);
      expect(doSite[nome]).toEqual(expect.arrayContaining(doBanco[nome]));
    }
  });
});
