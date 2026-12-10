import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, Text } from '../theme';
import type { ResolvedItem } from '../layout';

export const ROW_HEIGHT = 60;

interface RowProps {
  item: ResolvedItem;
  index: number;
  dragging: boolean;
  dragY: Animated.Value;
  onStart: (id: string) => void;
  onMove: (id: string, dy: number) => void;
  onEnd: () => void;
  onToggle: (id: string, visible: boolean) => void;
  showSwitch: boolean;
}

// One row. It sits at index * ROW_HEIGHT; the grip on the left drags it. The responder is
// created once, so it reads the latest props through a ref.
function Row(props: RowProps) {
  const { item, index, dragging, dragY, onToggle, showSwitch } = props;
  const latest = useRef(props);
  latest.current = props;
  const top = useRef(new Animated.Value(index * ROW_HEIGHT)).current;

  useEffect(() => {
    if (dragging) top.setValue(index * ROW_HEIGHT);
    else Animated.timing(top, { toValue: index * ROW_HEIGHT, duration: 150, useNativeDriver: true }).start();
  }, [index, dragging, top]);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.onStart(latest.current.item.id),
      onPanResponderMove: (_, g) => latest.current.onMove(latest.current.item.id, g.dy),
      onPanResponderRelease: () => latest.current.onEnd(),
      onPanResponderTerminate: () => latest.current.onEnd(),
    }),
  ).current;

  return (
    <Animated.View
      style={[
        styles.row,
        { transform: [{ translateY: dragging ? Animated.add(top, dragY) : top }] },
        dragging && styles.rowDragging,
      ]}
    >
      <View
        {...responder.panHandlers} style={styles.grip} accessible
        accessibilityLabel={`Move ${item.title}`} accessibilityHint="Drag up or down to reorder"
      >
        <Ionicons name="reorder-three" size={26} color={C.muted as string} />
      </View>
      <Text style={[styles.title, !item.visible && styles.titleOff]}>{item.title}</Text>
      {showSwitch ? (
        <Switch
          value={item.visible} onValueChange={(v) => onToggle(item.id, v)}
          accessibilityLabel={`Show ${item.title}`}
        />
      ) : null}
    </Animated.View>
  );
}

// A short list you reorder by dragging the grip, with a show / hide switch per row.
export function DragList(
  { items, onChange, onDragState, showSwitch = true }: {
    items: ResolvedItem[];
    onChange: (next: ResolvedItem[]) => void;
    onDragState?: (dragging: boolean) => void;
    showSwitch?: boolean;
  },
) {
  const dragY = useRef(new Animated.Value(0)).current;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const startIndex = useRef(0);
  const lastIndex = useRef(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  function onStart(id: string) {
    startIndex.current = itemsRef.current.findIndex((i) => i.id === id);
    lastIndex.current = startIndex.current;
    dragY.setValue(0);
    setDraggingId(id);
    onDragState?.(true);
  }

  function onMove(id: string, dy: number) {
    const list = itemsRef.current;
    const target = Math.max(0, Math.min(list.length - 1, Math.round(startIndex.current + dy / ROW_HEIGHT)));
    if (target !== lastIndex.current) {
      const next = list.filter((i) => i.id !== id);
      next.splice(target, 0, list.find((i) => i.id === id)!);
      lastIndex.current = target;
      onChange(next);
    }
    // Keep the row under the finger even though its slot has moved.
    dragY.setValue(dy - (lastIndex.current - startIndex.current) * ROW_HEIGHT);
  }

  function onEnd() {
    Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    setDraggingId(null);
    onDragState?.(false);
  }

  function onToggle(id: string, visible: boolean) {
    onChange(itemsRef.current.map((i) => (i.id === id ? { ...i, visible } : i)));
  }

  return (
    <View style={[styles.list, { height: items.length * ROW_HEIGHT }]}>
      {items.map((item, index) => (
        <Row
          key={item.id} item={item} index={index}
          dragging={draggingId === item.id} dragY={dragY}
          onStart={onStart} onMove={onMove} onEnd={onEnd} onToggle={onToggle} showSwitch={showSwitch}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: C.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  row: {
    position: 'absolute', left: 0, right: 0, top: 0, height: ROW_HEIGHT,
    flexDirection: 'row', alignItems: 'center', paddingRight: 14,
    backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border,
  },
  rowDragging: {
    zIndex: 10, elevation: 6, shadowColor: C.text, shadowOpacity: 0.2, shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  grip: { width: 52, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 17, fontWeight: '500', color: C.text },
  titleOff: { color: C.muted },
});
