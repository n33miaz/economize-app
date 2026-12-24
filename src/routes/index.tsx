import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from "@react-navigation/bottom-tabs";
import {
  createMaterialTopTabNavigator,
  type MaterialTopTabBarProps,
} from "@react-navigation/material-top-tabs";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  useNavigationContainerRef,
  type LinkingOptions,
} from "@react-navigation/native";
import * as ExpoLinking from "expo-linking";
import {
  Platform,
  View,
  TouchableOpacity,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";

import { lightTheme } from "../theme/colors";
import { useTheme, type Theme } from "../theme/ThemeProvider";
import { useBreakpoint, useContentCapStyle } from "../hooks/useBreakpoint";
import { useArquivoRecebido } from "../hooks/useArquivoRecebido";
import { useBankReturn } from "../hooks/useBankReturn";
import AppOpening from "../components/AppOpening";
import OverlayHost from "../components/OverlayHost";
import {
  ilhaCoverage,
  ILHA_ALTURA,
  TabBarHeightContext,
} from "./tabBarHeight";
import { useAuthStore } from "../store/authStore";
import ScreenHeader from "../components/ScreenHeader";
import MarketNewsTicker from "../components/MarketNewsTicker";
import {
  HomeGlyph,
  MarketGlyph,
  WalletGlyph,
} from "../components/icons/TabGlyphs";
import {
  ephemeralTransition,
  fadeTransition,
  modalLikeTransition,
  slideRightTransition,
} from "./transitions";
import SegmentedTopTabBar from "./SegmentedTopTabBar";
import {
  pagerScrollLockStyle,
  restingShiftInterpolator,
} from "./pagerScrollLock";
import TabBarWithIndicator from "./TabBarWithIndicator";
import AnimatedTabIcon from "./AnimatedTabIcon";
import SideRail from "./SideRail";
import {
  railKeyForRoute,
  type RailDestination,
  type RailKey,
} from "./railDestinations";
import {
  APP_ROUTES,
  AUTH_ROUTES,
  FINANCE_TAB_ROUTES,
  MAIN_TAB_ROUTES,
  MARKET_TAB_ROUTES,
} from "./routeNames";

// Telas
import { withScreenBoundary } from "../components/ScreenErrorBoundary";
import LoginScreen from "../screens/auth/Login";
import RegisterScreen from "../screens/auth/Register";
import ForgotPasswordScreen from "../screens/auth/ForgotPassword";
import ResetPasswordScreen from "../screens/auth/ResetPassword";
import ChangePasswordScreen from "../screens/ChangePassword";
import SecurityScreen from "../screens/Security";
import HomeScreen from "../screens/Home";
import AssetCatalogScreen from "../screens/AssetCatalog";
import CurrenciesScreen from "../screens/Currencies";
import IndexesScreen from "../screens/Indexes";
import NewsScreen from "../screens/News";
import WalletScreen from "../screens/Wallet";
import BankIntegrationScreen from "../screens/BankIntegration";
import AiAssistantScreen from "../screens/AiAssistant";
import ProfileScreen from "../screens/Profile";
import AdvancedOptionsScreen from "../screens/AdvancedOptions";
import WatchmenScreen from "../screens/Watchmen";
import SupportScreen from "../screens/Support";
import AiSettingsScreen from "../screens/AiSettings";
import WishesScreen from "../screens/Wishes";
import IncomeSettingsScreen from "../screens/IncomeSettings";
import FamilyScreen from "../screens/Family";
import ReportsScreen from "../screens/Reports";
import AnalyticsScreen from "../screens/Analytics";
import CategoriesScreen from "../screens/Categories";
import CreditCardsScreen from "../screens/CreditCards";
import StatementReviewScreen from "../screens/StatementReview";
import RecurrencesScreen from "../screens/Recurrences";
import RecurrenceFormScreen from "../screens/RecurrenceForm";
import BalanceForecastScreen from "../screens/BalanceForecast";
import PlanScreen from "../screens/Plan";
import InvestmentsScreen from "../screens/Investments";
import ShoppingScreen from "../screens/Shopping";
import ShoppingTripScreen from "../screens/ShoppingTrip";

// Altura da barra inferior sem contar o inset da barra de gestos

// Cada tela entra no navegador dentro do próprio limite de erro: uma exceção
// de renderização vira um aviso com "Tentar de novo" NAQUELA tela, em vez de
// desmontar o app inteiro. Em escopo de módulo de propósito — o navegador
// precisa receber sempre o mesmo componente, ou remonta a tela a cada render.
const Login = withScreenBoundary(LoginScreen);
const Register = withScreenBoundary(RegisterScreen);
const ForgotPassword = withScreenBoundary(ForgotPasswordScreen);
const ResetPassword = withScreenBoundary(ResetPasswordScreen);
const ChangePassword = withScreenBoundary(ChangePasswordScreen);
const Security = withScreenBoundary(SecurityScreen);
const Home = withScreenBoundary(HomeScreen);
const AssetCatalog = withScreenBoundary(AssetCatalogScreen);
const Currencies = withScreenBoundary(CurrenciesScreen);
const Indexes = withScreenBoundary(IndexesScreen);
const News = withScreenBoundary(NewsScreen);
const Wallet = withScreenBoundary(WalletScreen);
const BankIntegration = withScreenBoundary(BankIntegrationScreen);
const AiAssistant = withScreenBoundary(AiAssistantScreen);
const Profile = withScreenBoundary(ProfileScreen);
const AdvancedOptions = withScreenBoundary(AdvancedOptionsScreen);
const Watchmen = withScreenBoundary(WatchmenScreen);
const Support = withScreenBoundary(SupportScreen);
const AiSettings = withScreenBoundary(AiSettingsScreen);
const Wishes = withScreenBoundary(WishesScreen);
const IncomeSettings = withScreenBoundary(IncomeSettingsScreen);
const Family = withScreenBoundary(FamilyScreen);
const Reports = withScreenBoundary(ReportsScreen);
const Analytics = withScreenBoundary(AnalyticsScreen);
const Categories = withScreenBoundary(CategoriesScreen);
const CreditCards = withScreenBoundary(CreditCardsScreen);
const StatementReview = withScreenBoundary(StatementReviewScreen);
const Recurrences = withScreenBoundary(RecurrencesScreen);
const RecurrenceForm = withScreenBoundary(RecurrenceFormScreen);
const BalanceForecast = withScreenBoundary(BalanceForecastScreen);
const Plan = withScreenBoundary(PlanScreen);
const Investments = withScreenBoundary(InvestmentsScreen);
const Shopping = withScreenBoundary(ShoppingScreen);
const ShoppingTrip = withScreenBoundary(ShoppingTripScreen);

const Stack = createNativeStackNavigator();
const BottomTab = createBottomTabNavigator();
const TopTab = createMaterialTopTabNavigator();

// Fora do componente: como arrow inline, cada render do MainTabs entregava
// uma função nova ao navigator e remontava a barra inteira
const renderTabBar = (props: BottomTabBarProps) => (
  <TabBarWithIndicator {...props} />
);
const renderNoTabBar = () => null;

/**
 * As abas de cima, como controle segmentado (escolha 7 do dono em 16/09).
 *
 * <p>Fora do componente pelo mesmo motivo da barra de baixo: como arrow
 * inline, cada render entregaria uma função nova ao navigator e remontaria a
 * régua inteira.
 *
 * <p><b>O aviso que este `tabBar` torna obsoleto, guardado porque custou
 * caro.</b> Enquanto a régua era a da biblioteca, era PROIBIDO pôr
 * `width: "auto"` + `alignSelf: "center"` no `tabBarStyle`: no Android a barra
 * esticava para a altura inteira do navegador, os rótulos ficavam centrados
 * verticalmente no meio da tela, o indicador ia para a borda de baixo e o
 * paginador ficava com altura ZERO — a tela abria em branco. Na web o mesmo
 * estilo se comportava, e foi por isso que o defeito sobreviveu a várias
 * rodadas: quem conferia no navegador via tudo certo. Reproduzido e corrigido
 * no emulador em 15/09/2026.
 *
 * <p>Com um `tabBar` próprio a biblioteca não desenha mais régua nenhuma, e o
 * `tabBarStyle` deixa de existir como superfície de erro. O registro fica para
 * quem algum dia pensar em voltar para a régua da lib.
 */
const renderSegmented = (props: MaterialTopTabBarProps) => (
  <SegmentedTopTabBar {...props} />
);

// Na web, o contêiner das abas de cima (Mercado e Finanças) não pode ser
// rolado pelo navegador (scrollIntoView, foco de teclado): ver o porquê em
// `pagerScrollLock.ts`. Em escopo de módulo para o navegador receber sempre o
// mesmo objeto.
const pinnedPagerStyle = pagerScrollLockStyle();
// Pelo mesmo motivo, o "shift" da barra de baixo não deixa aba invisível
// parada 50 px à direita na web — ver `restingShiftInterpolator`
const bottomTabShift = restingShiftInterpolator();

// Moedas e Índices
function IndicatorsTabs() {
  const reducedMotion = useReducedMotion();
  // A largura de entrada do pager. Sem ela o react-native-tab-view mede a
  // cena DEPOIS do primeiro quadro, e ate a medida chegar a cena tem largura
  // zero: a tela abre em branco com a regua de abas solta no meio, o indicador
  // se coloca sobre um layout que ainda nao existe e cada troca re-mede tudo --
  // o engasgo ao deslizar entre abas. Vendo em 09/09/2026 nas telas
  // Investimentos, Extrato e Indices.
  const { width: larguraDaJanela } = useWindowDimensions();
  // O mesmo teto do miolo das telas de pilha: sem ele, num monitor largo o
  // título e a régua de abas correm até a borda enquanto as listas abaixo
  // param em 1180 — dois eixos diferentes na mesma tela
  const capStyle = useContentCapStyle();
  return (
    <View className="flex-1 bg-background" style={capStyle}>
      <ScreenHeader title="Mercado" subtitle="Moedas e Índices Globais" />
      {/* EC-102: manchetes do momento antes das abas — contexto do mercado
          que o usuário veio olhar, sem roubar espaço das listas */}
      <MarketNewsTicker />
      <TopTab.Navigator
        initialLayout={{ width: larguraDaJanela }}
        tabBar={renderSegmented}
        style={pinnedPagerStyle}
        screenOptions={{
          // Deslizar entre Moedas e Índices é parte da navegação: o gesto
          // fica explícito e a troca por toque no rótulo anima o deslize —
          // salvo quando o sistema pede menos movimento (troca seca)
          swipeEnabled: true,
          animationEnabled: !reducedMotion,
        }}
      >
        <TopTab.Screen name={MARKET_TAB_ROUTES.moedas} component={Currencies} />
        <TopTab.Screen name={MARKET_TAB_ROUTES.indices} component={Indexes} />
        {/* EC-099: por último de propósito. Moedas e Índices são o que o
            usuário abre todo dia; o catálogo inteiro é para quando ele está
            procurando algo específico */}
        <TopTab.Screen
          name={MARKET_TAB_ROUTES.catalogo}
          component={AssetCatalog}
        />
      </TopTab.Navigator>
    </View>
  );
}

// Carteira e Extrato (Open Finance)
function FinanceTabs() {
  const reducedMotion = useReducedMotion();
  // Mesma largura de entrada do bloco de Mercado -- ver a explicacao la
  const { width: larguraDaJanela } = useWindowDimensions();
  // Mesmo teto do bloco de Mercado — ver comentário lá
  const capStyle = useContentCapStyle();
  return (
    <View className="flex-1 bg-background" style={capStyle}>
      <ScreenHeader title="Finanças" subtitle="Gestão de Patrimônio" />
      <TopTab.Navigator
        initialLayout={{ width: larguraDaJanela }}
        tabBar={renderSegmented}
        style={pinnedPagerStyle}
        screenOptions={{
          // Mesmo gate do bloco de Mercado: com "reduzir movimento" ativo a
          // troca de aba é seca em todo o app
          swipeEnabled: true,
          animationEnabled: !reducedMotion,
        }}
      >
        <TopTab.Screen name={FINANCE_TAB_ROUTES.carteira} component={Wallet} />
        <TopTab.Screen name={FINANCE_TAB_ROUTES.extrato} component={BankIntegration} />
        {/* EC-097: o que se repete é a terceira leitura do mesmo dinheiro —
            Carteira responde "o que eu tenho", Extrato "o que aconteceu" e
            Recorrências "o que vai acontecer de novo". Os nomes das duas
            primeiras são contrato de navigate() e ficam intactos. */}
        <TopTab.Screen name={FINANCE_TAB_ROUTES.recorrencias} component={Recurrences} />
        {/* EC-15x: a quarta leitura — "o que está rendendo". Por último porque
            é a que menos muda de um dia para o outro; quem vem todo dia vem
            pelo Extrato */}
        <TopTab.Screen name={FINANCE_TAB_ROUTES.investimentos} component={Investments} />
      </TopTab.Navigator>
    </View>
  );
}

// --- NAVEGAÇÃO PRINCIPAL (BOTTOM TABS) ---
function MainTabs() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // No desktop a navegação sai do rodapé e vira trilho lateral (montado na
  // raiz, ao lado do stack): é o que separa "site espremido no meio da tela"
  // de layout de computador. Aqui basta calar a barra — as duas nunca
  // aparecem juntas.
  const { isWide } = useBreakpoint();
  // Mesmo gate das abas superiores: com "reduzir movimento" a troca de aba é
  // seca, em vez de deslizar e esmaecer
  const reducedMotion = useReducedMotion();

  return (
    // A altura da barra viaja por contexto para quem desenha por cima dela —
    // hoje o botão do assistente e as listas que reservam rodapé. No desktop
    // quem navega é o trilho lateral e não há barra: o valor é `undefined`,
    // que é a resposta honesta. Ver `routes/tabBarHeight.ts`.
    <TabBarHeightContext.Provider
      // O inset é o MESMO que a ilha usa para se posicionar, em qualquer
      // plataforma: quem reserva rodapé por este número não pode ficar atrás
      // de onde a barra de fato está (Android de borda a borda tem inset)
      value={isWide ? undefined : ilhaCoverage(insets.bottom)}
    >
    <BottomTab.Navigator
      initialRouteName={MAIN_TAB_ROUTES.principal}
      // Voltar (Android) leva à Home; o default "firstRoute" cairia em Finanças
      backBehavior="initialRoute"
      // No celular a barra padrão ganha um wrap com o indicador deslizante na
      // borda superior; no desktop quem navega é o trilho lateral, então a
      // barra não renderiza nada em vez de virar uma segunda navegação
      tabBar={isWide ? renderNoTabBar : renderTabBar}
      screenOptions={{
        // "shift" desliza + esmaece na troca de tab — mesma família de movimento
        // da entrada do assistente, no lugar do corte seco do fade
        animation: reducedMotion ? "none" : "shift",
        sceneStyleInterpolator: bottomTabShift,
        // Na web o React Navigation renderiza cada aba como <a href="/Main/...">
        // e o botão dele chama preventDefault no clique. Trocar por um
        // TouchableOpacity cru tirava esse preventDefault: o navegador seguia o
        // link, recarregava a página e o app voltava para a Home — as abas
        // Indicadores e Finanças ficavam inalcançáveis. O botão customizado
        // existe só para matar o feedback de opacidade, que não vale isso.
        tabBarButton:
          Platform.OS === "web"
            ? undefined
            : (props) => <TouchableOpacity {...(props as any)} activeOpacity={1} />,
        headerShown: false,
        tabBarActiveTintColor: t.accent.neon,
        tabBarInactiveTintColor: t.text.tertiary,
        // Quando o trilho assume, a barra não renderiza nada — todo o estilo
        // abaixo é do celular. A versão anterior desta tela mandava a MESMA
        // barra para a esquerda no desktop; virava uma segunda navegação, de
        // três destinos, encostada no trilho de doze.
        // A ILHA mora no `TabBarWithIndicator`: é lá que ficam posição, raio,
        // fundo e sombra. Aqui a barra interna é só o conteúdo dela, e precisa
        // ser TRANSPARENTE — fundo opaco cobriria a pílula que marca a aba
        // ativa, desenhada atrás dos ícones.
        tabBarStyle: {
          backgroundColor: "transparent",
          height: ILHA_ALTURA,
          // o inset da borda do aparelho já é pago pelo `bottom` da ilha
          paddingBottom: 6,
          paddingTop: 6,
          borderTopWidth: 0,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarLabelStyle: {
          fontFamily: "Roboto_700Bold",
          fontSize: 11,
          marginTop: 4,
          // Sem isto o rótulo é espremido pelo item (10 px de altura para
          // uma fonte de 11) e a caixa de uma linha corta os descendentes:
          // a cedilha de "Finanças" sumia e a aba lia "Financas"
          lineHeight: 14,
          flexShrink: 0,
        },
      }}
    >
      {/* Os `name` são contrato de navegação (várias telas fazem navigate()
          por eles); o que o usuário vê muda só pelo `title` */}
      <BottomTab.Screen
        name={MAIN_TAB_ROUTES.financas}
        component={FinanceTabs}
        options={{
          title: "Finanças",
          // Glifos próprios (não lucide): o preenchimento que sobe na seleção
          // precisa de uma silhueta cheia desenhada para isso — ver TabGlyphs
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon Glyph={WalletGlyph} focused={focused} size={26} />
          ),
        }}
      />
      <BottomTab.Screen
        name={MAIN_TAB_ROUTES.principal}
        component={Home}
        options={{
          title: "Início",
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon Glyph={HomeGlyph} focused={focused} size={28} />
          ),
        }}
      />
      <BottomTab.Screen
        name={MAIN_TAB_ROUTES.indicadores}
        component={IndicatorsTabs}
        options={{
          title: "Mercado",
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon Glyph={MarketGlyph} focused={focused} size={26} />
          ),
        }}
      />
    </BottomTab.Navigator>
    </TabBarHeightContext.Provider>
  );
}

