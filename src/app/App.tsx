import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useModules, useProfile } from '@/db/hooks';
import { syncAchievements } from '@/db/sync';
import type { Profile } from '@/domain/types';
import { UnlockCelebration } from '@/features/milestones/UnlockCelebration';
import { StreakCelebration } from '@/features/streak/StreakCelebration';
import { useCloudStatus } from '@/cloud/status';
import { resync } from '@/features/notifications/push';
import { Loader } from '@/ui/Loader';
import { ToastViewport } from '@/ui/ToastViewport';
import { sectionOf } from './nav';
import { ErrorBoundary } from './ErrorBoundary';
import { AppBackground } from './shell/AppBackground';
import { Sidebar } from './shell/Sidebar';
import { TabBar } from './shell/TabBar';
import { TopBar } from './shell/TopBar';
import { introModeForThisLoad, markIntroSeen } from './intro';
import { Splash } from './Splash';
import { StorageNotice } from './StorageNotice';

const Dashboard = lazy(() => import('@/features/dashboard/DashboardPage'));
const Progress = lazy(() => import('@/features/progress/ProgressPage'));
const Calendar = lazy(() => import('@/features/calendar/CalendarPage'));
const Training = lazy(() => import('@/features/training/TrainingPage'));
const ActiveSession = lazy(() => import('@/features/training/ActiveSessionPage'));
const Coach = lazy(() => import('@/features/coach/CoachPage'));
const CoachIntake = lazy(() => import('@/features/coach/IntakePage'));
const Habits = lazy(() => import('@/features/habits/HabitsPage'));
const FoodScanner = lazy(() => import('@/features/food/ScannerPage'));
const Milestones = lazy(() => import('@/features/milestones/MilestonesPage'));
const Recap = lazy(() => import('@/features/recap/RecapPage'));
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'));
const About = lazy(() => import('@/features/about/AboutPage'));
const Onboarding = lazy(() => import('@/features/onboarding/OnboardingPage'));
const RumbiAssistant = lazy(() => import('@/features/assistant/RumbiAssistant'));
const CloudGlobal = lazy(() => import('@/features/cloud/CloudGlobal'));

/** Warm up the other sections once the app is idle so navigation never waits on a chunk. */
function prefetchSections() {
  const load = () => {
    void import('@/features/progress/ProgressPage');
    void import('@/features/calendar/CalendarPage');
    void import('@/features/training/TrainingPage');
    void import('@/features/training/ActiveSessionPage');
    void import('@/features/coach/CoachPage');
    void import('@/features/habits/HabitsPage');
    void import('@/features/food/ScannerPage');
    void import('@/features/milestones/MilestonesPage');
    void import('@/features/profile/ProfilePage');
    void import('@/features/about/AboutPage');
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(load);
  else window.setTimeout(load, 1500);
}

function Shell({ profile }: { profile: Profile }) {
  const location = useLocation();
  // The account's notices (and the sync code they need) only load with an account.
  const cloudOn = useCloudStatus().state !== 'off';
  const section = sectionOf(location.pathname);
  // Full-screen routes inside a section get their own key so they animate in and out like a section.
  // Rumbi's avisos on this device: keep the subscription and schedule current.
  const trainingDays = profile.trainingDays;
  useEffect(() => {
    void resync(trainingDays);
  }, [trainingDays]);
  const key = ['/entreno/sesion', '/entreno/coach/plan', '/entreno/coach', '/habitos/escaner'].find((p) => location.pathname.startsWith(p)) ?? section;
  return (
    <div className="shell">
      <Sidebar profile={profile} />
      <div className="shell__main">
        <TopBar profile={profile} />
        <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
          <ErrorBoundary variant="section" resetKey={key}>
            <Suspense fallback={<Loader />}>
              <AnimatePresence mode="wait" initial={false} onExitComplete={() => window.scrollTo({ top: 0 })}>
                <Routes location={location} key={key}>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/progresos" element={<Progress />} />
                  <Route path="/calendario" element={<Calendar />} />
                  <Route path="/entreno" element={<Training />} />
                  <Route path="/entreno/sesion" element={<ActiveSession />} />
                  <Route path="/entreno/coach" element={<Coach />} />
                  <Route path="/entreno/coach/plan" element={<CoachIntake />} />
                  <Route path="/habitos" element={<Habits />} />
                  <Route path="/habitos/escaner" element={<FoodScanner />} />
                  <Route path="/hitos" element={<Milestones />} />
                  <Route path="/resumen" element={<Recap />} />
                  <Route path="/perfil" element={<ProfilePage />} />
                  <Route path="/quien-soy" element={<About />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </AnimatePresence>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <TabBar />
      <Suspense fallback={null}>
        <RumbiAssistant profile={profile} />
        {cloudOn && <CloudGlobal />}
      </Suspense>
    </div>
  );
}

export function App() {
  const profile = useProfile();
  const [introMode] = useState(introModeForThisLoad);
  const [splash, setSplash] = useState(introMode !== null);
  const [streakShowing, setStreakShowing] = useState(false);
  // Celebrations belong to Hitos: off with it.
  const { milestones } = useModules();
  const finishSplash = useCallback(() => {
    markIntroSeen();
    setSplash(false);
  }, []);

  const loading = profile === undefined;
  const hasProfile = !!profile;

  useEffect(() => {
    if (!hasProfile) return;
    // Onboarding → app: start at the top (the storage notice, if any, stays visible).
    window.scrollTo({ top: 0 });
    // Records can change outside a mutation (imports, older versions): reconcile once per launch.
    void syncAchievements();
    prefetchSections();
  }, [hasProfile]);

  return (
    <>
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          // Works with hash routing too: move focus instead of changing the URL.
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Saltar al contenido
      </a>
      <StorageNotice />
      <AppBackground />
      {!loading && profile === null && (
        <Suspense fallback={<Loader />}>
          <Onboarding />
        </Suspense>
      )}
      {!loading && profile && <Shell profile={profile} />}
      {loading && !splash && <Loader />}
      <AnimatePresence>
        {splash && introMode && <Splash key="splash" mode={introMode} ready={!loading} onDone={finishSplash} />}
      </AnimatePresence>
      <ToastViewport />
      {profile && milestones && <StreakCelebration profile={profile} enabled={!splash} onActiveChange={setStreakShowing} />}
      {profile && milestones && <UnlockCelebration enabled={!splash && !streakShowing} />}
    </>
  );
}
