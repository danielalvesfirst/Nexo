import { useEffect, useState } from 'react';
import { dateInZone } from '../../../lib/time.ts';

/** O dia de hoje no fuso do app; vira sozinho à meia-noite com o app aberto. */
export function useToday(): string {
  const [today, setToday] = useState(dateInZone());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(dateInZone()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}
