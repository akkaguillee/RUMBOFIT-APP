import { Check, RefreshCcw, RotateCcw, SwitchCamera, Timer, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addPhoto } from '@/db/repos/photos';
import { todayKey } from '@/domain/dates';
import { PHOTO_POSES, POSE_HINT, POSE_LABEL, type PhotoPose } from '@/domain/photos';
import type { BodyFigure } from '@/domain/types';
import { Button, IconButton } from '@/ui/Button';
import { toast, toastError } from '@/ui/toast';
import { useCamera } from '../food/useCamera';
import { SIL_BOX, SIL_FEET, SIL_HEAD, silhouetteFor } from './silhouettes';

/** Longest side of a saved photo (as photos from the gallery). */
const MAX_SIDE = 1080;
const RATIO = 3 / 4;
const PREFS_KEY = 'rumbo.photoCamera';

type Facing = 'environment' | 'user';
type Delay = 0 | 3 | 10;

function loadPrefs(): { facing: Facing; delay: Delay } {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as { facing?: Facing; delay?: Delay } | null;
    return { facing: p?.facing === 'user' ? 'user' : 'environment', delay: p?.delay === 3 || p?.delay === 10 ? p.delay : 0 };
  } catch {
    return { facing: 'environment', delay: 0 };
  }
}

/**
 * The frame as seen (the 3:4 centre of the preview), never mirrored: a photo
 * taken with the front camera matches one taken with the rear camera.
 */
function grab(video: HTMLVideoElement): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  let sw = vw;
  let sh = vh;
  if (vw / vh > RATIO) sw = vh * RATIO;
  else sh = vw / RATIO;
  const outH = Math.round(Math.min(MAX_SIDE, sh));
  const outW = Math.round(outH * RATIO);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no permite preparar la foto.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, outW, outH);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** A short beep for the self-timer (Web Audio; silent where it is not allowed). */
function beeper() {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    ctx = null;
  }
  return (high = false) => {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = high ? 1320 : 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (high ? 0.32 : 0.12));
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.35);
  };
}

/**
 * Progress photos with the camera: the four poses in turn (front, a side,
 * back, the other side), each with an outline to stand in and lines for the
 * head and the feet, so every session is framed the same, whether you take
 * them yourself (front camera and the self-timer) or someone takes them.
 * The camera is only used here and the photos stay on this device.
 */
export function PhotoCamera({ open, onClose, figure }: { open: boolean; onClose: () => void; figure: BodyFigure }) {
  if (!open) return null;
  return createPortal(<CameraFlow onClose={onClose} figure={figure} />, document.body);
}

