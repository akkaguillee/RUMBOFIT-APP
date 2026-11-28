import { ArrowRight, KeyRound, Lock } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { passwordProblem, recoverAccess, signIn, signUp } from '@/cloud/account';
import { setCloudStatus } from '@/cloud/status';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { toast } from '@/ui/toast';
import { PasswordField, RecoveryCodeCard, SavedCheck, StrengthMeter } from './fields';
import './cloud.css';

export type AuthMode = 'signup' | 'login' | 'recover';

interface Props {
  open: boolean;
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onClose: () => void;
  /** Known email (signing in again on this device): shown, not editable. */
  email?: string;
}

const TITLES: Record<AuthMode, string> = {
  signup: 'Crea tu cuenta',
  login: 'Inicia sesión',
  recover: 'Recupera el acceso',
};

const DESCRIPTIONS: Record<AuthMode, string> = {
  signup: 'Tus objetivos, entrenos y registros, iguales en el móvil y en el ordenador.',
  login: 'Con la misma cuenta, este dispositivo tendrá lo mismo que los demás.',
  recover: 'Con tu código de recuperación pones una contraseña nueva.',
};

const BUSY: Record<AuthMode, string> = {
  signup: 'Protegiendo tu cuenta…',
  login: 'Entrando…',
  recover: 'Recuperando…',
};

/**
 * Create an account, sign in, or recover access with the recovery code.
 * After creating an account or recovering, the (new) recovery code is shown
 * once and the sheet stays open until the person confirms they saved it.
 */
export function AuthSheet({ open, mode, onModeChange, onClose, email: knownEmail }: Props) {
  const formId = useId();
  const [email, setEmail] = useState(knownEmail ?? '');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<string | null>(null);
  /** After a recovery: reads the account's data once the new code has been seen. */
  const [pendingJoin, setPendingJoin] = useState<(() => Promise<'done' | 'choice'>) | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setCloudStatus({ authOpen: open });
    return () => setCloudStatus({ authOpen: false });
  }, [open]);

  const isNew = mode === 'signup' || mode === 'recover';
  const repeatError = isNew && repeat && repeat !== password ? 'Las contraseñas no coinciden.' : null;

  const reset = () => {
    setPassword('');
    setRepeat('');
    setCode('');
    setError(null);
    setIssued(null);
    setSaved(false);
    setBusy(false);
  };

  const close = () => {
    if (busy || (issued && !saved)) return;
    reset();
    onClose();
  };

  const switchTo = (m: AuthMode) => {
    setError(null);
    setPassword('');
    setRepeat('');
    onModeChange(m);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (isNew) {
      const problem = passwordProblem(password, email);
      if (problem) return setError(problem);
      if (password !== repeat) return setError('Las contraseñas no coinciden.');
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { recoveryCode } = await signUp(email, password);
        setIssued(recoveryCode);
      } else if (mode === 'recover') {
        const { recoveryCode, join } = await recoverAccess(email, code, password);
        setPendingJoin(() => join);
        setIssued(recoveryCode);
      } else {
        const result = await signIn(email, password);
        toast(result === 'choice' ? 'Sesión iniciada. Elige qué hacer con los datos de este dispositivo.' : 'Sesión iniciada. Este dispositivo ya está sincronizado.', {
          tone: 'success',
        });
        reset();
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se ha podido completar. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  if (issued) {
    return (
      <Sheet
        open={open}
        onClose={close}
        locked={!saved}
        title="Tu código de recuperación"
        description={mode === 'recover' ? 'Ya tienes contraseña nueva. Este es tu nuevo código: el anterior ya no sirve.' : 'Tu cuenta está lista y tus datos ya se están sincronizando.'}
        footer={
          <Button
            block
            disabled={!saved}
            onClick={() => {
              const join = pendingJoin;
              reset();
              setPendingJoin(null);
              onClose();
              if (!join) return toast('Cuenta creada', { tone: 'success' });
              toast('Acceso recuperado. Trayendo tus datos…', { tone: 'success' });
              join().catch((e: unknown) => toast(e instanceof Error ? e.message : 'No se han podido traer tus datos. Lo volveremos a intentar.', { tone: 'error' }));
            }}
          >
            Hecho
          </Button>
        }
      >
        <div className="vstack cloud-sheet">
          <p className="cloud-lead">
            <KeyRound aria-hidden="true" />
            <span>
              Es la única forma de entrar si olvidas la contraseña. <strong>Nadie puede restablecerla por ti</strong>: ni siquiera RUMBO puede leer tus datos.
            </span>
          </p>
          <RecoveryCodeCard code={issued} email={email.trim().toLowerCase()} />
          <p className="t-small t-muted">Guárdalo en un gestor de contraseñas o en papel. No lo compartas con nadie.</p>
          <SavedCheck checked={saved} onChange={setSaved} />
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      locked={busy}
      title={TITLES[mode]}
      description={DESCRIPTIONS[mode]}
      footer={
        <Button type="submit" form={formId} block loading={busy} iconRight={busy ? undefined : <ArrowRight />}>
          {busy ? BUSY[mode] : mode === 'signup' ? 'Crear cuenta' : mode === 'login' ? 'Entrar' : 'Poner contraseña nueva'}
        </Button>
      }
    >
      <form id={formId} className="vstack cloud-sheet" onSubmit={submit} noValidate>
        {knownEmail ? (
          <p className="cloud-known">
            Cuenta: <strong>{knownEmail}</strong>
          </p>
        ) : (
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="username email"
            autoCapitalize="off"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            hint={mode === 'signup' ? 'Solo sirve para identificarte: no te enviaremos correos.' : undefined}
            disabled={busy}
            data-autofocus
            required
          />
        )}
        {mode === 'recover' && (
          <TextField
            label="Código de recuperación"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="cloud-code-input"
            disabled={busy}
            required
          />
        )}
        <PasswordField
          label={mode === 'recover' ? 'Contraseña nueva' : 'Contraseña'}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={isNew ? 'Al menos 8 caracteres. Mejor una frase que solo tú recuerdes.' : undefined}
          disabled={busy}
          data-autofocus={knownEmail ? true : undefined}
          required
        />
        {isNew && <StrengthMeter password={password} />}
        {isNew && (
          <PasswordField
            label="Repite la contraseña"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            error={repeatError}
            disabled={busy}
            required
          />
        )}

        {error && (
          <p className="cloud-error" role="alert">
            {error}
          </p>
        )}

        {mode === 'signup' && (
          <p className="cloud-lead cloud-lead--quiet">
            <Lock aria-hidden="true" />
            <span>
              Tus datos se cifran en tu dispositivo antes de salir de él. Al crear la cuenta recibirás un <strong>código de recuperación</strong>: guárdalo, es lo
              único que te deja entrar si olvidas la contraseña.
            </span>
          </p>
        )}

        <div className="cloud-switch">
          {mode !== 'login' && !knownEmail && (
            <button type="button" className="link-btn" onClick={() => switchTo('login')} disabled={busy}>
              Ya tengo cuenta: iniciar sesión
            </button>
          )}
          {mode === 'login' && !knownEmail && (
            <button type="button" className="link-btn" onClick={() => switchTo('signup')} disabled={busy}>
              No tengo cuenta: crear una
            </button>
          )}
          {mode !== 'recover' && (
            <button type="button" className="link-btn" onClick={() => switchTo('recover')} disabled={busy}>
              He olvidado la contraseña
            </button>
          )}
          {mode === 'recover' && knownEmail && (
            <button type="button" className="link-btn" onClick={() => switchTo('login')} disabled={busy}>
              Volver a iniciar sesión
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

export default AuthSheet;
