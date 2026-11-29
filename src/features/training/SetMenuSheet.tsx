import { Check, Copy, Trash2 } from 'lucide-react';
import { useSetting } from '@/db/hooks';
import { EFFORT_SCALE_KEY, effortLine, effortTag, effortTone, KIND_INFO, RPE_LEVELS, type EffortScale } from '@/domain/training/effort';
import type { SetEntry, SetKind } from '@/domain/types';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';

const KINDS: SetKind[] = ['normal', 'warmup', 'drop', 'failure', 'rest_pause'];

interface Props {
  open: boolean;
  index: number;
  set?: SetEntry;
  scale: EffortScale;
  onClose: () => void;
  onChange: (patch: Partial<SetEntry>) => void;
  onCopy: () => void;
  onRemove: () => void;
}

/**
 * The set's own menu (tap its number): kind of set, effort as RPE or RIR
 * with a plain-language line per level, copy and delete.
 */
export function SetMenuSheet({ open, index, set, scale, onClose, onChange, onCopy, onRemove }: Props) {
  const [, setScale] = useSetting<EffortScale>(EFFORT_SCALE_KEY, 'rpe');
  const kind = set?.kind ?? 'normal';
  return (
    <Sheet open={open} onClose={onClose} title={`Serie ${index + 1}`} description="Tipo de serie, esfuerzo y opciones.">
      {set && (
        <div className="vstack setmenu">
          <fieldset className="setmenu__group">
            <legend className="field__label">Tipo</legend>
            <div className="chip-row chip-row--wrap" role="radiogroup" aria-label="Tipo de serie">
              {KINDS.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} className="chip" onClick={() => onChange({ kind: k === 'normal' ? undefined : k })}>
                  {KIND_INFO[k].short && <span className="setmenu__short">{KIND_INFO[k].short}</span>}
                  {KIND_INFO[k].label}
                </button>
              ))}
            </div>
            <p className="field__hint">{KIND_INFO[kind].help}</p>
          </fieldset>

          <fieldset className="setmenu__group">
            <legend className="field__label setmenu__legend">
              Esfuerzo
              <button type="button" className="link-btn" onClick={() => void setScale(scale === 'rpe' ? 'rir' : 'rpe')}>
                Usar {scale === 'rpe' ? 'RIR (repeticiones en reserva)' : 'RPE (esfuerzo percibido)'}
              </button>
            </legend>
            <div className="chip-row chip-row--wrap" role="radiogroup" aria-label={scale === 'rpe' ? 'RPE' : 'RIR'}>
              {RPE_LEVELS.map((r) => (
                <button key={r} type="button" role="radio" aria-checked={set.rpe === r} className="chip setmenu__eff" data-tone={effortTone(r)} onClick={() => onChange({ rpe: set.rpe === r ? undefined : r })}>
                  {effortTag(r, scale)}
                </button>
              ))}
            </div>
            <p className="field__hint">{set.rpe !== undefined ? effortLine(set.rpe) : 'Opcional: toca otra vez para quitarlo.'}</p>
          </fieldset>

          <div className="grid-2">
            <Button variant="secondary" icon={<Copy />} onClick={onCopy}>
              Copiar serie
            </Button>
            <Button variant="ghost" icon={<Trash2 />} onClick={onRemove} style={{ color: 'var(--bad-text)' }}>
              Eliminar serie
            </Button>
          </div>
          <Button block icon={<Check />} onClick={onClose}>
            Hecho
          </Button>
        </div>
      )}
    </Sheet>
  );
}
