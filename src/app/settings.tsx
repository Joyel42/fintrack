import { View } from 'react-native';
import { SettingsList } from '../components/SettingsList';
import { C } from '../theme';

// Opened from the sliders button on Home; Back returns to Home.
export default function Settings() {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <SettingsList />
    </View>
  );
}
