import {
  ArrowLeft,
  ArrowUp,
  ClipboardList,
  FileUp,
  LayoutGrid,
  MoreHorizontal,
  PencilLine,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useExerciseLibrary, useTemplates } from '@/db/hooks';
import { clearCoachChat, giveCoachConsent, useCoachConsent, useCoachMessages, withdrawCoachConsent } from '@/db/repos/coach';
import { isAskKey } from '@/domain/coach/asks';
import { CATEGORIES, NEVER_SENT } from '@/domain/coach/payload';
import type { CoachMessage } from '@/domain/coach/types';
import type { PlanProposal } from '@/domain/plan/proposal';
import { Button, IconButton } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { cx } from '@/ui/cx';
import { Loader } from '@/ui/Loader';
import { Sheet } from '@/ui/Sheet';
import { toast } from '@/ui/toast';
import { Mascot, type MascotHandle } from '../mascot/Mascot';
import { ChangesCard, DebriefCard } from './Cards';
import { debriefWorkout, lastWorkoutId, refinePlan, reviewPlan, rumbiAsks, sendChat, useAiAvailable, useCoachBusy } from './engine';
import { ImportSheet, StartersSheet } from './ImportSheets';
import { ProposalCard } from './ProposalCard';
import './coach.css';

type Action = { id: string; label: string; icon: LucideIcon; ai?: boolean };

const ACTIONS: Action[] = [
  { id: 'plan', label: 'Crear mi plan', icon: Wand2 },
  { id: 'review', label: 'Revisa mi plan', icon: ClipboardList, ai: true },
  { id: 'debrief', label: 'Analiza mi último entreno', icon: Stethoscope },
  { id: 'import', label: 'Importar un plan', icon: FileUp },
  { id: 'starters', label: 'Planes de inicio', icon: LayoutGrid },
];

