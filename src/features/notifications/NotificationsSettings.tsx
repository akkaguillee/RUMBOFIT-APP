import { BellRing, Send, Share, SquarePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useModules } from '@/db/hooks';
import type { Profile } from '@/domain/types';
import { Button } from '@/ui/Button';
import { Switch } from '@/ui/Switch';
import { toast, toastError } from '@/ui/toast';
import { DayPicker } from '../onboarding/PrefControls';
import { disable, enable, loadSettings, permission, reminderAllowed, sendTest, support, update, type NotifySettings, type Reminder } from './push';
import './notifications.css';

const LABELS: Record<string, { title: string; text: string }> = {
  train: { title: 'Entreno', text: 'Tus días de entreno, con la rutina que toca.' },
  'water-am': { title: 'Agua · mañana', text: 'Cuánto llevas y cuánto te falta.' },
  'water-pm': { title: 'Agua · tarde', text: 'Un último empujón al objetivo.' },
  weigh: { title: 'Pesaje', text: 'Mismo día y hora, para una tendencia fiable.' },
  rumbi: { title: 'Mensaje de Rumbi', text: 'Una frase para arrancar con ganas.' },
  'coach-am': { title: 'Rumbi te escribe · mañana', text: 'Te pregunta qué tal has dormido; tocas y le contestas en el chat.' },
  'coach-pm': { title: 'Rumbi te escribe · tarde', text: 'Te pregunta por tu entreno o tu día; tocas y le contestas en el chat.' },
  review: { title: 'Revisión semanal', text: 'Cómo ha ido la semana, en un minuto.' },
};

/** Perfil › Avisos de Rumbi: real push notifications on this device. */
export function NotificationsSettings({ profile }: { profile: Profile }) {
  const modules = useModules();
  const [s, setS] = useState<NotifySettings>(() => loadSettings(profile.trainingDays));
  const [busy, setBusy] = useState<'enable' | 'test' | null>(null);
  const [perm, setPerm] = useState(permission);
  const where = support();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A section switched on or off above: the server gets the reminders that apply now.
  const modulesKey = Object.values(modules).join();
  const lastModules = useRef(modulesKey);
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  });
  useEffect(() => {
    if (lastModules.current === modulesKey) return;
    lastModules.current = modulesKey;
    if (latest.current.enabled) void update(latest.current).catch(toastError);
  }, [modulesKey]);

  // Changes go to the server a moment after the last one.
  const change = (next: NotifySettings) => {
    setS(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void update(next).catch(toastError), 600);
  };
  const setReminder = (id: string, patch: Partial<Reminder>) => change({ ...s, reminders: s.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  if (where === 'standalone-file') return <p className="t-small t-muted">En la versión de archivo no hay avisos: usa RUMBO desde su web.</p>;
  if (where === 'unsupported') return <p className="t-small t-muted">Este navegador no permite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados.</p>;
  if (where === 'install-ios')
    return (
      <div className="notif-ios">
        <p className="t-small" style={{ margin: 0 }}>
          En iPhone, Apple solo deja enviar avisos a las apps de la pantalla de inicio. Tres pasos y listo:
        </p>
        <ol className="notif-steps">
          <li>
            <Share aria-hidden="true" />
            <span>
              En Safari, toca <b>Compartir</b>.
            </span>
          </li>
          <li>
            <SquarePlus aria-hidden="true" />
            <span>
              Elige <b>Añadir a pantalla de inicio</b>.
            </span>
          </li>
          <li>
            <BellRing aria-hidden="true" />
            <span>Abre RUMBO desde su icono y vuelve aquí para activar los avisos.</span>
          </li>
        </ol>
      </div>
    );

  const shown = s.reminders.filter((r) => reminderAllowed(r.kind, modules));

  return (
    <div className="vstack" style={{ gap: 14 }}>
      <div className="notif-main">
        <div className="grow">
          <p className="notif-main__title">En este dispositivo</p>
          <p className="notif-main__text">
            {s.enabled && perm === 'granted'
              ? 'Activados en este dispositivo. Te llegan aunque RUMBO esté cerrada.'
              : perm === 'denied'
                ? 'Los avisos están bloqueados para RUMBO. Actívalos en los ajustes del teléfono o del navegador y vuelve aquí.'
                : 'Recordatorios y ánimos en tu teléfono, como cualquier app.'}
          </p>
        </div>
        <Switch
          checked={s.enabled && perm === 'granted'}
          label="Avisos de Rumbi"
          onChange={async (on) => {
            if (busy) return;
            setBusy('enable');
            try {
              const next = on ? await enable(s) : await disable(s);
              setS(next);
              if (on) toast('¡Avisos activados! Te escribo cuando toque.', { tone: 'success' });
            } catch (e) {
              toastError(e);
            } finally {
              setPerm(permission());
              setBusy(null);
            }
          }}
        />
      </div>

      {s.enabled && perm === 'granted' && (
        <>
          <ul className="notif-list">
            {shown.map((r) => {
              const label = LABELS[r.id] ?? { title: r.id, text: '' };
              const daysId = `notif-days-${r.id}`;
              return (
                <li key={r.id} className="notif-item" data-on={r.on}>
                  <div className="notif-item__head">
                    <div className="grow">
                      <p className="notif-item__title">{label.title}</p>
                      <p className="notif-item__text">{label.text}</p>
                    </div>
                    <Switch checked={r.on} label={label.title} onChange={(on) => setReminder(r.id, { on })} />
                  </div>
                  {r.on && (
                    <div className="notif-item__when">
                      <input
                        type="time"
                        className="input notif-time"
                        aria-label={`Hora de ${label.title}`}
                        value={r.time}
                        onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && setReminder(r.id, { time: e.target.value })}
                      />
                      <span id={daysId} className="sr-only">
                        Días de {label.title}
                      </span>
                      <DayPicker days={r.days} labelledBy={daysId} onChange={(days) => setReminder(r.id, { days })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Button
            variant="secondary"
            icon={<Send />}
            loading={busy === 'test'}
            onClick={async () => {
              setBusy('test');
              try {
                await sendTest();
                toast('Enviado. Te llegará en unos segundos.', { tone: 'success' });
              } catch (e) {
                toastError(e);
              } finally {
                setBusy(null);
              }
            }}
          >
            Probar un aviso ahora
          </Button>
          <p className="t-small t-muted" style={{ margin: 0 }}>
            El texto se escribe en tu teléfono con tus datos; al servidor solo le llega a qué hora avisarte. Pueden llegar con unos minutos de margen.
          </p>
        </>
      )}
    </div>
  );
}
