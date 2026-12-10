import { Image, View } from 'react-native';
import { Text } from '../theme';

// App logo and name, used in the Home header and Settings → About.
export function Brand({ size = 26, compact }: { size?: number; compact?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Image
        source={require('../../assets/icon.png')}
        style={{ width: size, height: size, borderRadius: size * 0.26 }}
      />
      {compact ? null : <Text style={{ fontSize: size * 0.65, fontWeight: '700' }}>Fintrack</Text>}
    </View>
  );
}