export default function CoachPage() {
  const messages = useCoachMessages();
  const templates = useTemplates();
  const { resolve } = useExerciseLibrary();
  const ai = useAiAvailable();
  const consent = useCoachConsent();
  const busy = useCoachBusy();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const [refining, setRefining] = useState<PlanProposal | null>(null);
  // Deep links from other screens: ?accion=importar, ?accion=inicio, ?accion=analizar&entreno=12.
  const [importOpen, setImportOpen] = useState(() => params.get('accion') === 'importar');
  const [startersOpen, setStartersOpen] = useState(() => params.get('accion') === 'inicio');
  const [menuOpen, setMenuOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const reduce = useReducedMotion();

  const aiReady = !!ai && !!consent;
  const count = messages?.length ?? 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'end' });
  }, [count, busy?.label, reduce]);

  const handled = useRef(false);
  useEffect(() => {
    const action = params.get('accion');
    if (!action || ai === null || consent === undefined || handled.current) return;
    handled.current = true;
    const id = Number(params.get('entreno'));
    void (async () => {
      if (action === 'analizar') {
        const target = Number.isFinite(id) && id > 0 ? id : await lastWorkoutId();
        if (target) await debriefWorkout(target, aiReady);
      }
      setParams({}, { replace: true });
    })();
  }, [params, setParams, ai, aiReady, consent]);

  // «Rumbi te escribe»: from the notification, /entreno/coach?rumbi=<key> puts his question in the chat.
  const asked = useRef(false);
  useEffect(() => {
    const key = params.get('rumbi');
    if (!key || asked.current || ai === null || consent === undefined) return;
    asked.current = true;
    void (async () => {
      if (isAskKey(key)) await rumbiAsks(key);
      setParams({}, { replace: true });
      if (ai && consent) inputRef.current?.focus({ preventScroll: true });
    })();
  }, [params, setParams, ai, consent]);

  // Rumbi in the header: all ears while you type, over the moon every time he answers.
  const head = useRef<MascotHandle>(null);
  const lastLine = messages?.[messages.length - 1];
  const coachLine = lastLine?.role === 'coach' ? lastLine.id : undefined;
  const [cheered, setCheered] = useState<number | null | undefined>(null); // null: not looked yet
  const [excited, setExcited] = useState(false);
  if (messages !== undefined && coachLine !== cheered) {
    // The conversation as it was when the screen opened gets no fanfare; new answers do.
    if (cheered !== null && coachLine !== undefined) setExcited(true);
    setCheered(coachLine);
  }
  useEffect(() => {
    if (!excited) return;
    const hops = [0, 420].map((ms) => window.setTimeout(() => head.current?.poke('bounce'), ms));
    const done = window.setTimeout(() => setExcited(false), 1700);
    return () => [...hops, done].forEach((t) => window.clearTimeout(t));
  }, [excited]);
  const typing = aiReady && text.trim().length > 0;

  if (messages === undefined || templates === undefined || consent === undefined) return <Loader />;

  const run = async (id: string) => {
    switch (id) {
      case 'plan':
        navigate('/entreno/coach/plan');
        break;
      case 'review':
        await reviewPlan();
        break;
      case 'debrief': {
        const last = await lastWorkoutId();
        if (!last) toast('Aún no has terminado ningún entrenamiento. ¡Vamos a por el primero!', { tone: 'info' });
        else await debriefWorkout(last, aiReady);
        break;
      }
      case 'import':
        setImportOpen(true);
        break;
      case 'starters':
        setStartersOpen(true);
        break;
    }
  };

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    if (refining) {
      const p = refining;
      setRefining(null);
      await refinePlan(p, t);
    } else await sendChat(t);
  };

  const actions = ACTIONS.filter((a) => (a.ai ? aiReady && templates.length > 0 : true));

  return (
    <div className="coach">
      <header className="coach-head">
        <IconButton label="Volver a Entreno" onClick={() => navigate('/entreno')}>
          <ArrowLeft />
        </IconButton>
        <div className="coach-head__who">
          <Mascot expression={busy ? 'thinking' : 'happy'} state={busy ? undefined : excited ? 'excited' : typing ? 'listening' : undefined} handle={head} size={40} />
          <div>
            <h1 className="coach-head__name">Coach Rumbi</h1>
            <p className="coach-head__state">
              {busy ? (
                'Pensando…'
              ) : aiReady ? (
                <>
                  <Sparkles aria-hidden="true" /> Con IA
                </>
              ) : (
                <>
                  <ShieldCheck aria-hidden="true" /> En tu dispositivo
                </>
              )}
            </p>
          </div>
        </div>
        <IconButton label="Opciones del coach" onClick={() => setMenuOpen(true)}>
          <MoreHorizontal />
        </IconButton>
      </header>

      <div className="coach-thread" aria-live="polite">
        {count === 0 && <Welcome ai={aiReady} hasPlan={templates.length > 0} onAction={(id) => void run(id)} />}
        {messages.map((m) => (
          <Message
            key={m.id}
            m={m}
            resolve={resolve}
            canRefine={aiReady && !busy}
            onRefine={(p) => {
              setRefining(p);
              inputRef.current?.focus();
            }}
            onSuggest={(id) => void run(id)}
          />
        ))}
        <AnimatePresence>
          {busy && (
            <motion.div className="coach-msg coach-msg--coach" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <span className="coach-msg__avatar" aria-hidden="true">
                <Mascot expression="thinking" size={30} />
              </span>
              <div className="coach-bubble coach-bubble--typing" role="status">
                <span className="coach-typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {busy.label}
                {busy.seconds > 3 && <span className="coach-typing__time"> · {busy.seconds} s</span>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={endRef} />
      </div>

      <div className="coach-dock">
        {count > 0 && (
          <div className="coach-chips" role="toolbar" aria-label="Acciones rápidas">
            {actions.map((a) => (
              <button key={a.id} type="button" className="coach-chip pressable" disabled={!!busy} onClick={() => void run(a.id)}>
                <a.icon aria-hidden="true" />
                {a.label}
              </button>
            ))}
          </div>
        )}
        {refining && (
          <div className="coach-refining">
            <Wand2 aria-hidden="true" />
            <span className="grow">Ajustando «{refining.name}»: dime qué quieres cambiar.</span>
            <IconButton label="Cancelar ajuste" onClick={() => setRefining(null)}>
              <X />
            </IconButton>
          </div>
        )}
        {aiReady ? (
          <form
            className="coach-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              ref={inputRef}
              className="coach-compose__input"
              rows={1}
              maxLength={2000}
              value={text}
              placeholder={refining ? 'Por ejemplo: cambia la sentadilla por prensa y quita un día' : 'Pregúntame lo que quieras…'}
              aria-label="Mensaje para el coach"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <IconButton label="Enviar" type="submit" disabled={!text.trim() || !!busy} className="coach-compose__send">
              <ArrowUp />
            </IconButton>
          </form>
        ) : (
          <div className="coach-offline">
            <p style={{ margin: 0 }}>
              {ai === false
                ? 'El chat con IA aún no está activo. Crear, importar y analizar funcionan en tu dispositivo.'
                : ai === null
                  ? 'Comprobando el coach…'
                  : 'Para contestarle a Rumbi y chatear con él, activa el chat con IA y mira antes qué datos se envían.'}
            </p>
            {ai && (
              <Button size="sm" icon={<Sparkles />} onClick={() => setConsentOpen(true)}>
                Activar el chat con IA
              </Button>
            )}
          </div>
        )}
      </div>

      <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} ai={aiReady} onDone={() => undefined} />
      <StartersSheet open={startersOpen} onClose={() => setStartersOpen(false)} onDone={() => undefined} />

      <Sheet
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        title="Tu coach con IA"
        description="Para responderte, el coach envía estos datos, a través del servidor de RUMBO, al servicio de IA que usa (Claude, de Anthropic). Se usan para responderte y el servidor de RUMBO no los guarda."
      >
        <div className="vstack" style={{ gap: 14 }}>
          <ul className="coach-consent">
            {CATEGORIES.map((c) => (
              <li key={c.id}>
                <ShieldCheck aria-hidden="true" />
                <div>
                  <p className="coach-consent__title">{c.title}</p>
                  <p className="coach-consent__text">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="coach-consent__never">{NEVER_SENT}</p>
          <Button
            block
            icon={<Sparkles />}
            onClick={async () => {
              await giveCoachConsent();
              setConsentOpen(false);
              toast('¡Chat activado! Ya puedes contestarle a Rumbi.', { tone: 'success' });
              window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120);
            }}
          >
            Aceptar y activar el chat
          </Button>
          <Button block variant="ghost" onClick={() => setConsentOpen(false)}>
            Ahora no
          </Button>
          <p className="t-small" style={{ margin: 0, color: 'var(--text-3)', textAlign: 'center' }}>
            Puedes retirar el permiso cuando quieras desde el menú del coach (···).
          </p>
        </div>
      </Sheet>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Coach Rumbi" description="Tu coach de entrenamiento. Propone; tú decides qué se guarda.">
        <div className="vstack" style={{ gap: 10 }}>
          <Button
            variant="secondary"
            block
            icon={<PencilLine />}
            onClick={() => {
              setMenuOpen(false);
              navigate('/entreno/coach/plan?editar=1');
            }}
          >
            Editar mis respuestas
          </Button>
          <div className="coach-sees">
            <p className="coach-sees__title">
              <ShieldCheck aria-hidden="true" /> Qué ve el coach con IA
            </p>
            <ul>
              {CATEGORIES.map((c) => (
                <li key={c.id}>
                  <b>{c.title}.</b> {c.detail}
                </li>
              ))}
            </ul>
            <p className="coach-sees__never">{NEVER_SENT} El creador de planes, la importación de texto y el análisis sin IA funcionan en tu dispositivo y no envían nada.</p>
            {consent ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await withdrawCoachConsent();
                  setMenuOpen(false);
                  toast('Permiso retirado. El coach seguirá funcionando en tu dispositivo.', { tone: 'info' });
                }}
              >
                Retirar el permiso de envío
              </Button>
            ) : (
              ai && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Sparkles />}
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/entreno/coach/plan');
                  }}
                >
                  Activar el coach con IA
                </Button>
              )
            )}
          </div>
          <Button
            variant="ghost"
            block
            icon={<Trash2 />}
            style={{ color: 'var(--bad-text)' }}
            disabled={!count}
            onClick={() => {
              setMenuOpen(false);
              setClearOpen(true);
            }}
          >
            Borrar la conversación
          </Button>
        </div>
      </Sheet>
      <ConfirmDialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="¿Borrar la conversación?"
        message="Se borran los mensajes y las propuestas sin guardar. Tus rutinas, tu plan semanal y tus entrenamientos no se tocan."
        confirmLabel="Borrar"
        onConfirm={async () => {
          await clearCoachChat();
          toast('Conversación borrada', { tone: 'info' });
        }}
      />
    </div>
  );
}

