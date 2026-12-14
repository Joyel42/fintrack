import { MerchantsList } from '../components/MerchantsList';

// The list must be the screen's root view: iOS only collapses the large "People" title
// (and keeps the content below it) when the scroll view is the first view on the screen.
export default function Merchants() {
  return <MerchantsList />;
}
