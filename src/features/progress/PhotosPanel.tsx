import { Camera, Columns2, FileDown, ImagePlus, Lock, ScanLine, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { usePhotos, useProfile } from '@/db/hooks';
import { addPhoto, deletePhoto } from '@/db/repos/photos';
import { diffDays, formatDate, todayKey } from '@/domain/dates';
import { PHOTO_POSES, POSE_LABEL, type PhotoPose } from '@/domain/photos';
import { figureFor } from '@/domain/training/anatomy';
import type { ProgressPhoto } from '@/domain/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { SelectField, TextField } from '@/ui/Field';
import { GlassCard } from '@/ui/GlassCard';
import { Segmented } from '@/ui/Segmented';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { progressPhotoFromFile } from '../profile/photo';
import { PhotoCamera } from './PhotoCamera';
import { PhotosPdfSheet } from './PhotosPdfSheet';

type Pose = PhotoPose;
const POSES: { value: Pose; label: string }[] = PHOTO_POSES.map((value) => ({ value, label: POSE_LABEL[value] }));
const poseLabel = (p: Pose) => POSE_LABEL[p];

/**
 * Progresos › Fotos: progress photos by date and pose, and a before/after
 * comparison with a slider. They stay on this device: never synced, never
 * sent anywhere (they only travel inside backups the person exports).
 */
export function PhotosPanel() {
  const photos = usePhotos();
  const profile = useProfile();
  const [camera, setCamera] = useState(false);
  const [exporting, setExporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pose, setPose] = useState<Pose>('front');
  const [date, setDate] = useState(todayKey());
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<ProgressPhoto | null>(null);
  const [removing, setRemoving] = useState<ProgressPhoto | null>(null);

  const ofPose = useMemo(() => (photos ?? []).filter((p) => p.pose === pose), [photos, pose]);
  const [beforeId, setBeforeId] = useState<number | null>(null);
  const [afterId, setAfterId] = useState<number | null>(null);
  const before = ofPose.find((p) => p.id === beforeId) ?? ofPose[0];
  const after = ofPose.find((p) => p.id === afterId) ?? ofPose[ofPose.length - 1];
  const [split, setSplit] = useState(50);
  const byDate = useMemo(() => {
    const m = new Map<string, ProgressPhoto[]>();
    for (const p of [...(photos ?? [])].reverse()) m.set(p.date, [...(m.get(p.date) ?? []), p]);
    return [...m.entries()];
  }, [photos]);

  return (
    <div className="vstack">
      <GlassCard aria-labelledby="ph-add">
        <h2 id="ph-add" className="card__title">
          <Camera aria-hidden="true" /> Hacer tus fotos
        </h2>
        <p className="t-small" style={{ marginTop: 0 }}>
          Las 4 posturas (frente, lado, espalda y otro lado) con una silueta para colocarte siempre igual. Con temporizador si te las haces tú.
        </p>
        <Button icon={<ScanLine />} block onClick={() => setCamera(true)}>
          Hacer las fotos con la cámara
        </Button>
        <p className="photo-privacy">
          <Lock aria-hidden="true" />
          Se guardan solo en este dispositivo: no se sincronizan con tu cuenta ni se envían a ningún sitio. Solo salen en las copias de seguridad que tú exportes.
        </p>
        <p className="t-eyebrow photo-or">O sube una foto de la galería</p>
        <div className="photo-add">
          <Segmented label="Postura" options={POSES} value={pose} onChange={setPose} block />
          <TextField label="Fecha" type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} />
          <Button variant="secondary" icon={<ImagePlus />} loading={busy} onClick={() => fileRef.current?.click()}>
            Subir de la galería
          </Button>
        </div>
        <p className="t-small t-muted">Para comparar bien: misma luz, misma distancia y la misma ropa.</p>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setBusy(true);
            try {
              const image = await progressPhotoFromFile(f);
              await addPhoto({ date, pose, image });
              setAfterId(null);
              toast(`Foto de ${poseLabel(pose).toLowerCase()} guardada`, { tone: 'success' });
            } catch (err) {
              toastError(err);
            } finally {
              setBusy(false);
            }
          }}
        />
      </GlassCard>

      <GlassCard aria-labelledby="ph-cmp">
        <h2 id="ph-cmp" className="card__title">
          <Columns2 aria-hidden="true" /> Antes y después
        </h2>
        <Segmented label="Postura que comparar" options={POSES} value={pose} onChange={setPose} block />
        {ofPose.length < 2 ? (
          <p className="t-small t-muted photo-empty">
            {ofPose.length ? `Añade otra foto de ${poseLabel(pose).toLowerCase()} para compararlas.` : `Aún no hay fotos de ${poseLabel(pose).toLowerCase()}.`}
          </p>
        ) : (
          <>
            <div className="photo-pick">
              <SelectField
                label="Antes"
                value={String(before!.id)}
                onChange={(e) => setBeforeId(Number(e.target.value))}
                options={ofPose.map((p) => ({ value: String(p.id), label: formatDate.long(p.date) }))}
              />
              <SelectField
                label="Después"
                value={String(after!.id)}
                onChange={(e) => setAfterId(Number(e.target.value))}
                options={ofPose.map((p) => ({ value: String(p.id), label: formatDate.long(p.date) }))}
              />
            </div>
            <div className="photo-compare" style={{ ['--split' as string]: `${split}%` }}>
              <img src={before!.image} alt={`Antes: ${formatDate.long(before!.date)}`} className="photo-compare__img" />
              <img src={after!.image} alt={`Después: ${formatDate.long(after!.date)}`} className="photo-compare__img photo-compare__after" />
              <span className="photo-compare__line" aria-hidden="true" />
              <span className="photo-compare__tag photo-compare__tag--l">Antes</span>
              <span className="photo-compare__tag photo-compare__tag--r">Después</span>
              <input
                type="range"
                min={0}
                max={100}
                value={split}
                onChange={(e) => setSplit(Number(e.target.value))}
                className="photo-compare__range"
                aria-label="Deslizar para comparar antes y después"
              />
            </div>
            <p className="t-small t-muted">
              {Math.abs(diffDays(after!.date, before!.date))} días entre las dos fotos.
            </p>
          </>
        )}
      </GlassCard>

      {byDate.length > 0 && (
        <GlassCard aria-labelledby="ph-pdf">
          <h2 id="ph-pdf" className="card__title">
            <FileDown aria-hidden="true" /> Tu evolución en PDF
          </h2>
          <p className="t-small" style={{ marginTop: 0 }}>
            Todas las fechas en que te has hecho fotos, el antes y el después de cada postura y tu peso de esos días, con Rumbi. Para guardarlo, imprimirlo o compartirlo.
          </p>
          <Button variant="secondary" icon={<FileDown />} block onClick={() => setExporting(true)}>
            Exportar PDF
          </Button>
        </GlassCard>
      )}

      {byDate.length > 0 && (
        <GlassCard aria-labelledby="ph-all">
          <h2 id="ph-all" className="card__title">
            Todas tus fotos
          </h2>
          <div className="vstack">
            {byDate.map(([d, list]) => (
              <section key={d} aria-label={formatDate.long(d)}>
                <p className="t-eyebrow photo-day">{formatDate.long(d)}</p>
                <div className="photo-grid">
                  {list.map((p) => (
                    <button key={p.id} type="button" className="photo-thumb" onClick={() => setViewing(p)} aria-label={`Ver la foto de ${poseLabel(p.pose).toLowerCase()} del ${formatDate.long(p.date)}`}>
                      <img src={p.image} alt="" loading="lazy" />
                      <span>{poseLabel(p.pose)}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </GlassCard>
      )}

      <Sheet
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing ? `${poseLabel(viewing.pose)} · ${formatDate.long(viewing.date)}` : ''}
        footer={
          <Button
            variant="ghost"
            block
            icon={<Trash2 />}
            style={{ color: 'var(--bad-text)' }}
            onClick={() => {
              setRemoving(viewing);
              setViewing(null);
            }}
          >
            Eliminar esta foto
          </Button>
        }
      >
        {viewing && <img src={viewing.image} alt={`${poseLabel(viewing.pose)} del ${formatDate.long(viewing.date)}`} className="photo-full" />}
      </Sheet>
      <PhotoCamera open={camera} onClose={() => setCamera(false)} figure={figureFor(profile)} />
      <PhotosPdfSheet open={exporting} onClose={() => setExporting(false)} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="¿Eliminar esta foto?"
        message="Se borrará de este dispositivo. No se puede deshacer."
        onConfirm={async () => {
          await deletePhoto(removing!.id!);
          toast('Foto eliminada');
        }}
      />
    </div>
  );
}
