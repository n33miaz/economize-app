<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <img width="100%" alt="Economize!: entenda para onde foi o dinheiro" src=".github/assets/banner-light.svg">
</picture>

[![CI](https://github.com/n33miaz/economize-app/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/n33miaz/economize-app/actions/workflows/ci.yml?query=branch%3Adevelop)
[![Versão](https://img.shields.io/github/v/release/n33miaz/economize-app?label=vers%C3%A3o&color=8A6410)](https://github.com/n33miaz/economize-app/releases/latest)
![Expo SDK 52](https://img.shields.io/badge/Expo%20SDK-52-8A6410)

[Abrir no navegador](https://economize-web.onrender.com) · [Baixar o APK](https://github.com/n33miaz/economize-app/releases/latest) · [API](https://github.com/n33miaz/economize-api) · [Como rodar](#como-rodar)

</div>

**O Economize! é um aplicativo de finanças pessoais para quem quer importar o extrato do banco e entender para onde foi o
dinheiro.** A mesma base em React Native e Expo gera o app Android e o site.

**Estado:** em uso e em desenvolvimento ativo. No iPhone, abra o site no Safari e use "Adicionar à Tela de Início".

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/demo-dark.svg">
  <img width="800" alt="Resumo do mês ao lado de três transações, confirmadas uma a uma na revisão de categorias" src=".github/assets/demo-light.svg">
</picture>

<sub>Desenho da revisão de categorias, com valores fictícios.</sub>

</div>

## Telas

<table>
  <tr>
    <td align="center" width="33%"><img src=".github/assets/tela-inicio.webp" width="240" alt="Início com o resumo do mês"><br><b>Início</b></td>
    <td align="center" width="33%"><img src=".github/assets/tela-extrato.webp" width="240" alt="Extrato com itens para revisar"><br><b>Extrato</b></td>
    <td align="center" width="33%"><img src=".github/assets/tela-investimentos.webp" width="240" alt="Investimentos em reais e em dólar"><br><b>Investimentos</b></td>
  </tr>
</table>

<sub>Capturas do teste de ponta a ponta de novembro de 2026, com conta e valores fictícios.</sub>

## O que ele faz

| Área | O que faz |
|---|---|
| **Extrato** | Importa CSV, OFX, PDF, XLSX e TXT ou lê as contas por Open Finance, e separa o que precisa de revisão |
| **Análise** | Gastos por mês ou pelo seu ciclo de fatura, com teto por categoria e aviso antes de estourar |
| **Início** | O mês em calendário, a semana e os compromissos dos próximos meses |
| **Cartões** | Faturas fechadas e em aberto, parcelas e reserva para a fatura |
| **Recorrências** | Assinaturas e contas que se repetem, com o total por ano |
| **Vigias** | Mostram o que a faxina automática mudou no extrato e deixam desfazer |
| **Casa** | Duas pessoas leem juntas sem misturar os extratos |
| **Compras** | Carrinho de mercado com foto de preço e leitura do QR code da nota fiscal |
| **Assistente** | Responde com os mesmos números que as telas mostram |
| **Mercado** | Cotações, índices e notícias |

## Arquitetura

```mermaid
flowchart LR
    base["Base única<br/>React Native e Expo"] --> android["App Android"]
    base --> web["Site"]
    android -->|HTTPS| api["Economize! API"]
    web -->|HTTPS| api
    api --> db[("PostgreSQL")]
```

- **Nenhum total é calculado no app:** a soma vem sempre da [API](https://github.com/n33miaz/economize-api).
- **Estilo por tokens tipados** (`src/theme/ds.ts` e NativeWind), com testes que conferem tipografia, cor de ação e
  espaçamento.
- **Tema escuro por padrão, claro por escolha,** com os mesmos tokens.
- **Estado em Zustand,** um store por assunto; os dados da pessoa são limpos ao sair.

| Pasta | Conteúdo |
|---|---|
| `src/screens`, `src/components` | Telas e peças reutilizáveis |
| `src/routes` | Navegação |
| `src/services`, `src/store` | Cliente HTTP, tipos do contrato e estado |
| `src/theme`, `src/utils` | Tokens e regras puras |
| `e2e` | Teste de ponta a ponta |

## Como rodar

Você precisa do Node.js 20, a versão usada no CI, e de um emulador ou aparelho. Para só ver no navegador, basta o Node.js.

```bash
git clone https://github.com/n33miaz/economize-app.git
cd economize-app
npm ci
cp .env.example .env
npx expo start --web
```

O `.env.example` aponta para uma API local em `http://localhost:8080`; veja
[como subir a API](https://github.com/n33miaz/economize-api#como-rodar). Para o app Android, use `npm run android`.

## Configuração

| Variável | Padrão sem ela | Para que serve |
|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | Em desenvolvimento, o endereço do Metro; no build, a API publicada | URL da API, com `/api/v1` |
| `EXPO_PUBLIC_WEB_BASE_URL` | O site publicado | Página de conexão com o banco |

Num aparelho físico, troque `localhost` pelo IP do computador na rede.

> [!WARNING]
> Toda variável `EXPO_PUBLIC_*` é lida no build e fica visível no pacote. Nunca coloque um segredo nela.

## Testes

```bash
npx tsc --noEmit
npm run lint
npm test -- --coverage
npm run build:web
```

Os quatro rodam no CI, que exige cobertura mínima. O último gera o site em `dist/` com o mesmo comando da publicação, e
o pull request que quebra o site fica vermelho. O teste de ponta a ponta (`e2e/run.sh`) precisa de Docker, JDK 17 e do
repositório da API ao lado, e roda por pedido.

## Contribuir e segurança

O fluxo de branches está em [CONTRIBUTING.md](CONTRIBUTING.md). Para relatar uma vulnerabilidade, siga a
[política de segurança](SECURITY.md). Não abra issue pública.

---

Projeto acadêmico e de portfólio de [Neemias Cormino Manso](https://www.linkedin.com/in/neemiasmanso/). O repositório ainda
não tem um arquivo de licença.
