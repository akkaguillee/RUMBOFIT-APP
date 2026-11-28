import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCloudStatus } from '@/cloud/status';
import { toast } from '@/ui/toast';
import { ChoiceSheet } from './ChoiceSheet';

/**
 * Account notices on every screen: the one-time choice after signing in on a
 * device with data, and a nudge when the session has ended.
 */
export default function CloudGlobal() {
  const status = useCloudStatus();
  const navigate = useNavigate();
  const [later, setLater] = useState(false);
  const warned = useRef(false);

  useEffect(() => {
    if (status.state !== 'expired' && status.state !== 'locked') {
      warned.current = false;
      return;
    }
    if (warned.current) return;
    warned.current = true;
    toast('Tu sesión ha terminado en este dispositivo. Vuelve a entrar para seguir sincronizando.', {
      tone: 'info',
      duration: 8000,
      action: { label: 'Entrar', onClick: () => navigate('/perfil#cuenta') },
    });
  }, [status.state, navigate]);

  return <ChoiceSheet open={status.state === 'choice' && !status.authOpen && !later} onLater={() => setLater(true)} />;
}
