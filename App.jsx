import React from "react";
import { View, StatusBar, LogBox, Animated } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
// One file per weight: the package root re-exports all 14 weights/italics
// (~1.3 MB of .ttf in the bundle) and Metro cannot tree-shake it.
// Our own copies: the originals join "fi" into one glyph without the dot (see scripts/build-fonts.py).
import PlusJakartaSans_400Regular from "./assets/fonts/PlusJakartaSans_400Regular.ttf";
import PlusJakartaSans_500Medium from "./assets/fonts/PlusJakartaSans_500Medium.ttf";
import PlusJakartaSans_600SemiBold from "./assets/fonts/PlusJakartaSans_600SemiBold.ttf";
import PlusJakartaSans_700Bold from "./assets/fonts/PlusJakartaSans_700Bold.ttf";
import PlusJakartaSans_800ExtraBold from "./assets/fonts/PlusJakartaSans_800ExtraBold.ttf";
import { installGlobalFont } from "./src/utils/globalFont";
import { AppProviders } from "./src/context/AppProviders";
import { ModalProvider, useModalState } from "./src/context/ModalContext";
import { useModalPresence } from "./src/utils/bottomSheet";
import { ThemeProvider, useTheme } from "./src/context/ThemeContext";
import ErrorBoundary from "./src/components/ErrorBoundary";
import BottomNav from "./src/components/BottomNav";
import AddIngredientModal from "./src/components/AddIngredientModal";
import ProSubscriptionModal from "./src/components/ProSubscriptionModal";
import RecipeDetailModal from "./src/components/RecipeDetailModal";
import ScanHistoryModal from "./src/components/ScanHistoryModal";
import MealPlannerModal from "./src/components/MealPlannerModal";
import HelpFeedbackModal from "./src/components/HelpFeedbackModal";
import AiConsentSheet from "./src/components/AiConsentSheet";
import { useAiConsent } from "./src/context/AiConsentContext";
import { useFeedbackOutbox } from "./src/hooks/useFeedbackOutbox";
import Toast from "./src/components/Toast";
import ScannerScreen from "./src/screens/ScannerScreen";
import PantryTab from "./src/components/PantryTab";
import SavedScreen from "./src/screens/SavedScreen";
import ProfileScreen from "./src/screens/ProfileScreen";
import SettingsScreen from "./src/screens/SettingsScreen";
import OnboardingScreen from "./src/screens/OnboardingScreen";
import { useLanguage } from "./src/context/LanguageContext";
import { useNavigation } from "./src/context/NavigationContext";
import { useOnboarding } from "./src/context/OnboardingContext";
import { APPLE } from "./src/theme/palette";

// Runs once, before the first Text renders — see globalFont.js for why this
// has to patch the JSX runtime rather than Text.render or createElement.
installGlobalFont();

try {
  LogBox.ignoreLogs([
    "Failed to load",
    "Image",
    "Network request failed",
    "Possible Unhandled Promise Rejection",
    "Unable to download",
  ]);
} catch {
  // LogBox may be unavailable in some builds — ignore.
}

function MainContent() {
  // Hooks must stay unconditional — never wrap context hooks in try/catch.
  const { activeTab } = useNavigation();

  switch (activeTab) {
    case "pantry":
      return <PantryTab />;
    case "saved":
      return <SavedScreen />;
    case "profile":
      return <ProfileScreen />;
    case "settings":
      return <SettingsScreen />;
    default:
      return <ScannerScreen />;
  }
}

/**
 * Overlay host — sits beside the tab shell (does not remount MainContent).
 * Mount at most one native Modal tree at a time to avoid iOS multi-Modal crashes.
 *
 * Each flag is gated through useModalPresence's `present` rather than the
 * raw boolean, so a modal stays mounted for EXIT_DURATION_MS after closing
 * instead of being torn down the instant it closes — otherwise its own
 * exit animation (backdrop fade, sheet slide-down) never gets a chance to
 * play at all, since React destroys it before a single frame can render.
 */
