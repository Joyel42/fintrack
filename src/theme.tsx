import { createContext, useContext } from 'react';
import {
  Appearance, DynamicColorIOS, useColorScheme, Platform, Text as RNText, TextInput as RNTextInput, TextInputProps, TextProps,
} from 'react-native';

// Colours that follow the iPhone's Light / Dark setting. On iOS each one is a
// dynamic colour, so plain StyleSheets update by themselves when the setting
// changes. Elsewhere (web, Android) the light value is used.
function pair(light: string, dark: string) {
  return Platform.OS === 'ios' ? DynamicColorIOS({ light, dark }) : light;
}

export const C = {
  bg: pair('#f2f2f7', '#000000'), // screens (iOS grouped background)
  page: pair('#f2f2f7', '#000000'), // same as bg
  band: pair('#dce7fb', '#0d1a33'), // soft tinted band behind the header on Home and Settings
  bandCircle: pair('#c9dbf8', '#13264a'), // decorative circles inside the band
  card: pair('#ffffff', '#1c1c1e'), // cards and grouped lists
  tint: pair('#f2f2f7', '#2c2c2e'), // soft panels inside cards
  fill: pair('#e5e5ea', '#2c2c2e'), // segmented controls, inactive fills
  segActive: pair('#ffffff', '#636366'), // selected segment
  border: pair('#e0e0e5', 'rgba(84,84,88,0.6)'), // hairlines and outlines
  text: pair('#191919', '#f2f2f7'),
  text2: pair('#444444', '#d1d1d6'),
  muted: pair('#666666', '#98989d'),
  faint: pair('#999999', '#8e8e93'),
  link: pair('#0a58ca', '#4c9aff'),
  accentBg: pair('#e6efff', '#12315e'), // selected chip
  btn: pair('#0a58ca', '#0a6cdf'), // primary button (solid blue)
  btnText: '#ffffff',
  // Chart marks keep one hue in both modes (both pass 3:1 on the dark surfaces).
  spend: '#257de0',
  income: '#008a17',
  // Status text and tints: lighter in dark mode so they stay readable.
  green: pair('#0a7d33', '#34c759'),
  red: pair('#c0262d', '#ff453a'),
  amber: pair('#b26a00', '#ffa733'),
  greenBg: pair('#e9f7ee', '#12301c'),
  redBg: pair('#fdeaea', '#3a1a1c'),
  amberBg: pair('#fff4e0', '#3a2a0a'),
  onAccent: '#ffffff', // text on fixed dark fills (swipe actions, colour swatches)
  onStatus: pair('#ffffff', '#000000'), // text/icons on green, red, amber fills (dark glyph on the lighter dark-mode status colours)
  onAmber: pair('#ffffff', '#1c1200'), // icon on the amber badge (dark glyph on bright dark-mode amber)
  // Swipe action backgrounds: both pass 4.5:1 with onAccent text in light and dark.
  actionEdit: pair('#666666', '#636366'),
  actionDelete: pair('#c0262d', '#c0262d'),
  scrim: 'rgba(0,0,0,0.4)', // dimmed background behind sheets
  // Categorical marks (stacked bars): blue, orange, purple, teal; the rest is grey (C.fill).
  chart: ['#257de0', '#e8710a', '#7048e8', '#12a8a0'] as const,
};

// Fixed Light / Dark swatches for the Settings appearance previews (not mode-aware on purpose).
export const PREVIEW = {
  light: { screen: '#f2f2f7', bar: '#0a58ca', row: '#ffffff' },
  dark: { screen: '#000000', bar: '#4c9aff', row: '#2c2c2e' },
};

// Text and TextInput with theme colours by default, so they stay readable in dark
// mode. Nested Text inherits its parent's colour, as with the plain component.
const InsideText = createContext(false);
// Digits are the same width everywhere, so amounts line up in columns.
const BASE_TEXT = { color: C.text, fontVariant: ['tabular-nums'] } as const;

export function Text(props: TextProps) {
  const nested = useContext(InsideText);
  return (
    <InsideText.Provider value>
      <RNText {...props} style={nested ? props.style : [BASE_TEXT, props.style]} />
    </InsideText.Provider>
  );
}

export function TextInput(props: TextInputProps) {
  return (
    <RNTextInput
      placeholderTextColor={C.faint}
      {...props}
      style={[{ color: C.text }, props.style]}
    />
  );
}

// Force Light or Dark, or follow the phone ('system'). All colours above follow it.
export function applyAppearance(value: 'system' | 'light' | 'dark'): void {
  Appearance.setColorScheme(value === 'system' ? 'unspecified' : value);
}

// Chart colours as plain strings (SVG cannot take dynamic colours), one set per scheme.
// All chart palette values live here.
export const CHART = {
  light: {
    spend: '#257de0', income: '#008a17', pos: '#0a7d33', neg: '#c0262d',
    grid: '#e5e5ea', cursor: '#eef2fa', surface: '#ffffff', label: '#666666', ink: '#191919',
    slices: ['#2563eb', '#d97706', '#059669', '#9333ea', '#dc2626'], other: '#94a3b8',
  },
  dark: {
    spend: '#257de0', income: '#008a17', pos: '#34c759', neg: '#ff453a',
    grid: '#3a3a3c', cursor: '#2c2c2e', surface: '#1c1c1e', label: '#98989d', ink: '#f2f2f7',
    slices: ['#3b82f6', '#d97706', '#10b981', '#a855f7', '#ef4444'], other: '#64748b',
  },
};

export function useChartColors() {
  return CHART[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