// --- ROTAS DE AUTENTICAÇÃO ---
function AuthRoutes() {
  return (
    // O fade fica só no Login, que é a raiz: ele não desliza de lugar nenhum.
    // Cadastro, "esqueci minha senha" e a redefinição são passos PARA A FRENTE
    // e deslizam como o resto do app — trocar de tela por fade, num fluxo que
    // tem ida e volta, lê como corte seco e apaga a noção de onde se está.
    // Pedido do dono em 15/09/2026: "transição mais suavizada entre as
    // telas/abas do login e para todo o sistema".
    <Stack.Navigator screenOptions={{ headerShown: false, ...fadeTransition }}>
      <Stack.Screen name={AUTH_ROUTES.login} component={Login} />
      <Stack.Screen
        name={AUTH_ROUTES.register}
        component={Register}
        options={slideRightTransition}
      />
      <Stack.Screen
        name={AUTH_ROUTES.forgotPassword}
        component={ForgotPassword}
        options={slideRightTransition}
      />
      <Stack.Screen
        name={AUTH_ROUTES.resetPassword}
        component={ResetPassword}
        options={slideRightTransition}
      />
    </Stack.Navigator>
  );
}

// Paths nomeados só para o stack de auth: o e-mail de redefinição aponta para
// /reset-password?token=... e precisa cair direto na tela certa na web (o
// token de query string vira param da rota). As rotas autenticadas ficam de
// fora de propósito — um path sem match cai na rota inicial do navegador
// ativo, preservando o comportamento atual do app.
// Nomes de rota livres com params opcionais: o app nunca declarou o
// `ReactNavigation.RootParamList` global, e o container precisa da MESMA lista
// no `linking` e na ref — senão o TypeScript infere `{}` por um lado e o mapa
// de paths por outro, e os dois deixam de conversar.
type AppParamList = Record<string, object | undefined>;

