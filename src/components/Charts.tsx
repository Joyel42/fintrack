import { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, ScrollViewInstance, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { CategoryRow, OTHER_ID, pieSlices, Slice } from '../analytics';
import { biggestGroup, FlowGroup } from '../flowGroups';
import { inr } from '../format';
import { C, Text, useChartColors } from '../theme';
import { categoryIcon, SPACE } from '../ui';

const MIN_COL = 44; // touch target width of one bar group

// Indian-style short amount for the small labels above the bars: 1.2k, 3.4L, 1.1Cr.
function compact(n: number): string {
  const a = Math.abs(n);
  const f = (v: number) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  if (a >= 10000000) return `${f(a / 10000000)}Cr`;
  if (a >= 100000) return `${f(a / 100000)}L`;
  if (a >= 1000) return `${f(a / 1000)}k`;
  return `${Math.round(a)}`;
}

const signed = (n: number) => `${n < 0 ? '-' : n > 0 ? '+' : ''}${inr(Math.abs(n))}`;

// Donut of category shares. No labels on the slices: the centre shows the total, or the
// slice you tapped. Tap a category that has sub-categories to open a donut of just those;
// tap the hole or "All categories" to go back. Taps are worked out from where you touched
// (angle and distance from the centre), which is more reliable than touch handlers on arcs.
const GENERAL_ID = -1; // payments filed directly under a parent that also has sub-categories

export function DonutChart(
  { rows, total, selectedId, onSelect }: {
    rows: CategoryRow[]; total: number;
    selectedId: number | null; // shared with the list below: a category id, OTHER_ID, or none
    onSelect: (id: number | null) => void;
  },
) {
  const chart = useChartColors();
  const [levelId, setLevelId] = useState<number | null>(null);

  // Start fresh when the data underneath changes (another range, account or Spend / Income).
  const signature = rows.map((r) => `${r.id}:${r.total}`).join(',');
  useEffect(() => {
    setLevelId(null);
  }, [signature]);

  // A pick made in the list: open the donut of its parent when it is a sub-category, or go back
  // to the main donut when it is another top-level category.
  useEffect(() => {
    if (selectedId === null) return;
    const parent = rows.find((r) => r.children.some((c) => c.id === selectedId));
    if (parent) setLevelId(parent.id);
    else if (levelId !== null && selectedId !== levelId) setLevelId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const level = levelId !== null ? rows.find((r) => r.id === levelId) ?? null : null;
  // The rows the donut shows: the categories, or the sub-categories of the opened one.
  const shown: CategoryRow[] = level
    ? (() => {
        const kids = level.children.filter((c) => c.total > 0)
          .map((c) => ({ ...c, share: level.total > 0 ? c.total / level.total : 0 }));
        const general = level.total - kids.reduce((n, c) => n + c.total, 0);
        if (general > 0.5) {
          kids.push({ id: GENERAL_ID, name: 'General', total: general, share: general / level.total, children: [] });
        }
        return kids.sort((x, y) => y.total - x.total);
      })()
    : rows;
  const slices: Slice[] = pieSlices(shown, 5);
  const grand = level ? level.total : total;
  const canOpen = (sl: Slice) =>
    !level && sl.id !== OTHER_ID && sl.id > 0 && (rows.find((r) => r.id === sl.id)?.children.length ?? 0) > 0;

  const size = 168;
  const stroke = 28;
  const r = size / 2 - stroke / 2 - 4; // leaves room for the thicker selected slice
  const circ = 2 * Math.PI * r;
  const GAP = 2; // surface gap between slices
  let start = 0;
  // The slice the selection lands on: its own slice, its parent's, or the combined "Other".
  const selIndex = (() => {
    if (selectedId === null) return -1;
    const own = slices.findIndex((sl) => sl.id === selectedId);
    if (own >= 0) return own;
    if (level) return -1;
    const parent = rows.find((r) => r.children.some((c) => c.id === selectedId));
    const target = parent ? parent.id : selectedId;
    const viaParent = slices.findIndex((sl) => sl.id === target);
    if (viaParent >= 0) return viaParent;
    return rows.some((r) => r.id === target) ? slices.findIndex((sl) => sl.id === OTHER_ID) : -1;
  })();
  const sel = selIndex >= 0 ? selIndex : null;
  const chosen = sel !== null ? slices[sel] : null;
  // Top level: the same colour as the category bubble in the list below. Sub-level: the palette.
  const color = (sl: Slice, i: number) =>
    sl.id === OTHER_ID ? chart.other : level ? chart.slices[i % chart.slices.length] : categoryIcon(sl.name)[1];

  function pressSlice(i: number) {
    const sl = slices[i];
    if (canOpen(sl)) {
      setLevelId(sl.id);
      onSelect(sl.id);
    } else {
      onSelect(selectedId === sl.id ? null : sl.id);
    }
  }

  function onTap(x: number, y: number) {
    const dx = x - size / 2;
    const dy = y - size / 2;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const hole = r - stroke / 2;
    if (dist < hole) {
      // The hole: go back, or clear the highlight.
      if (level) setLevelId(null);
      else onSelect(null);
      return;
    }
    if (dist > size / 2 + 8) return;
    // Clockwise from 12 o'clock, as 0..1.
    const turn = (((Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1;
    let acc = 0;
    const sum = slices.reduce((n, sl) => n + sl.share, 0) || 1;
    for (let i = 0; i < slices.length; i++) {
      acc += slices[i].share / sum;
      if (turn <= acc + 1e-9) {
        pressSlice(i);
        return;
      }
    }
  }

  const anyOpenable = !level && slices.some(canOpen);

  return (
    <View style={styles.donutBox}>
      {level ? (
        <Pressable
          onPress={() => setLevelId(null)} style={styles.donutBack}
          accessibilityRole="button" accessibilityLabel="Back to all categories" hitSlop={8}
        >
          <Ionicons name="chevron-back" size={16} color={C.link as string} />
          <Text style={styles.donutBackText}>All categories</Text>
        </Pressable>
      ) : null}
      <View
        style={styles.donutWrap} accessible
        accessibilityLabel={`${level ? level.name + ' sub-categories' : 'Category split'}, total ${inr(grand)}. ${slices.map((sl) => `${sl.name} ${Math.round(sl.share * 100)} percent`).join(', ')}`}
        accessibilityActions={slices.filter(canOpen).map((sl) => ({ name: `open-${sl.id}`, label: `Open ${sl.name} sub-categories` }))}
        onAccessibilityAction={(e) => {
          const id = Number(e.nativeEvent.actionName.replace('open-', ''));
          if (!Number.isNaN(id)) { setLevelId(id); onSelect(id); }
        }}
      >
        <Pressable onPress={(e) => onTap(e.nativeEvent.locationX, e.nativeEvent.locationY)}>
          <Svg width={size} height={size} pointerEvents="none">
            {slices.map((sl, i) => {
              const len = Math.max(sl.share * circ - (slices.length > 1 ? GAP : 0), 0.5);
              const offset = -start;
              start += sl.share * circ;
              return (
                <Circle
                  key={`${sl.id}-${i}`}
                  cx={size / 2} cy={size / 2} r={r} fill="none"
                  stroke={color(sl, i)}
                  strokeWidth={sel === i ? stroke + 6 : stroke}
                  strokeOpacity={sel === null || sel === i ? 1 : 0.35}
                  strokeDasharray={`${len} ${circ - len}`}
                  strokeDashoffset={offset}
                  rotation={-90} origin={`${size / 2}, ${size / 2}`}
                />
              );
            })}
          </Svg>
        </Pressable>
        <View style={styles.donutCenter} pointerEvents="none">
          <Text style={styles.centerLabel} numberOfLines={1}>
            {chosen ? chosen.name : level ? level.name : 'Total'}
          </Text>
          <Text style={styles.centerValue} numberOfLines={1} adjustsFontSizeToFit>
            {inr(chosen ? chosen.total : grand)}
          </Text>
          {chosen ? <Text style={styles.centerLabel}>{Math.round(chosen.share * 100)}%</Text> : null}
        </View>
      </View>
      {anyOpenable ? (
        <Text style={styles.donutHint}>Tap a category to open its sub-categories</Text>
      ) : null}
    </View>
  );
}

// A bar with rounded top corners, standing flat on the baseline.
function barPath(x: number, base: number, w: number, h: number): string {
  const r = Math.min(4, h, w / 2);
  return `M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`;
}

// Spend vs income as paired bars per group, with the amount spent printed above each pair.
// One group is always picked out and read in full: the biggest one until another is tapped
// (tap that one again to go back). Groups still to come are drawn empty and can't be selected.
export function FlowChart({ groups, perLabel }: { groups: FlowGroup[]; perLabel: string }) {
  const chart = useChartColors();
  const [w, setW] = useState(0);
  const [tapped, setTapped] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const n = groups.length;
  const h = 170;
  // New data (another account, range or type): drop the selection and reopen on the latest bars.
  // The chart is not remounted, so it keeps its width and the card never collapses.
  useEffect(() => {
    setTapped(null);
    scrollRef.current?.scrollTo({ x: 1e6, animated: false });
  }, [groups]);
  const top = 22; // room for the amount above the tallest bar
  const labelH = 24;
  const width = Math.max(w, n * MIN_COL);
  const colW = n > 0 ? width / n : width;
  const barW = Math.min(20, Math.max(6, colW * 0.3));
  const max = Math.max(1, ...groups.map((g) => Math.max(g.spent, g.income)));
  const barH = (v: number) => (v > 0 ? Math.max(4, (v / max) * (h - top)) : 0);
  const showAmounts = n <= 10;
  const biggest = biggestGroup(groups);
  const chosen = groups.find((g) => g.key === tapped) ?? biggest;
  const onBiggest = chosen !== null && chosen.key === biggest?.key;
  const totalSpent = groups.reduce((s, g) => s + g.spent, 0);
  const totalIncome = groups.reduce((s, g) => s + g.income, 0);
  const summary = `Spend versus income by ${perLabel}. Total spent ${inr(totalSpent)}, income ${inr(totalIncome)}.`;
  // Open on the most recent group that is not in the future, not on the oldest one.
  const lastPast = groups.reduce((acc, g, i) => (g.future ? acc : i), n - 1);
  const scrollToRecent = () => {
    if (width > w) scrollRef.current?.scrollTo({ x: Math.max(0, colW * (lastPast + 1) - w), animated: false });
  };

  return (
    <View>
      {chosen ? (
        <View style={styles.flowHead}>
          <Text style={styles.legendText}>{onBiggest ? `Your biggest ${perLabel}` : `Selected ${perLabel}`}</Text>
          <Text style={styles.flowTitle} numberOfLines={1} adjustsFontSizeToFit>
            {chosen.title} · {chosen.spent > 0 || chosen.income === 0
              ? `${inr(chosen.spent)} spent` : `${inr(chosen.income)} income`}
          </Text>
        </View>
      ) : null}
      <View style={styles.legend} accessible accessibilityLabel={summary}>
        <View style={[styles.swatch, { backgroundColor: chart.spend }]} />
        <Text style={styles.legendText}>Spent</Text>
        <View style={[styles.swatch, { backgroundColor: chart.income, marginLeft: 14 }]} />
        <Text style={styles.legendText}>Income</Text>
      </View>
      <View style={{ minHeight: h + labelH }} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <ScrollView
            ref={scrollRef} horizontal scrollEnabled={width > w} showsHorizontalScrollIndicator={false}
            onContentSizeChange={scrollToRecent}
          >
            <View style={{ width, height: h + labelH }}>
              <Svg width={width} height={h + labelH}>
                {groups.map((g, i) => {
                  const cx = colW * i + colW / 2;
                  const on = chosen?.key === g.key;
                  const spentH = barH(g.spent);
                  const incomeH = barH(g.income);
                  return (
                    <G key={g.key}>
                      {on ? (
                        <Rect x={colW * i + 1} y={0} width={colW - 2} height={h + labelH} rx={10} fill={chart.cursor} />
                      ) : null}
                      {g.future ? (
                        <Line x1={cx - barW} x2={cx + barW} y1={h - 1} y2={h - 1} stroke={chart.grid} strokeWidth={2} strokeDasharray="2 3" />
                      ) : (
                        <>
                          {spentH > 0 ? (
                            <Path d={barPath(cx - barW - 1, h, barW, spentH)} fill={chart.spend} opacity={on ? 1 : 0.6} />
                          ) : null}
                          {incomeH > 0 ? (
                            <Path d={barPath(cx + 1, h, barW, incomeH)} fill={chart.income} opacity={on ? 1 : 0.6} />
                          ) : null}
                          {/* Ends at the spent bar's edge, so a taller income bar beside it never covers it. */}
                          {(showAmounts || on) && g.spent > 0 ? (
                            <SvgText
                              x={cx} y={h - spentH - 7} fontSize={11} fontWeight="600"
                              textAnchor={incomeH > spentH ? 'end' : 'middle'} fill={chart.ink}
                            >
                              {compact(g.spent)}
                            </SvgText>
                          ) : null}
                          {n <= 7 && g.spent === 0 && g.income === 0 ? (
                            <SvgText x={cx} y={h - 8} fontSize={11} textAnchor="middle" fill={chart.label}>none</SvgText>
                          ) : null}
                        </>
                      )}
                    </G>
                  );
                })}
                <Line x1={0} x2={width} y1={h - 0.5} y2={h - 0.5} stroke={chart.grid} strokeWidth={1} />
              </Svg>
              <View style={styles.hitRow}>
                {groups.map((g, i) => (
                  <Pressable
                    key={g.key} disabled={g.future} style={{ width: colW }}
                    onPress={() => setTapped(tapped === g.key ? null : g.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: chosen?.key === g.key, disabled: g.future }}
                    accessibilityLabel={g.future
                      ? `${g.title}, still to come`
                      : `${g.title}. Spent ${inr(g.spent)}, income ${inr(g.income)}, net ${signed(g.net)}`}
                  >
                    <View style={styles.axisCol}>
                      {n <= 12 || i % 2 === 0 ? (
                        <Text style={[styles.axisLabel, chosen?.key === g.key && styles.axisSel]} numberOfLines={1}>{g.label}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          </ScrollView>
        ) : null}
      </View>
      {chosen ? (
        <View style={styles.readout}>
          <View style={styles.readRow}>
            <View style={styles.readCell}>
              <Text style={styles.readLabel}>Spent</Text>
              <Text style={styles.readValue}>{inr(chosen.spent)}</Text>
            </View>
            <View style={styles.readCell}>
              <Text style={styles.readLabel}>Income</Text>
              <Text style={styles.readValue}>{inr(chosen.income)}</Text>
            </View>
            <View style={styles.readCell}>
              <Text style={styles.readLabel}>Net</Text>
              <Text style={[styles.readValue, { color: chosen.net < 0 ? chart.neg : chosen.net > 0 ? chart.pos : C.text }]}>
                {signed(chosen.net)}
              </Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  donutBox: { alignItems: 'center', gap: 8 },
  donutBack: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  donutBackText: { color: C.link, fontSize: 15 },
  donutHint: { fontSize: 12, color: C.muted },
  donutWrap: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  donutCenter: { position: 'absolute', alignItems: 'center', maxWidth: 104 },
  centerLabel: { fontSize: 12, color: C.muted },
  centerValue: { fontSize: 18, fontWeight: '700' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACE.sm },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: 13, color: C.muted },
  hitRow: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', justifyContent: 'flex-start' },
  axisCol: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 5 },
  axisLabel: { fontSize: 11, color: C.muted, textAlign: 'center' },
  axisSel: { color: C.text, fontWeight: '700' },
  readout: { marginTop: SPACE.md, backgroundColor: C.tint, borderRadius: 12, padding: SPACE.md },
  readRow: { flexDirection: 'row', gap: SPACE.sm },
  readCell: { flex: 1 },
  readLabel: { fontSize: 12, color: C.muted },
  readValue: { fontSize: 15, fontWeight: '700' },
  flowHead: { gap: 2, marginBottom: SPACE.md },
  flowTitle: { fontSize: 20, fontWeight: '700' },
});
