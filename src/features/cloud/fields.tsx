import { Check, Copy, Download, Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { passwordStrength } from '@/cloud/account';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { toast } from '@/ui/toast';

/** Password input with a show/hide toggle that keeps the caret where it was. */
export function PasswordField(props: Omit<ComponentProps<typeof TextField>, 'type' | 'suffix'>) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...props}
      type={shown ? 'text' : 'password'}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      fieldClassName="cloud-pw"
      suffix={
        <button type="button" className="cloud-pw__toggle" aria-label={shown ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={shown} onClick={() => setShown((s) => !s)}>
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      }
    />
  );
}

const STRENGTH = ['', 'Demasiado corta', 'Aceptable', 'Buena', 'Muy buena'] as const;

export function StrengthMeter({ password }: { password: string }) {
  const level = passwordStrength(password);
  if (!password) return null;
  return (
    <div className="cloud-strength" data-level={level} aria-live="polite">
      <span className="cloud-strength__bars" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} data-on={i <= level ? 'true' : undefined} />
        ))}
      </span>
      <span className="cloud-strength__label">Seguridad: {STRENGTH[level]}</span>
    </div>
  );
}

/** The recovery code, shown once, with ways to keep it. */
export function RecoveryCodeCard({ code, email }: { code: string; email: string }) {
  const [copied, setCopied] = useState(false);
  const groups = code.split('-');
  return (
    <div className="cloud-code">
      <p className="cloud-code__value" aria-label={`Código de recuperación: ${groups.join(', ')}`}>
        {groups.map((g, i) => (
          <span key={i}>{g}</span>
        ))}
      </p>
      <div className="grid-2">
        <Button
          variant="secondary"
          icon={copied ? <Check /> : <Copy />}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              toast('Código copiado');
            } catch {
              toast('No se ha podido copiar: selecciónalo y cópialo a mano.', { tone: 'error' });
            }
          }}
        >
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
        <Button
          variant="secondary"
          icon={<Download />}
          onClick={() => {
            const text = [
              'RUMBO · Código de recuperación',
              '',
              `Cuenta: ${email}`,
              `Código: ${code}`,
              `Creado: ${new Date().toLocaleString('es-ES')}`,
              '',
              'Sirve para entrar y poner una contraseña nueva si olvidas la tuya.',
              'Guárdalo en un lugar seguro y no lo compartas con nadie.',
              'Cuando lo uses o pidas uno nuevo, este dejará de funcionar.',
            ].join('\n');
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = 'rumbo-codigo-de-recuperacion.txt';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Descargar
        </Button>
      </div>
    </div>
  );
}

/** «I have saved it»: the sheet cannot be closed until it is ticked. */
export function SavedCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="cloud-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Lo he guardado en un lugar seguro</span>
    </label>
  );
}
