import Dexie, { type EntityTable } from 'dexie';
import { idbFactoryProxy, keyRangeProxy } from './backend';
import { installIds } from './ids';
import type { GoalSnapshot } from '@/domain/achievements/metrics';
import type { WeeklyCheckin } from '@/domain/checkin';
import type { CoachMessage } from '@/domain/coach/types';
import type {
  AchievementUnlock,
  BmiRecord,
  CustomExercise,
  DayNote,
  EnergyRecord,
  GoalRecord,
  MealEntry,
  MeasurementEntry,
  PlanDay,
  Profile,
  ProgressPhoto,
  Setting,
  StepsEntry,
  WaterEntry,
  WeightEntry,
  Workout,
  WorkoutTemplate,
} from '@/domain/types';

export type StoredCustomExercise = CustomExercise & { archived?: boolean };

/**
 * Local-first storage in IndexedDB. With an account (src/cloud) the records
 * are also mirrored, end-to-end encrypted, to the person's other devices.
 * The schema is versioned so it can evolve without losing existing records.
 */
export class RumboDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>;
  goals!: EntityTable<GoalRecord, 'id'>;
  weights!: EntityTable<WeightEntry, 'id'>;
  water!: EntityTable<WaterEntry, 'id'>;
  steps!: EntityTable<StepsEntry, 'id'>;
  notes!: EntityTable<DayNote, 'date'>;
  bmi!: EntityTable<BmiRecord, 'id'>;
  energy!: EntityTable<EnergyRecord, 'id'>;
  exercises!: EntityTable<StoredCustomExercise, 'id'>;
  workouts!: EntityTable<Workout, 'id'>;
  templates!: EntityTable<WorkoutTemplate, 'id'>;
  plan!: EntityTable<PlanDay, 'weekday'>;
  achievements!: EntityTable<AchievementUnlock, 'id'>;
  snapshots!: EntityTable<GoalSnapshot, 'date'>;
  settings!: EntityTable<Setting, 'key'>;
  meals!: EntityTable<MealEntry, 'id'>;
  coach!: EntityTable<CoachMessage, 'id'>;
  measurements!: EntityTable<MeasurementEntry, 'id'>;
  photos!: EntityTable<ProgressPhoto, 'id'>;
  checkins!: EntityTable<WeeklyCheckin, 'id'>;

  constructor(name = 'rumbo') {
    super(name, { indexedDB: idbFactoryProxy, IDBKeyRange: keyRangeProxy });
    this.version(1).stores({
      profile: 'id',
      goals: '++id, startDate',
      weights: '++id, date',
      water: '++id, date',
      steps: '++id, &date',
      notes: 'date',
      bmi: '++id, date',
      energy: '++id, date',
      exercises: 'id, muscle',
      workouts: '++id, date, status, startedAt',
      templates: '++id',
      plan: 'weekday',
      achievements: 'id',
      snapshots: 'date',
      settings: 'key',
    });
    // v2 adds the food log; existing tables and records are untouched.
    this.version(2).stores({ meals: '++id, date' });
    // v3 adds the conversation with the coach.
    this.version(3).stores({ coach: '++id, at' });
    // v4 adds body measurements and progress photos.
    this.version(4).stores({ measurements: '++id, date', photos: '++id, date' });
    // v5 adds the weekly review (one per week).
    this.version(5).stores({ checkins: '++id, &week' });
    // New records get ids that stay unique across the devices of an account.
    installIds(this);
  }
}

export const db = new RumboDB();

export const ALL_TABLES = [
  'profile',
  'goals',
  'weights',
  'water',
  'steps',
  'notes',
  'bmi',
  'energy',
  'exercises',
  'workouts',
  'templates',
  'plan',
  'achievements',
  'snapshots',
  'settings',
  'meals',
  'coach',
  'measurements',
  'photos',
  'checkins',
] as const;

export type TableName = (typeof ALL_TABLES)[number];