function CameraFlow({ onClose, figure }: { onClose: () => void; figure: BodyFigure }) {
  const [prefs, setPrefs] = useState(loadPrefs);
  const { videoRef, status, retry, resume } = useCamera(true, prefs.facing);
  const [index, setIndex] = useState(0);
  const [shots, setShots] = useState<Partial<Record<PhotoPose, string>>>({});
  const [review, setReview] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [saving, setSaving] = useState(false);
  const timers = useRef<number[]>([]);
  const beep = useRef<ReturnType<typeof beeper> | null>(null);
  const pose = PHOTO_POSES[index]!;
  const sil = silhouetteFor(pose, figure);
  const mirrored = prefs.facing === 'user';
  const live = status === 'live';
  const taken = PHOTO_POSES.filter((p) => shots[p]).length;

  const setPref = (p: Partial<typeof prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* private mode: the choice lasts this session */
    }
  };

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => () => clearTimers(), []);

  // Escape closes; the page behind does not scroll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = overflow;
    };
  }, [onClose]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    try {
      setReview(grab(video));
      setFlash(true);
      timers.current.push(window.setTimeout(() => setFlash(false), 260));
      navigator.vibrate?.(30);
    } catch (e) {
      toastError(e);
    }
  };

  const shoot = () => {
    if (count || !live) return;
    beep.current ??= beeper();
    if (!prefs.delay) {
      capture();
      return;
    }
    clearTimers();
    for (let s = prefs.delay; s >= 1; s--) {
      timers.current.push(
        window.setTimeout(() => {
          setCount(s);
          beep.current?.(false);
        }, (prefs.delay - s) * 1000),
      );
    }
    timers.current.push(
      window.setTimeout(() => {
        setCount(0);
        beep.current?.(true);
        capture();
      }, prefs.delay * 1000),
    );
  };

  const cancelCount = () => {
    clearTimers();
    setCount(0);
  };

  const keep = () => {
    if (!review) return;
    const next = { ...shots, [pose]: review };
    setShots(next);
    setReview(null);
    const after = PHOTO_POSES.findIndex((p, i) => i > index && !next[p]);
    if (after >= 0) setIndex(after);
    else if (PHOTO_POSES.every((p) => next[p])) void save(next);
  };

  const save = async (all: Partial<Record<PhotoPose, string>>) => {
    const list = PHOTO_POSES.filter((p) => all[p]);
    if (!list.length) return;
    setSaving(true);
    try {
      const date = todayKey();
      for (const p of list) await addPhoto({ date, pose: p, image: all[p]! });
      toast(list.length === 4 ? '¡Las 4 fotos guardadas! Mismo encuadre, comparación justa.' : `${list.length} ${list.length === 1 ? 'foto guardada' : 'fotos guardadas'}`, { tone: 'success' });
      onClose();
    } catch (e) {
      toastError(e);
      setSaving(false);
    }
  };

  const problem =
    status === 'denied'
      ? 'RUMBO no tiene permiso para usar la cámara. Actívalo en los ajustes del navegador o del teléfono, o sube las fotos desde la galería.'
      : status === 'unavailable'
        ? 'Este dispositivo o navegador no ofrece cámara aquí. Puedes subir las fotos desde la galería.'
        : status === 'busy'
          ? 'Otra app está usando la cámara. Ciérrala y vuelve a probar.'
          : status === 'error'
            ? 'No se ha podido abrir la cámara.'
            : null;

  return (
    <div className="pcam" role="dialog" aria-modal="true" aria-label={`Fotos de progreso: ${POSE_LABEL[pose]}, ${index + 1} de 4`}>
      <header className="pcam__top">
        <IconButton label="Cerrar la cámara" onClick={onClose} className="pcam__btn">
          <X />
        </IconButton>
        <div className="pcam__title">
          <p className="pcam__step">
            {index + 1} de 4 · <b>{POSE_LABEL[pose]}</b>
          </p>
        </div>
        <button
          type="button"
          className="pcam__chip"
          aria-label={prefs.delay ? `Temporizador: ${prefs.delay} segundos. Cambiar` : 'Temporizador apagado. Encender'}
          onClick={() => setPref({ delay: prefs.delay === 0 ? 3 : prefs.delay === 3 ? 10 : 0 })}
        >
          <Timer aria-hidden="true" /> {prefs.delay ? `${prefs.delay} s` : 'No'}
        </button>
        <IconButton label={mirrored ? 'Usar la cámara trasera' : 'Usar la cámara frontal'} onClick={() => setPref({ facing: mirrored ? 'environment' : 'user' })} className="pcam__btn">
          <SwitchCamera />
        </IconButton>
      </header>

      <div className="pcam__stage">
        <div className="pcam__frame" data-flash={flash || undefined}>
          {/* The preview stays mounted (the camera stream is attached to it once); the photo to review goes on top. */}
          <video ref={videoRef} className="pcam__video" data-mirror={mirrored || undefined} playsInline muted autoPlay aria-hidden="true" />
          {review ? (
            <img src={review} alt={`Foto de ${POSE_LABEL[pose].toLowerCase()}`} className="pcam__review" />
          ) : (
            <>
              <svg className="pcam__guide" viewBox={`0 0 ${SIL_BOX.w} ${SIL_BOX.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                <line className="pcam__axis" x1={SIL_BOX.w / 2} x2={SIL_BOX.w / 2} y1={0} y2={SIL_BOX.h} />
                <line className="pcam__level" x1={-400} x2={600} y1={SIL_HEAD} y2={SIL_HEAD} />
                <line className="pcam__level" x1={-400} x2={600} y1={SIL_FEET} y2={SIL_FEET} />
                {/* The side outlines face the way the body will in the preview (which mirrors the front camera). */}
                <g transform={sil.mirror !== mirrored ? `translate(${SIL_BOX.w} 0) scale(-1 1)` : undefined}>
                  <path className="pcam__sil" d={sil.d} />
                  {sil.inner && <path className="pcam__sil-inner" d={sil.inner} />}
                </g>
              </svg>
              <span className="pcam__tag pcam__tag--head">Cabeza aquí</span>
              <span className="pcam__tag pcam__tag--feet">Pies aquí</span>
              {!live && (
                <div className="pcam__overlay">
                  {problem ? (
                    <>
                      <p>{problem}</p>
                      {status !== 'denied' && status !== 'unavailable' && (
                        <Button size="sm" variant="secondary" icon={<RefreshCcw />} onClick={retry}>
                          Reintentar
                        </Button>
                      )}
                    </>
                  ) : status === 'paused' ? (
                    <Button size="sm" onClick={() => void resume()}>
                      Toca para ver la cámara
                    </Button>
                  ) : (
                    <p>Abriendo la cámara…</p>
                  )}
                </div>
              )}
              {count > 0 && (
                <button type="button" className="pcam__count" onClick={cancelCount} aria-label={`Foto en ${count}. Tocar para cancelar`}>
                  {count}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <p className="pcam__hint" aria-live="polite">
        {review ? '¿Sales entero y dentro de la silueta? Si no, repítela.' : `${POSE_HINT[pose]} Cuerpo entero, a unos 2–3 metros, con la cabeza y los pies en sus líneas.`}
      </p>

      <footer className="pcam__bottom">
        <ol className="pcam__dots" aria-label="Posturas">
          {PHOTO_POSES.map((p, i) => (
            <li key={p}>
              <button
                type="button"
                className="pcam__dot"
                data-on={i === index || undefined}
                data-done={shots[p] ? true : undefined}
                aria-current={i === index ? 'step' : undefined}
                aria-label={`${POSE_LABEL[p]}${shots[p] ? ', hecha' : ''}`}
                onClick={() => {
                  cancelCount();
                  setReview(null);
                  setIndex(i);
                }}
              >
                {shots[p] ? <img src={shots[p]} alt="" /> : <span>{POSE_LABEL[p]}</span>}
              </button>
            </li>
          ))}
        </ol>
        {review ? (
          <div className="pcam__actions">
            <Button variant="secondary" icon={<RotateCcw />} onClick={() => setReview(null)}>
              Repetir
            </Button>
            <Button icon={<Check />} onClick={keep} loading={saving}>
              {PHOTO_POSES.some((p, i) => i !== index && !shots[p]) ? 'Siguiente' : 'Guardar las fotos'}
            </Button>
          </div>
        ) : (
          <div className="pcam__actions">
            <Button variant="ghost" disabled={!taken || saving} loading={saving} onClick={() => void save(shots)}>
              {taken ? `Guardar ${taken}` : 'Guardar'}
            </Button>
            <button type="button" className="pcam__shutter" disabled={!live || count > 0} onClick={shoot} aria-label={prefs.delay ? `Hacer la foto en ${prefs.delay} segundos` : 'Hacer la foto'}>
              <span />
            </button>
            <Button
              variant="ghost"
              onClick={() => {
                cancelCount();
                setIndex((i) => (i + 1) % PHOTO_POSES.length);
              }}
            >
              Saltar
            </Button>
          </div>
        )}
        <p className="pcam__privacy">La cámara solo se usa aquí y las fotos se quedan en tu dispositivo.</p>
      </footer>
    </div>
  );
}
