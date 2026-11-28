import { ChevronRight, Cloud, CloudAlert, CloudCheck, CloudOff, KeyRound, Lock, LogOut, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { changePassword, deleteAccount, replaceRecoveryCode, signOut } from '@/cloud/account';
import { isCloudActive, runSync, startCloud } from '@/cloud/runtime';
import { cloudSupported, useCloudStatus, type CloudStatus } from '@/cloud/status';
import { storageMode } from '@/db/backend';
import { Button } from '@/ui/Button';
import { GlassCard } from '@/ui/GlassCard';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { useNow } from '@/ui/useNow';
import { AuthSheet, type AuthMode } from './AuthSheet';
import { PasswordField, RecoveryCodeCard, SavedCheck, StrengthMeter } from './fields';
import { relativeTime } from './time';
import './cloud.css';

/**
 * Perfil › Cuenta y sincronización: create an account or sign in, see that
 * the devices are in step, and manage the account.
 */
export function AccountSection() {
  const status = useCloudStatus();
  const [auth, setAuth] = useState<{ open: boolean; mode: AuthMode }>({ open: false, mode: 'signup' });
  const [sheet, setSheet] = useState<'password' | 'code' | 'signout' | 'delete' | null>(null);
  // An account whose start-up hint was lost (site data partly cleared) still shows up here.
  useEffect(() => {
    if (cloudSupported() && !isCloudActive()) void startCloud();
  }, []);
  if (!cloudSupported()) return null;
  const openAuth = (mode: AuthMode) => setAuth({ open: true, mode });
  const signedIn = status.state !== 'off';

  return (
    <GlassCard id="cuenta" className="profile-sec cloud-card" aria-labelledby="cuenta-title">
      <h2 id="cuenta-title" className="card__title" tabIndex={-1} style={{ marginBottom: 16 }}>
        <Cloud aria-hidden="true" />
        Cuenta y sincronización
      </h2>

      {!signedIn ? (
        <SignedOut onAuth={openAuth} />
      ) : (
        <SignedIn status={status} onAuth={openAuth} onSheet={setSheet} />
      )}

      <AuthSheet
        open={auth.open}
        mode={auth.mode}
        email={signedIn ? status.email : undefined}
        onModeChange={(mode) => setAuth({ open: true, mode })}
        onClose={() => setAuth((a) => ({ ...a, open: false }))}
      />
      <PasswordSheet open={sheet === 'password'} onClose={() => setSheet(null)} />
      <NewCodeSheet open={sheet === 'code'} email={status.email ?? ''} onClose={() => setSheet(null)} />
      <SignOutSheet open={sheet === 'signout'} onClose={() => setSheet(null)} />
      <DeleteSheet open={sheet === 'delete'} email={status.email ?? ''} onClose={() => setSheet(null)} />
    </GlassCard>
  );
}

function SignedOut({ onAuth }: { onAuth: (mode: AuthMode) => void }) {
  return (
    <div className="vstack">
      <p className="t-small">
        Crea una cuenta y tendrás lo mismo en el móvil y en el ordenador: lo que hagas en uno aparece en el otro solo, sin tocar nada.
      </p>
      <ul className="cloud-points">
        <li>
          <Lock aria-hidden="true" />
          <span>
            <strong>Cifrado de extremo a extremo.</strong> Tus datos se cifran en tu dispositivo: solo tus dispositivos pueden leerlos.
          </span>
        </li>
        <li>
          <RefreshCw aria-hidden="true" />
          <span>
            <strong>Automático.</strong> También lo que hagas sin conexión: se envía en cuanto vuelve internet.
          </span>
        </li>
        <li>
          <KeyRound aria-hidden="true" />
          <span>
            <strong>Código de recuperación.</strong> Para poner una contraseña nueva si algún día la olvidas.
          </span>
        </li>
      </ul>
      {storageMode() === 'memory' && (
        <p className="t-small t-muted">Este navegador no deja guardar datos: con la sesión iniciada verás tus datos, pero se olvidarán al cerrar.</p>
      )}
      <div className="grid-2">
        <Button onClick={() => onAuth('signup')}>Crear cuenta</Button>
        <Button variant="secondary" onClick={() => onAuth('login')}>
          Iniciar sesión
        </Button>
      </div>
    </div>
  );
}

function statusLine(s: CloudStatus, now: number): { icon: ReactNode; tone: 'ok' | 'busy' | 'warn' | 'bad'; text: string } {
  const waiting = s.pending > 0 ? ` · ${s.pending === 1 ? '1 cambio' : `${s.pending} cambios`} por enviar` : '';
  switch (s.state) {
    case 'syncing':
    case 'starting':
      return { icon: <RefreshCw className="cloud-spin" />, tone: 'busy', text: 'Sincronizando…' };
    case 'offline':
      return { icon: <CloudOff />, tone: 'warn', text: `Sin conexión${waiting || ' · tus cambios se guardan aquí'}` };
    case 'expired':
      return { icon: <CloudAlert />, tone: 'bad', text: 'La sesión ha terminado en este dispositivo' };
    case 'locked':
      return { icon: <CloudAlert />, tone: 'bad', text: 'Vuelve a iniciar sesión para seguir sincronizando' };
    case 'choice':
      return { icon: <CloudAlert />, tone: 'warn', text: 'Falta elegir qué hacer con los datos de este dispositivo' };
    case 'error':
      return { icon: <CloudAlert />, tone: 'bad', text: s.error ?? 'No se ha podido sincronizar' };
    default:
      return { icon: <CloudCheck />, tone: 'ok', text: `Sincronizado ${relativeTime(s.lastSync, now)}${waiting}` };
  }
}

function SignedIn({ status, onAuth, onSheet }: { status: CloudStatus; onAuth: (mode: AuthMode) => void; onSheet: (s: 'password' | 'code' | 'signout' | 'delete') => void }) {
  const now = useNow(30_000);
  const line = statusLine(status, now);
  const needsLogin = status.state === 'expired' || status.state === 'locked';
  const [syncing, setSyncing] = useState(false);

  return (
    <div className="vstack">
      <div className="cloud-who">
        <span className="cloud-who__avatar" aria-hidden="true">
          <UserRound />
        </span>
        <span className="cloud-who__text">
          <span className="cloud-who__email">{status.email}</span>
          <span className="cloud-status" data-tone={line.tone} role="status">
            {line.icon}
            {line.text}
          </span>
        </span>
      </div>

      {needsLogin ? (
        <Button onClick={() => onAuth('login')} icon={<Lock />}>
          Volver a iniciar sesión
        </Button>
      ) : status.state === 'choice' ? (
        <p className="t-small t-muted">Elige en el aviso que aparece en pantalla. Mientras tanto, este dispositivo no se sincroniza.</p>
      ) : (
        <Button
          variant="secondary"
          icon={<RefreshCw className={syncing ? 'cloud-spin' : undefined} />}
          disabled={syncing || status.state === 'syncing'}
          onClick={async () => {
            setSyncing(true);
            await runSync();
            setSyncing(false);
          }}
        >
          Sincronizar ahora
        </Button>
      )}

      <ul className="cloud-actions">
        <ActionRow icon={<Lock />} label="Cambiar contraseña" onClick={() => onSheet('password')} disabled={needsLogin} />
        <ActionRow icon={<KeyRound />} label="Nuevo código de recuperación" onClick={() => onSheet('code')} disabled={needsLogin} />
        <ActionRow icon={<LogOut />} label="Cerrar sesión" onClick={() => onSheet('signout')} />
        <ActionRow icon={<Trash2 />} label="Eliminar cuenta" onClick={() => onSheet('delete')} danger disabled={needsLogin} />
      </ul>
      <p className="cloud-note">
        <ShieldCheck aria-hidden="true" />
        Cifrado de extremo a extremo. La foto de perfil y la apariencia (tema y color) se quedan en cada dispositivo.
      </p>
    </div>
  );
}

function ActionRow({ icon, label, onClick, danger, disabled }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <li>
      <button type="button" className="cloud-action" data-danger={danger ? 'true' : undefined} onClick={onClick} disabled={disabled}>
        <span className="cloud-action__icon" aria-hidden="true">
          {icon}
        </span>
        <span className="cloud-action__label">{label}</span>
        <ChevronRight aria-hidden="true" className="cloud-action__chev" />
      </button>
    </li>
  );
}

function PasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setCurrent('');
    setNext('');
    setRepeat('');
    setError(null);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      locked={busy}
      title="Cambiar la contraseña"
      description="Tus otros dispositivos te pedirán la nueva la próxima vez."
      footer={
        <Button
          block
          loading={busy}
          disabled={!current || !next || next !== repeat}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await changePassword(current, next);
              toast('Contraseña cambiada', { tone: 'success' });
              setBusy(false);
              close();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'No se ha podido cambiar.');
              setBusy(false);
            }
          }}
        >
          {busy ? 'Protegiendo tu cuenta…' : 'Cambiar contraseña'}
        </Button>
      }
    >
      <form className="vstack cloud-sheet" onSubmit={(e) => e.preventDefault()}>
        <PasswordField label="Contraseña actual" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} data-autofocus />
        <PasswordField label="Contraseña nueva" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} disabled={busy} />
        <StrengthMeter password={next} />
        <PasswordField
          label="Repite la contraseña nueva"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          error={repeat && repeat !== next ? 'Las contraseñas no coinciden.' : null}
          disabled={busy}
        />
        {error && (
          <p className="cloud-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}

function NewCodeSheet({ open, email, onClose }: { open: boolean; email: string; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const close = () => {
    if (busy || (code && !saved)) return;
    setPassword('');
    setError(null);
    setCode(null);
    setSaved(false);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      locked={busy || (!!code && !saved)}
      title={code ? 'Tu código de recuperación nuevo' : 'Código de recuperación nuevo'}
      description={code ? 'El anterior ya no sirve.' : 'Útil si has perdido el anterior o crees que alguien lo ha visto. El anterior dejará de funcionar.'}
      footer={
        code ? (
          <Button block disabled={!saved} onClick={close}>
            Hecho
          </Button>
        ) : (
          <Button
            block
            loading={busy}
            disabled={!password}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                setCode(await replaceRecoveryCode(password));
                setPassword('');
              } catch (e) {
                setError(e instanceof Error ? e.message : 'No se ha podido crear.');
              } finally {
                setBusy(false);
              }
            }}
          >
            Crear código nuevo
          </Button>
        )
      }
    >
      {code ? (
        <div className="vstack cloud-sheet">
          <RecoveryCodeCard code={code} email={email} />
          <SavedCheck checked={saved} onChange={setSaved} />
        </div>
      ) : (
        <form className="vstack cloud-sheet" onSubmit={(e) => e.preventDefault()}>
          <PasswordField label="Tu contraseña" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} data-autofocus />
          {error && (
            <p className="cloud-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}

function SignOutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [wipe, setWipe] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      locked={busy}
      title="Cerrar sesión en este dispositivo"
      description="Tu cuenta y tus otros dispositivos no cambian."
      footer={
        <Button
          block
          variant={wipe ? 'danger' : 'primary'}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await signOut({ wipe });
              toast(wipe ? 'Sesión cerrada y datos borrados de este dispositivo' : 'Sesión cerrada', { tone: 'success' });
              onClose();
            } catch (e) {
              toastError(e);
            } finally {
              setBusy(false);
              setWipe(false);
            }
          }}
        >
          Cerrar sesión
        </Button>
      }
    >
      <div className="vstack cloud-sheet">
        <p className="t-small">Los cambios que aún no se hayan enviado se quedarán solo aquí.</p>
        <label className="cloud-check">
          <input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} />
          <span>Borrar también los datos de este dispositivo (por ejemplo, si es un ordenador compartido)</span>
        </label>
      </div>
    </Sheet>
  );
}

function DeleteSheet({ open, email, onClose }: { open: boolean; email: string; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setPassword('');
    setError(null);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      locked={busy}
      title="Eliminar la cuenta"
      footer={
        <Button
          block
          variant="danger"
          loading={busy}
          disabled={!password}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await deleteAccount(password);
              toast('Cuenta eliminada. Tus datos siguen en este dispositivo.', { tone: 'success' });
              setBusy(false);
              close();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'No se ha podido eliminar.');
              setBusy(false);
            }
          }}
        >
          Eliminar la cuenta definitivamente
        </Button>
      }
    >
      <form className="vstack cloud-sheet" onSubmit={(e) => e.preventDefault()}>
        <p className="t-body">
          Se borrarán la cuenta <strong>{email}</strong> y todos sus datos del servidor, y los demás dispositivos dejarán de sincronizarse. Los datos que
          hay en cada dispositivo se quedan en él. No se puede deshacer.
        </p>
        <PasswordField label="Tu contraseña, para confirmar" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} data-autofocus />
        {error && (
          <p className="cloud-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