const linking: LinkingOptions<AppParamList> = {
  prefixes: [ExpoLinking.createURL("/")],
  config: {
    screens: {
      [AUTH_ROUTES.login]: "login",
      [AUTH_ROUTES.register]: "register",
      [AUTH_ROUTES.forgotPassword]: "forgot-password",
      [AUTH_ROUTES.resetPassword]: "reset-password",
    },
  },
};

// Tema do container alinhado aos tokens: evita flashes brancos nas transições
// e pinta o fundo atrás dos cantos arredondados da tab bar. Vira função porque
// o tema muda em runtime — como constante de módulo o navegador ficava escuro
// por baixo das telas claras.
function buildNavigationTheme(t: Theme) {
  const base = t === lightTheme ? DefaultTheme : DarkTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: t.accent.neon,
      background: t.background.base,
      card: t.background.surface,
      text: t.text.primary,
      border: t.border.default,
      notification: t.accent.neon,
    },
  };
}

// Pilha autenticada isolada num componente: a raiz agora monta trilho e
// miolo lado a lado, e deixar as 14 telas inline lá dentro empurrava tudo
// para a direita sem ganhar nada em clareza.
function AppStack() {
  return (
    <Stack.Navigator
      screenOptions={{ headerShown: false, ...slideRightTransition }}
    >
      <Stack.Screen name={APP_ROUTES.main} component={MainTabs} />
      <Stack.Screen
        name={APP_ROUTES.noticias}
        component={News}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.assistente}
        component={AiAssistant}
        options={modalLikeTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.perfil}
        component={Profile}
        options={ephemeralTransition}
      />
      {/* EC-104: "Settings" e "Conta" foram absorvidas pelo hub Profile;
          o que restou de avançado vive nesta rota */}
      <Stack.Screen
        name={APP_ROUTES.avancado}
        component={AdvancedOptions}
        options={ephemeralTransition}
      />
      {/* EC-107: chave própria de IA. Fica fora do trilho lateral de propósito
          — é ajuste de conta, não destino de navegação do dia a dia */}
      <Stack.Screen
        name={APP_ROUTES.opcoesIa}
        component={AiSettings}
        options={ephemeralTransition}
      />
      {/* Gratuito × Plus: ajuste de conta, aberto pelo Perfil e pela oferta do
          Plus. Fora do trilho como as Opções de IA — ninguém "volta ao plano" */}
      <Stack.Screen
        name={APP_ROUTES.plano}
        component={Plan}
        options={ephemeralTransition}
      />
      {/* EC-140/141: o desejo medido em horas de vida, e a renda/jornada que
          dão o valor da hora. São duas telas porque uma é o objetivo e a outra
          é o cadastro que o alimenta — mas a segunda só é alcançada pela
          primeira, quando falta o dado */}
      <Stack.Screen
        name={APP_ROUTES.desejos}
        component={Wishes}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.renda}
        component={IncomeSettings}
        options={ephemeralTransition}
      />
      {/* EC-150: a casa — quem mora comigo e o que cada um mostra. Aberta
          pelo Perfil no celular e pelo trilho no desktop */}
      <Stack.Screen
        name={APP_ROUTES.familia}
        component={Family}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.relatorios}
        component={Reports}
        options={ephemeralTransition}
      />
      {/* O carrinho de compras: a lista das idas ao mercado e a tela de uma
          ida. Pilha como as irmãs — a segunda é aberta pela primeira (ou
          pela linha "Compra em andamento" da Home) com o clientId nos params */}
      <Stack.Screen
        name={APP_ROUTES.compras}
        component={Shopping}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.compra}
        component={ShoppingTrip}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.analise}
        component={Analytics}
        options={ephemeralTransition}
      />
      {/* EC-113: as faturas são um aprofundamento do Extrato, do mesmo jeito
          que Análise — pilha, com o cartão vindo por parâmetro quando o
          usuário chega pelo filtro de origem */}
      <Stack.Screen
        name={APP_ROUTES.cartoes}
        component={CreditCards}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.categorias}
        component={Categories}
        options={ephemeralTransition}
      />
      {/* EC-097: a projeção é um aprofundamento da aba Recorrências, do
          mesmo jeito que Análise aprofunda o Extrato — pilha, não aba */}
      <Stack.Screen
        name={APP_ROUTES.previsao}
        component={BalanceForecast}
        options={ephemeralTransition}
      />
      {/* Formulário entra de baixo (é uma tarefa, não um destino) e é tela
          de pilha porque o seletor de categoria já é um Modal próprio */}
      <Stack.Screen
        name={APP_ROUTES.agendamento}
        component={RecurrenceForm}
        options={modalLikeTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.revisao}
        component={StatementReview}
        options={modalLikeTransition}
      />
      {/* EC-202: quem trabalha no extrato e o que mexeu. Aberta pelas Opções
          avançadas, ao lado do gatilho manual da mesma faxina */}
      <Stack.Screen
        name={APP_ROUTES.vigias}
        component={Watchmen}
        options={ephemeralTransition}
      />
      {/* EC-209: o chamado que sobrevive a fechar o app */}
      <Stack.Screen
        name={APP_ROUTES.suporte}
        component={Support}
        options={ephemeralTransition}
      />
      <Stack.Screen
        name={APP_ROUTES.alterarSenha}
        component={ChangePassword}
        options={ephemeralTransition}
      />
      {/* Verificação em duas etapas: ajuste de conta, aberto pelo Perfil —
          não é destino do trilho, do mesmo jeito que Alterar senha */}
      <Stack.Screen
        name={APP_ROUTES.seguranca}
        component={Security}
        options={ephemeralTransition}
      />
    </Stack.Navigator>
  );
}

