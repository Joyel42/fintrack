import 'react-native-gesture-handler';
import { useEffect, useState } from 'react';
import { Image, Pressable, View, StyleSheet, useColorScheme } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import * as LocalAuthentication from 'expo-local-authentication';
import { getAppearance, migrate } from '../db/db';
import '../notify'; // registers the notification handler
import { AppSync } from '../components/AppSync';
import { Intro } from '../components/Intro';
import { listenForSms } from '../incoming';
import { applyAppearance, C, Text } from '../theme';

// Keep the tabs (home) at the bottom of the stack, even when a deep link opens
// another screen first, so home never shows a Back button.
export const unstable_settings = { anchor: '(tabs)' };

// Navigation colours (headers, tab bar) for each mode, matching the grouped look.
const LIGHT = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: '#f2f2f7', card: '#f2f2f7', border: 'transparent' },
};
const DARK = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: '#000000', card: '#000000', border: 'transparent' },
};

// Large collapsing titles for the list-style screens.
const LARGE = {
  headerLargeTitle: true,
  headerLargeTitleShadowVisible: false,
  headerShadowVisible: false,
  headerBackTitle: 'Back',
} as const;
const PLAIN = { headerShadowVisible: false, headerBackTitle: 'Back' } as const;

// Applies the saved Light / Dark / System choice once the database is open.
function AppearanceLoader() {
  const db = useSQLiteContext();
  useEffect(() => {
    getAppearance(db).then(applyAppearance).catch(() => {});
  }, [db]);
  return null;
}

export default function RootLayout() {
  // Light or dark follows the iPhone's setting.
  const scheme = useColorScheme();
  const [introDone, setIntroDone] = useState(false);
  const [unlocked, setUnlocked] = useState(false);

  async function unlock(usePasscode = false) {
    try {
      // If the phone has no Face ID / passcode set up, don't lock the user out.
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!enrolled) {
        setUnlocked(true);
        return;
      }
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock fintrack',
        disableDeviceFallback: false, // the device passcode is always an option
        ...(usePasscode ? { cancelLabel: 'Cancel' } : {}),
      });
      setUnlocked(res.success);
    } catch {
      // Stay locked; the buttons let the user try again.
      setUnlocked(false);
    }
  }

  // Save a Shortcut message the moment the link arrives, even while the intro or the
  // lock screen is showing (and whether or not the app was already open).
  useEffect(() => listenForSms(), []);

  // The intro plays first; the Face ID prompt follows it.
  useEffect(() => {
    if (introDone) unlock();
  }, [introDone]);

  if (!introDone) return <Intro onDone={() => setIntroDone(true)} />;

  if (!unlocked) {
    return (
      <View style={styles.lock}>
        <View style={[styles.circle, { width: 320, height: 320, right: -110, top: -90 }]} />
        <View style={[styles.circle, { width: 180, height: 180, left: -60, bottom: 80 }]} />
        <Image source={require('../../assets/icon.png')} style={styles.logo} />
        <Text style={styles.title}>Fintrack</Text>
        <Text style={styles.sub}>Locked · data stays on this iPhone</Text>
        <View style={styles.actions}>
          <Pressable
            style={styles.btn} onPress={() => unlock()} accessibilityRole="button"
            accessibilityLabel="Unlock with Face ID"
          >
            <Ionicons name="scan-outline" size={22} color={C.btnText} />
            <Text style={styles.btnText}>Unlock with Face ID</Text>
          </Pressable>
          <Pressable
            style={styles.textBtn} onPress={() => unlock(true)} accessibilityRole="button"
            accessibilityLabel="Use passcode"
          >
            <Text style={styles.textBtnText}>Use passcode</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <ThemeProvider value={scheme === 'dark' ? DARK : LIGHT}>
    <StatusBar style="auto" />
    <SQLiteProvider databaseName="fintrack.db" onInit={migrate}>
      <AppearanceLoader />
      <AppSync />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ title: '', headerTransparent: true, headerShadowVisible: false, headerBackTitle: 'Home' }} />
        <Stack.Screen name="sms" options={{ title: 'Add transaction', ...PLAIN }} />
        <Stack.Screen name="categorize" options={{ title: 'Transaction', ...PLAIN }} />
        <Stack.Screen name="merchants" options={{ title: 'People', ...LARGE }} />
        <Stack.Screen name="review" options={{ title: 'To review', ...LARGE }} />
        <Stack.Screen name="categories" options={{ title: 'Categories', ...LARGE }} />
        <Stack.Screen name="category-order" options={{ title: 'Reorder', ...PLAIN }} />
        <Stack.Screen name="budgets" options={{ title: 'Budgets', ...LARGE }} />
        <Stack.Screen name="ledger" options={{ title: 'Lend & borrow', ...LARGE }} />
        <Stack.Screen name="cards" options={{ title: 'Credit cards', ...LARGE }} />
        <Stack.Screen name="customize" options={{ title: 'Customize layout', ...PLAIN, headerBackTitle: 'Settings' }} />
        <Stack.Screen name="import" options={{ title: 'Import statement', ...LARGE }} />
      </Stack>
    </SQLiteProvider>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  lock: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: C.band, overflow: 'hidden' },
  circle: { position: 'absolute', borderRadius: 999, backgroundColor: C.bandCircle },
  logo: { width: 112, height: 112, borderRadius: 28 },
  title: { fontSize: 34, fontWeight: '700' },
  sub: { fontSize: 15, color: C.muted },
  actions: { alignSelf: 'stretch', paddingHorizontal: 32, marginTop: 36, gap: 8 },
  btn: {
    backgroundColor: C.btn, minHeight: 52, borderRadius: 14, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  btnText: { color: C.btnText, fontSize: 17, fontWeight: '600' },
  textBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  textBtnText: { color: C.link, fontSize: 16, fontWeight: '600' },
});
