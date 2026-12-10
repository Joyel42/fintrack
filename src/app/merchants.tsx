import { View } from 'react-native';
import { MerchantsList } from '../components/MerchantsList';
import { C } from '../theme';

export default function Merchants() {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <MerchantsList />
    </View>
  );
}
