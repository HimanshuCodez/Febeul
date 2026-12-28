import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import FebeulMembership from './Membership';
import HomeGiftOffer from './HomeGiftOffer';
import { SeasonalAtmosphere } from './SeasonalDecor';

export default function HomeEnhancements({ activeTheme }) {
  const [giftOpen, setGiftOpen] = useState(false);
  const location = useLocation();
  const returningToGift = new URLSearchParams(location.search).get('gift') === '1';
  return <>
    <FebeulMembership autoOpenDelay={2000} autoOpenPaused={giftOpen || returningToGift} centered />
    <HomeGiftOffer open={giftOpen} onOpenChange={setGiftOpen} />
    {activeTheme !== 'none' && <SeasonalAtmosphere theme={activeTheme} />}
  </>;
}
