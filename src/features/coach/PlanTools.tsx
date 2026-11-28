import { ChevronRight, FileDown, FileUp, LayoutGrid, Printer, Undo2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useExerciseLibrary, useSetting } from '@/db/hooks';
import { useCoachMessages } from '@/db/repos/coach';
import { ACTIVE_PLAN_KEY, PLAN_UNDO_KEY, undoPlanChange, type ActivePlan, type PlanUndo } from '@/db/repos/plan';
import { Button } from '@/ui/Button';
import { toast, toastError } from '@/ui/toast';
import { Mascot } from '../mascot/Mascot';
import { exportCurrentPlan, printCurrentPlan } from './files';
import './coach.css';

/** The way into the coach from Entreno › Plan. */
export function CoachEntry({ hasPlan }: { hasPlan: boolean }) {
  const navigate = useNavigate();
  const messages = useCoachMessages();
  const talked = (messages?.length ?? 0) > 0;
  return (
    <button type="button" className="coach-entry" onClick={() => navigate(talked || hasPlan ? '/entreno/coach' : '/entreno/coach/plan')}>
      <Mascot expression="happy" size={52} />
      <span className="grow">
        <span className="coach-entry__eyebrow">Coach Rumbi</span>
        <span className="coach-entry__title">{hasPlan ? 'Habla con tu coach' : 'Crea tu plan con unas preguntas'}</span>
        <span className="coach-entry__text">
          {hasPlan ? 'Ajusta tu plan, analiza tus entrenos, importa o comparte un plan.' : 'Te propongo un plan completo, con el porqué de cada ejercicio. También puedes importar el tuyo.'}
        </span>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}

/** Import, export, print and undo for the weekly plan. */
export function PlanTools({ hasTemplates }: { hasTemplates: boolean }) {
  const navigate = useNavigate();
  const { resolve } = useExerciseLibrary();
  const [undo] = useSetting<PlanUndo | null>(PLAN_UNDO_KEY, null);
  const [active] = useSetting<ActivePlan | null>(ACTIVE_PLAN_KEY, null);
  return (
    <div className="plan-tools">
      {active && <p className="plan-tools__active">Plan activo: {active.name}</p>}
      <div className="plan-tools__row">
        <Button size="sm" variant="ghost" icon={<FileUp />} onClick={() => navigate('/entreno/coach?accion=importar')}>
          Importar
        </Button>
        {hasTemplates && (
          <>
            <Button
              size="sm"
              variant="ghost"
              icon={<FileDown />}
              onClick={async () => {
                try {
                  const how = await exportCurrentPlan();
                  if (how === 'downloaded') toast('Plan descargado como archivo de RUMBO');
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              Exportar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Printer />}
              onClick={async () => {
                try {
                  await printCurrentPlan(resolve);
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              PDF
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" icon={<LayoutGrid />} onClick={() => navigate('/entreno/coach?accion=inicio')}>
          Planes de inicio
        </Button>
        {undo && (
          <Button
            size="sm"
            variant="ghost"
            icon={<Undo2 />}
            onClick={async () => {
              if (await undoPlanChange()) toast(`Deshecho: ${undo.label.toLowerCase()}`, { tone: 'info' });
            }}
          >
            Deshacer
          </Button>
        )}
      </div>
    </div>
  );
}
