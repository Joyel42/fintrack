import { RefreshControl } from 'react-native';
import { C } from '../theme';

// The app's pull-to-refresh: the spinner in the accent colour, with a line saying what it
// is doing (iOS shows the title under the spinner). Use with usePullRefresh().
export function PullRefresh({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  return (
    <RefreshControl
      refreshing={refreshing} onRefresh={onRefresh}
      tintColor={C.link} colors={[C.link as string]}
      title={refreshing ? 'Checking for new transactions…' : undefined}
      titleColor={C.muted}
    />
  );
}