function Welcome({ ai, hasPlan, onAction }: { ai: boolean; hasPlan: boolean; onAction: (id: string) => void }) {
  const tiles: (Action & { sub: string })[] = [
    { id: 'plan', label: 'Crear mi plan', icon: Wand2, sub: 'Unas preguntas y te propongo un plan completo, con el porqué de cada ejercicio.' },
    { id: 'import', label: 'Importar un plan', icon: FileUp, sub: 'Pega el plan que ya tienes o sube un archivo, y lo paso a RUMBO.' },
    { id: 'starters', label: 'Planes de inicio', icon: LayoutGrid, sub: 'Cuerpo completo, torso/pierna, 5×5, en casa…' },
  ];
  if (hasPlan) tiles.push({ id: 'debrief', label: 'Analiza mi último entreno', icon: Stethoscope, sub: 'Qué salió bien, qué vigilar y qué hacer la próxima vez.' });
  if (hasPlan && ai) tiles.push({ id: 'review', label: 'Revisa mi plan', icon: ClipboardList, sub: 'Comparo tu plan con lo que has entrenado y te propongo ajustes.' });
  return (
    <motion.div className="coach-welcome" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
      <Mascot expression="happy" size={88} />
      <h2 className="coach-welcome__title">¡Hola! Soy Rumbi, tu coach y tu colega</h2>
      <p className="coach-welcome__lead">
        Te ayudo a montar tu plan, a ajustarlo con lo que vas registrando y a exprimir cada sesión (energía tengo para los dos). Yo propongo; tú decides qué se guarda.
      </p>
      <div className="coach-welcome__tiles">
        {tiles.map((t) => (
          <button key={t.id} type="button" className={cx('coach-tile pressable', t.id === 'plan' && 'coach-tile--main')} onClick={() => onAction(t.id)}>
            <span className="coach-tile__icon" aria-hidden="true">
              <t.icon />
            </span>
            <span className="coach-tile__text">
              <span className="coach-tile__title">{t.label}</span>
              <span className="coach-tile__sub">{t.sub}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="coach-welcome__note">El coach organiza tu entrenamiento; no sustituye a un profesional sanitario. Si algo te duele, consulta con uno.</p>
    </motion.div>
  );
}

const SUGGEST_LABEL: Record<NonNullable<CoachMessage['suggest']>, { id: string; label: string }> = {
  create_plan: { id: 'plan', label: 'Crear un plan nuevo' },
  review_plan: { id: 'review', label: 'Revisar mi plan' },
  debrief_last: { id: 'debrief', label: 'Analizar mi último entreno' },
  import_plan: { id: 'import', label: 'Importar un plan' },
};

function Message({
  m,
  resolve,
  canRefine,
  onRefine,
  onSuggest,
}: {
  m: CoachMessage;
  resolve: Parameters<typeof ProposalCard>[0]['resolve'];
  canRefine: boolean;
  onRefine: (p: PlanProposal) => void;
  onSuggest: (id: string) => void;
}) {
  if (m.role === 'user') {
    return (
      <motion.div className="coach-msg coach-msg--user" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
        <div className={cx('coach-bubble coach-bubble--user', m.kind === 'intake' && 'coach-bubble--intake')}>
          {m.kind === 'intake' && <span className="coach-bubble__label">Mis respuestas</span>}
          {m.text}
        </div>
      </motion.div>
    );
  }
  const wide = (m.kind === 'plan' && !!m.proposal) || (m.kind === 'review' && !!m.changes?.length) || (m.kind === 'debrief' && !!m.debrief);
  return (
    <motion.div className="coach-msg coach-msg--coach" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}>
      <span className="coach-msg__avatar" aria-hidden="true">
        <Mascot expression={m.kind === 'error' ? 'concerned' : m.kind === 'debrief' ? 'proud' : 'happy'} size={30} />
      </span>
      <div className={cx('coach-msg__content', wide && 'coach-msg__content--wide')}>
        {m.text && (
          <div className={cx('coach-bubble', m.kind === 'error' && 'coach-bubble--error')}>
            {m.text}
            {m.offline && m.kind !== 'error' && <span className="coach-bubble__offline">Calculado en tu dispositivo</span>}
          </div>
        )}
        {m.kind === 'plan' && m.proposal && <ProposalCard message={m} resolve={resolve} canRefine={canRefine} onRefine={onRefine} />}
        {m.kind === 'review' && m.changes && m.changes.length > 0 && <ChangesCard message={m} resolve={resolve} />}
        {m.kind === 'debrief' && m.debrief && <DebriefCard debrief={m.debrief} />}
        {m.kind === 'adapt' && m.sessionChanges && m.sessionChanges.length > 0 && (
          <ul className="coach-adapt-list">
            {m.sessionChanges.map((c, i) => (
              <li key={i}>{c.why}</li>
            ))}
          </ul>
        )}
        {m.suggest && (
          <button type="button" className="coach-chip coach-chip--suggest pressable" onClick={() => onSuggest(SUGGEST_LABEL[m.suggest!].id)}>
            <Sparkles aria-hidden="true" />
            {SUGGEST_LABEL[m.suggest].label}
          </button>
        )}
      </div>
    </motion.div>
  );
}
