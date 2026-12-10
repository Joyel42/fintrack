import { View } from 'react-native';
import { Stack } from 'expo-router';
import { ReviewFlow } from '../components/ReviewFlow';
import { C } from '../theme';

// The screen draws its own header (Home link, "1 of 12", progress), so the stack's is hidden.
export default function Review() {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ headerShown: false, title: 'Review' }} />
      <ReviewFlow />
    </View>
  );
}
