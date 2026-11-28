import { Check, CloudDownload, Download, Merge } from 'lucide-react';
import { useState } from 'react';
import { resolveChoice } from '@/cloud/runtime';
import { downloadJson, exportAll } from '@/db/repos/data';
import { todayKey } from '@/domain/dates';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import '@/features/onboarding/prefs.css';
import './cloud.css';

type How = 'merge' | 'replace';

const OPTIONS: { id: How; icon: typeof Merge; label: string; desc: string }[] = [
  {
    id: 'merge',
    icon: Merge,
    label: 'Combinar (recomendado)',
    desc: 'Se suman los registros de los dos. Donde ambos tengan lo mismo (el perfil, la nota de un día, el plan de la semana) se queda la versión de tu cuenta.',
  },
  {
    id: 'replace',
    icon: CloudDownload,
    label: 'Usar solo los de mi cuenta',
    desc: 'Los datos de este dispositivo se sustituyen por los de tu cuenta.',
  },
];

/** Shown once, when signing in on a device that already had its own data. */
export function ChoiceSheet({ open, onLater }: { open: boolean; onLater: () => void }) {
  const [how, setHow] = useState<How>('merge');
  const [busy, setBusy] = useState(false);

  return (
    <Sheet
      open={open}
      onClose={onLater}
      locked={busy}
      title="Este dispositivo ya tiene datos"
      description="Tu cuenta ya guarda datos de otro dispositivo. ¿Qué hacemos con los de este?"
      footer={
        <div className="vstack" style={{ gap: 8 }}>
          <Button
            block
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await resolveChoice(how);
                toast(how === 'merge' ? 'Datos combinados. Ya está todo sincronizado.' : 'Listo: este dispositivo ya tiene los datos de tu cuenta.', { tone: 'success' });
              } catch (e) {
                toastError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Continuar
          </Button>
          <Button variant="ghost" block onClick={onLater} disabled={busy}>
            Decidir más tarde
          </Button>
        </div>
      }
    >
      <div className="vstack cloud-sheet">
        <div className="choice-list" role="radiogroup" aria-label="Qué hacer con los datos de este dispositivo">
          {OPTIONS.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={how === o.id} className="choice" onClick={() => setHow(o.id)} disabled={busy}>
              <span className="choice__icon">
                <o.icon aria-hidden="true" />
              </span>
              <span className="choice__text">
                <span className="choice__label">{o.label}</span>
                <span className="choice__desc">{o.desc}</span>
              </span>
              <span className="choice__check" aria-hidden="true">
                <Check />
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="link-btn"
          disabled={busy}
          onClick={async () => {
            try {
              downloadJson(await exportAll(), `rumbo-copia-${todayKey()}.json`);
              toast('Copia de este dispositivo descargada');
            } catch (e) {
              toastError(e);
            }
          }}
        >
          <Download aria-hidden="true" style={{ marginRight: 4 }} />
          Descargar antes una copia de este dispositivo
        </button>
      </div>
    </Sheet>
  );
}
