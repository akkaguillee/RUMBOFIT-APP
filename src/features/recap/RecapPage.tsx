import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Clapperboard, Download, ImageIcon, Share, Sparkles, Trophy } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTheme } from '@/app/theme';
import { db } from '@/db/db';
import { makeResolver } from '@/db/sync';
import { formatMinutes } from '@/domain/dates';
import { buildRecap, recapPeriod, shiftPeriod, type RecapKind, type RecapPeriod } from '@/domain/recap';
import { formatInt, formatNumber } from '@/domain/units';
import { Button, IconButton } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { GlassCard } from '@/ui/GlassCard';
import { Loader } from '@/ui/Loader';
import { riseVariants } from '@/ui/motion';
import { Page, PageHead } from '@/ui/Page';
import { Segmented } from '@/ui/Segmented';
import { toast, toastError } from '@/ui/toast';
import { useToday } from '@/ui/useToday';
import { drawStory, recordStory, storyBlob, videoFormat } from './story';
import './recap.css';

const KINDS = [
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
] as const;

const slug = (p: RecapPeriod) => p.title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

/** The month or the year in numbers, and an image to share it. */
export default function RecapPage() {
  const today = useToday();
  const { accent } = useTheme();
  const [kind, setKind] = useState<RecapKind>('month');
  const [offset, setOffset] = useState(0);
  const period = useMemo(() => shiftPeriod(recapPeriod(kind, today), offset), [kind, today, offset]);
  const data = useLiveQuery(async () => {
    const [workouts, weights, water, steps, snapshots, profile, custom] = await Promise.all([
      db.workouts.where('status').equals('completed').toArray(),
      db.weights.toArray(),
      db.water.toArray(),
      db.steps.toArray(),
      db.snapshots.toArray(),
      db.profile.get('me'),
      db.exercises.toArray(),
    ]);
    return { workouts, weights, water, steps, snapshots, profile, resolve: makeResolver(custom) };
  }, []);
  const recap = useMemo(() => (data ? buildRecap(period, data) : null), [data, period]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<{ key: string; url: string } | null>(null);
  const key = `${period.from}:${period.kind}:${accent}:${recap?.sessions ?? 0}:${recap?.volumeKg ?? 0}`;
  const canRecord = useMemo(() => videoFormat() !== null, []);
  const [video, setVideo] = useState<{ key: string; progress: number; file?: File; url?: string } | null>(null);

  useEffect(() => {
    if (!recap || !recap.sessions || !canvasRef.current) return;
    let live = true;
    const canvas = canvasRef.current;
    drawStory(canvas, recap, accent)
      .then(() => storyBlob(canvas))
      .then((blob) => {
        if (!live) return;
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old.url);
          return { key, url: URL.createObjectURL(blob) };
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [recap, accent, key]);

  if (!recap) return <Loader />;
  const ready = preview?.key === key ? preview : null;
  const clip = video?.key === key ? video : null;
  const recording = !!clip && !clip.file;
  const name = `rumbo-resumen-${slug(period)}`;

  /** The share sheet where it takes files; a download otherwise. */
  const shareFile = async (file: File, url: string) => {
    try {
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: `Mi ${period.short} en RUMBO` }).catch((e: unknown) => {
          if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
        });
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast(file.type.startsWith('video') ? 'Vídeo descargado' : 'Imagen descargada', { tone: 'success' });
    } catch (e) {
      toastError(e);
    }
  };
  const shareImage = async () => {
    if (!ready) return;
    const blob = await (await fetch(ready.url)).blob();
    await shareFile(new File([blob], `${name}.png`, { type: 'image/png' }), ready.url);
  };
  const makeVideo = async () => {
    if (recording) return;
    // The canvas is shown while it records: the person watches the video being made.
    flushSync(() => setVideo((old) => {
      if (old?.url) URL.revokeObjectURL(old.url);
      return { key, progress: 0 };
    }));
    try {
      const out = await recordStory(liveRef.current!, recap, accent, (p) => setVideo((v) => (v && v.key === key && !v.file ? { ...v, progress: p } : v)));
      const file = new File([out.blob], `${name}.${out.ext}`, { type: out.blob.type });
      setVideo({ key, progress: 1, file, url: URL.createObjectURL(file) });
    } catch (e) {
      setVideo(null);
      toastError(e);
    }
  };

  const isCurrent = offset === 0;
  return (
    <Page>
      <PageHead eyebrow="Resumen" title={`Tu ${kind === 'month' ? period.short : `año ${period.short}`}`} subtitle="Tus números, sin inventar nada, y una imagen para compartirlos." />
      <motion.div className="recap-controls" variants={riseVariants}>
        <Segmented
          label="Periodo"
          options={[...KINDS]}
          value={kind}
          onChange={(k) => {
            setKind(k);
            setOffset(0);
          }}
        />
        <div className="recap-nav">
          <IconButton label={kind === 'month' ? 'Mes anterior' : 'Año anterior'} onClick={() => setOffset((o) => o - 1)}>
            <ChevronLeft />
          </IconButton>
          <span className="recap-nav__label">{period.title}</span>
          <IconButton label={kind === 'month' ? 'Mes siguiente' : 'Año siguiente'} onClick={() => setOffset((o) => o + 1)} disabled={isCurrent}>
            <ChevronRight />
          </IconButton>
        </div>
      </motion.div>

      {!recap.sessions ? (
        <GlassCard>
          <EmptyState icon={<Sparkles />} title="Aquí aún no hay entrenos" text={`Cuando registres sesiones en ${period.title}, verás aquí tu resumen y podrás compartirlo.`} />
        </GlassCard>
      ) : (
        <div className="recap-layout">
          <GlassCard className="recap-story">
            <div className="recap-story__frame">
              <canvas ref={liveRef} className="recap-story__live" hidden={!recording} aria-hidden="true" />
              {clip?.url ? (
                <video src={clip.url} autoPlay loop muted playsInline aria-label={`Vídeo del resumen de ${period.title}`} />
              ) : recording ? null : ready ? (
                <img src={ready.url} alt={`Resumen de ${period.title} para compartir`} />
              ) : (
                <div className="recap-story__loading">Preparando la imagen…</div>
              )}
            </div>
            {recording && (
              <div className="recap-progress" role="status">
                <span className="recap-progress__bar" style={{ width: `${Math.round(clip!.progress * 100)}%` }} />
                <span className="recap-progress__label">Creando tu vídeo… {Math.round(clip!.progress * 100)} %</span>
              </div>
            )}
            <div className="vstack" style={{ gap: 8 }}>
              {canRecord &&
                (clip?.file && clip.url ? (
                  <>
                    <Button block icon={<Share />} onClick={() => void shareFile(clip.file!, clip.url!)}>
                      Compartir vídeo
                    </Button>
                    <a className="btn btn--ghost btn--block" href={clip.url} download={clip.file.name}>
                      <Download aria-hidden="true" /> Descargar vídeo
                    </a>
                  </>
                ) : (
                  <Button block icon={<Clapperboard />} loading={recording} disabled={!ready} onClick={() => void makeVideo()}>
                    {recording ? 'Creando vídeo…' : 'Crear vídeo animado'}
                  </Button>
                ))}
              <div className="recap-image-actions">
                <Button variant={canRecord ? 'ghost' : 'primary'} block={!canRecord} icon={canRecord ? <ImageIcon /> : <Share />} disabled={!ready || recording} onClick={() => void shareImage()}>
                  Compartir imagen
                </Button>
                {ready && !recording && (
                  <a className="btn btn--ghost" href={ready.url} download={`${name}.png`}>
                    <Download aria-hidden="true" /> Descargar imagen
                  </a>
                )}
              </div>
            </div>
          </GlassCard>

          <div className="vstack">
            <div className="stat-tiles">
              <Tile label="Sesiones" value={formatInt(recap.sessions)} foot={`${recap.trainingDays} ${recap.trainingDays === 1 ? 'día' : 'días'} entrenando`} />
              <Tile label="Tiempo" value={formatMinutes(recap.totalSec)} foot={`Mejor semana: ${recap.bestWeek} ${recap.bestWeek === 1 ? 'sesión' : 'sesiones'}`} />
              <Tile label="Volumen" value={`${formatInt(recap.volumeKg)} kg`} foot={`${formatInt(recap.sets)} series`} />
              <Tile label="Récords" value={formatInt(recap.records.length)} foot="mejoras sobre lo anterior" />
            </div>
            <GlassCard aria-labelledby="recap-top">
              <h2 id="recap-top" className="card__title" style={{ marginBottom: 10 }}>
                Lo más destacado
              </h2>
              <ul className="recap-list">
                {recap.topExercises[0] && (
                  <li>
                    <span>Ejercicio estrella</span>
                    <b>
                      {recap.topExercises[0].name} · {recap.topExercises[0].sets} series
                    </b>
                  </li>
                )}
                {recap.topMuscles.length > 0 && (
                  <li>
                    <span>Lo que más trabajaste</span>
                    <b>{recap.topMuscles.map((m) => m.label).join(' · ')}</b>
                  </li>
                )}
                {recap.favoriteDay && (
                  <li>
                    <span>Tu día favorito</span>
                    <b>{recap.favoriteDay}</b>
                  </li>
                )}
                {recap.weight && (
                  <li>
                    <span>Peso</span>
                    <b>
                      {formatNumber(recap.weight.first, 1)} → {formatNumber(recap.weight.last, 1)} kg ({recap.weight.change > 0 ? '+' : recap.weight.change < 0 ? '−' : ''}
                      {formatNumber(Math.abs(recap.weight.change), 1)})
                    </b>
                  </li>
                )}
                {(recap.waterDays > 0 || recap.stepsDays > 0) && (
                  <li>
                    <span>Objetivos cumplidos</span>
                    <b>
                      Agua {recap.waterDays} {recap.waterDays === 1 ? 'día' : 'días'} · Pasos {recap.stepsDays} {recap.stepsDays === 1 ? 'día' : 'días'}
                    </b>
                  </li>
                )}
              </ul>
            </GlassCard>
            {recap.records.length > 0 && (
              <GlassCard aria-labelledby="recap-prs">
                <h2 id="recap-prs" className="card__title" style={{ marginBottom: 10 }}>
                  <Trophy aria-hidden="true" /> Récords del periodo
                </h2>
                <ul className="recap-list">
                  {recap.records.map((p) => (
                    <li key={p.name}>
                      <span>{p.name}</span>
                      <b>
                        {formatNumber(p.kg, p.kg % 1 ? 1 : 0)} kg × {p.reps}
                      </b>
                    </li>
                  ))}
                </ul>
                <p className="t-small t-muted" style={{ marginTop: 8 }}>
                  Series más pesadas que todo lo registrado antes del periodo.
                </p>
              </GlassCard>
            )}
          </div>
        </div>
      )}
      <canvas ref={canvasRef} hidden aria-hidden="true" />
    </Page>
  );
}

function Tile({ label, value, foot }: { label: string; value: string; foot: string }) {
  return (
    <div className="glass stat-tile">
      <div className="stat">
        <span className="stat__label">{label}</span>
        <span className="stat__value">{value}</span>
      </div>
      <p className="t-small stat-tile__foot">{foot}</p>
    </div>
  );
}