// --- ROOT NAVIGATOR ---
export default function Routes() {
  const t = useTheme();
  const token = useAuthStore((state) => state.token);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  const navigationTheme = React.useMemo(() => buildNavigationTheme(t), [t]);
  // A decisão trilho × barra é do breakpoint, nunca do Platform.OS: um tablet
  // Android deitado ganha o mesmo trilho que o navegador de mesa
  const { isWide } = useBreakpoint();
  const navigationRef = useNavigationContainerRef<AppParamList>();
  // Guarda a CHAVE do trilho, não o nome da rota: telas de tarefa (revisar,
  // agendar, trocar senha) não têm destino próprio e precisam do item que
  // estava aceso antes delas — é o que mantém a pílula em "Início" quando a
  // revisão foi aberta pelo card da Home
  const [activeKey, setActiveKey] = React.useState<RailKey | undefined>();

  // "Abrir com › Economize!": o arquivo que o Android entrega fica parqueado
  // até haver sessão, e então a pessoa chega no Extrato com ele já entrando
  useArquivoRecebido(navigationRef, Boolean(token));

  // A volta da conexão bancária cai na raiz, com a aba de Extrato ainda por
  // montar: quem a lê é a raiz
  const [navigationReady, setNavigationReady] = React.useState(false);
  useBankReturn(navigationRef, navigationReady);

  // O trilho vive FORA do navigator (é layout, não navegação), então não tem
  // como ler a rota por hook — quem responde é o container, a cada troca
  const syncActiveRoute = React.useCallback(() => {
    const routeName = navigationRef.getCurrentRoute()?.name;
    setActiveKey((previous) => railKeyForRoute(routeName, previous));
  }, [navigationRef]);

  const handleReady = React.useCallback(() => {
    setNavigationReady(true);
    syncActiveRoute();
  }, [syncActiveRoute]);

  const handleRailNavigate = React.useCallback(
    (destination: RailDestination) => {
      // Aba do container de baixo exige navegação aninhada; tela de pilha vai
      // direto. Os nomes vêm do mapa de destinos e são os MESMOS que todo
      // navigate() já espalhado pelas telas usa.
      if (destination.inMainTabs) {
        // Aba de segundo nível (Investimentos, dentro de Finanças): o
        // navegador de baixo não conhece o nome dela, e o React Navigation 7
        // não repassa um NAVIGATE não tratado aos netos — então o pedido vai
        // para a aba-mãe com a filha nos params, que é a gramática aninhada
        navigationRef.navigate(
          "Main",
          destination.parentTab
            ? {
                screen: destination.parentTab,
                params: { screen: destination.route },
              }
            : { screen: destination.route },
        );
        return;
      }
      // Alargado para `string` de propósito: com a rota tipada como a união
      // de TODAS as folhas, o `navigate` pede ao compilador que case a união
      // contra uma assinatura por rota — e o TypeScript desiste dessa
      // discriminação acima de 25 membros (a Família foi a 26ª). O `ParamList`
      // do container é `Record<string, …>`, então `string` é o que ele aceita;
      // a checagem de que `route` é uma `LeafRouteName` continua no mapa do
      // trilho, que é onde ela sempre esteve
      const route: string = destination.route;
      navigationRef.navigate(route);
    },
    [navigationRef],
  );

  // Sem esperar a hidratação, o token persistido ainda não existe e o
  // cold start piscava a tela de Login antes de cair na Home
  if (!hasHydrated) {
    return (
      <View className="flex-1" style={{ backgroundColor: t.background.base }} />
    );
  }

  // Login e cadastro nunca ganham trilho: sem sessão não há destino para onde
  // ir, e a tela de auth é uma coluna centrada de propósito
  const showRail = Boolean(token) && isWide;

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navigationTheme}
      linking={linking}
      onReady={handleReady}
      onStateChange={syncActiveRoute}
    >
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          backgroundColor: t.background.base,
        }}
      >
        {showRail && (
          <SideRail activeKey={activeKey} onNavigate={handleRailNavigate} />
        )}
        {/* O miolo é quem estica: o trilho tem largura fixa e não encolhe */}
        <View style={{ flex: 1 }}>
          {/* A abertura cobre a pilha AUTENTICADA, e só ela: a tela de
              Login tem a própria (ali o pote é parte do formulário). Fica
              dentro do miolo para o trilho lateral não ser encoberto */}
          {token ? (
            <AppOpening>
              <AppStack />
            </AppOpening>
          ) : (
            <AuthRoutes />
          )}
        </View>
        {/* As folhas do app moram AQUI: dentro do contexto de navegação e
            depois do navegador, que é o que as põe acima da barra de abas.
            O porquê (o Modal do Android sem toque na nova arquitetura) está
            em store/overlayStore.ts */}
        <OverlayHost />
      </View>
    </NavigationContainer>
  );
}