function OverlayHost() {
  const {
    addIngredientOpen,
    proModalOpen,
    selectedRecipe,
    scanHistoryOpen,
    mealPlannerOpen,
    helpModalOpen,
  } = useModalState();

  const { present: addIngredientPresent } = useModalPresence(addIngredientOpen);
  const { present: proPresent } = useModalPresence(proModalOpen);
  const { present: recipePresent } = useModalPresence(!!selectedRecipe);
  const { present: scanHistoryPresent } = useModalPresence(scanHistoryOpen);
  const { present: mealPlannerPresent } = useModalPresence(mealPlannerOpen);
  const { present: helpPresent } = useModalPresence(helpModalOpen);
  const { consentSheetOpen } = useAiConsent();
  const { present: consentPresent } = useModalPresence(consentSheetOpen);

  return (
    <ErrorBoundary>
      {addIngredientPresent ? <AddIngredientModal /> : null}
      {proPresent ? <ProSubscriptionModal /> : null}
      {recipePresent ? (
        <ErrorBoundary>
          <RecipeDetailModal />
        </ErrorBoundary>
      ) : null}
      {scanHistoryPresent ? <ScanHistoryModal /> : null}
      {mealPlannerPresent ? <MealPlannerModal /> : null}
      {helpPresent ? <HelpFeedbackModal /> : null}
      {consentPresent ? <AiConsentSheet /> : null}
    </ErrorBoundary>
  );
}

function AppShell() {
  const { colors, isDark } = useTheme();
  useFeedbackOutbox();

  return (
    <>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: colors.bg }}
        // "top" added here — the CookSnap wordmark used to be a permanently
        // pinned bar above everything and handled clearing the notch/status
        // bar itself (StatusBar is translucent, so something has to). It
        // now renders inline as the first item inside each tab's own
        // scrollable content instead (see Header.jsx), so this SafeAreaView
        // is what clears the notch for the app shell as a whole.
        edges={["left", "right", "top"]}
      >
        <StatusBar
          barStyle={isDark ? "light-content" : "dark-content"}
          backgroundColor="transparent"
          translucent
        />
        <Toast />
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          <ErrorBoundary>
            <MainContent />
          </ErrorBoundary>
        </View>
        <ErrorBoundary>
          <BottomNav />
        </ErrorBoundary>
      </SafeAreaView>
      <OverlayHost />
    </>
  );
}

/**
 * Decides between the first-launch onboarding screens and the real app
 * shell. Nothing renders until `onboardingHydrated` — the AsyncStorage
 * read that decides which one to show — resolves, so an existing user
 * never sees onboarding flash on screen while that read is in flight.
 *
 * The PRO intro step that used to sit here (right after language/units,
 * before `completeOnboarding()`) was removed per direct product decision:
 * confirmed real feedback was that pitching a subscription before the user
 * has done anything at all in the app — no scan, no recipe, zero context
 * for why "unlimited scans" would matter to them — felt pushed too soon.
 * The app already has a better mechanism for this: ProSubscriptionModal
 * shows contextually, at the moment a free user actually hits their daily
 * scan/generation limit or taps a PRO-locked feature, which is both less
 * intrusive and higher-intent than an abstract pitch during onboarding.
 */
function RootGate() {
  const { onboardingComplete, onboardingHydrated, completeOnboarding } = useOnboarding();
  const { recipeLanguageHydrated } = useLanguage();
  const { colors } = useTheme();
  const fadeAnim = React.useRef(new Animated.Value(1)).current;

  const crossfadeTo = (advance) => {
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    }).start(() => {
      advance();
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }).start();
    });
  };

  if (!onboardingHydrated) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  let screen;
  if (!onboardingComplete) {
    screen = (
      <OnboardingScreen onContinue={() => crossfadeTo(completeOnboarding)} />
    );
  } else if (!recipeLanguageHydrated) {
    // Confirmed real failure, reported by a first-time tester: a returning
    // user with e.g. Polish selected briefly saw the app shell's text in
    // English before recipeLanguageId's own AsyncStorage read resolved and
    // corrected it — recipeLanguageId starts at DEFAULT_LANGUAGE_ID
    // (English) synchronously and only becomes the real saved language
    // after that async read finishes (see OnboardingContext.jsx.jsx). Holding the
    // shell back the same way onboardingHydrated already does above closes
    // that gap: nothing text-bearing mounts until the real language is
    // known, so there's no English frame to flash at all.
    screen = <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  } else {
    screen = <AppShell />;
  }

  return <Animated.View style={{ flex: 1, opacity: fadeAnim }}>{screen}</Animated.View>;
}

export default function App() {
  // Gate everything on the font load the same way RootGate already gates on
  // onboardingHydrated — nothing text-bearing should mount while
  // PlusJakartaSans_* is still in flight, or the very first frame renders
  // in the system font globalFont.js is meant to replace everywhere.
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: APPLE.canvas }} />;
  }

  return (
    // Required at the true root for ANY react-native-gesture-handler
    // gesture to work at all — omitting this is the #1 cause of gestures
    // silently not firing.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary>
        <SafeAreaProvider>
          <ErrorBoundary>
            <ThemeProvider>
              <ModalProvider>
                <AppProviders>
                  <RootGate />
                </AppProviders>
              </ModalProvider>
            </ThemeProvider>
          </ErrorBoundary>
        </SafeAreaProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}
