import { Alert } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { categoryUseCount, removeCategory } from '../db/db';
import { subCountLabel, usageNote } from '../planStatus';

// The native destructive confirmation shared by the swipe action and the Edit sheet.
export async function confirmDeleteCategory(
  // _subCount is kept for caller compatibility: the saved count is read from the
  // database, because the Edit sheet's draft list may differ from what is deleted.
  db: SQLiteDatabase, id: number, name: string, _subCount: number, onDeleted: () => void,
): Promise<void> {
  const used = await categoryUseCount(db, id);
  const saved = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM categories WHERE parent_id = ?', id,
  );
  const subCount = saved?.n ?? 0;
  const subs = subCount > 0
    ? `Its ${subCountLabel(subCount)} ${subCount === 1 ? 'is' : 'are'} deleted too. `
    : '';
  Alert.alert(
    `Delete "${name}"?`,
    `${subs}${usageNote(used)} Budget limits and people's defaults on it are cleared. This cannot be undone.`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await removeCategory(db, id);
          onDeleted();
        },
      },
    ],
  );
}
