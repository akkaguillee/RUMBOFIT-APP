import { motion } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import { useProfile } from '@/db/hooks';
import { Loader } from '@/ui/Loader';
import { riseVariants } from '@/ui/motion';
import { Page, PageHead } from '@/ui/Page';
import { TabPanel } from '@/ui/TabPanel';
import { Segmented } from '@/ui/Segmented';
import { ExercisesPanel } from './ExercisesPanel';
import { HistoryPanel } from './HistoryPanel';
import { PlanPanel } from './PlanPanel';
import { JournalPanel } from './JournalPanel';
import { StatsPanel } from './StatsPanel';
import { TemplatesPanel } from './TemplatesPanel';
import './training.css';

const TABS = [
  { value: 'plan', label: 'Plan' },
  { value: 'historial', label: 'Historial' },
  { value: 'diario', label: 'Diario' },
  { value: 'ejercicios', label: 'Ejercicios' },
  { value: 'plantillas', label: 'Plantillas' },
  { value: 'stats', label: 'Estadísticas' },
] as const;

type Tab = (typeof TABS)[number]['value'];

export default function TrainingPage() {
  const profile = useProfile();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'plan') as Tab;
  if (!profile) return <Loader />;
  return (
    <Page>
      <PageHead eyebrow="Entrenamiento" display="Entreno" title="Tu entrenamiento" subtitle="Planifica, registra cada serie y mira cómo progresas." />
      <motion.div variants={riseVariants} style={{ marginBottom: 20 }}>
        <Segmented
          mode="tabs"
          idPrefix="training"
          label="Secciones de entrenamiento"
          options={[...TABS]}
          value={tab}
          onChange={(v) => setParams(v === 'plan' ? {} : { tab: v }, { replace: true })}
          block
        />
      </motion.div>
      <TabPanel tab={tab} idPrefix="training">
        {tab === 'plan' && <PlanPanel profile={profile} />}
        {tab === 'historial' && <HistoryPanel profile={profile} />}
        {tab === 'ejercicios' && <ExercisesPanel />}
        {tab === 'plantillas' && <TemplatesPanel />}
        {tab === 'diario' && <JournalPanel />}
        {tab === 'stats' && <StatsPanel profile={profile} />}
      </TabPanel>
    </Page>
  );
}
