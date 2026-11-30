/*
 * RUMBO service worker: Rumbi's notifications, nothing else. It caches
 * nothing and never touches the app's requests.
 *
 * The server only says which reminder is due ({ kind }); the text is written
 * here, on the phone, from the data the app keeps in IndexedDB (today's
 * routine, the water so far…). That data never leaves the device.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// ── Reading the app's data (read-only) ──────────────────────────────────

function openDb() {
  return new Promise((resolve) => {
    let req;
    try {
      req = indexedDB.open('rumbo');
    } catch {
      resolve(null);
      return;
    }
    // No database yet: don't create one here.
    req.onupgradeneeded = () => {
      req.transaction.abort();
      resolve(null);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function request(db, store, run) {
  return new Promise((resolve) => {
    try {
      const r = run(db.transaction(store, 'readonly').objectStore(store));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

const get = (db, store, key) => request(db, store, (s) => s.get(key));
const byDate = (db, store, date) => request(db, store, (s) => s.index('date').getAll(date));

function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ── Rumbi's words ────────────────────────────────────────────────────────

const pick = (list) => {
  const day = todayKey();
  let h = 0;
  for (const c of day) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
};

const MOTIVATION = [
  'Oye, solo pasaba a decirte que lo estás haciendo genial.',
  'Poco a poco se llega lejísimos. ¡Hoy también suma!',
  'No tiene que ser perfecto, tiene que ser constante.',
  'Tu único rival es quien eras la semana pasada. ¡Vamos!',
  'Lo difícil era empezar, y ya has empezado.',
  'Hoy cuenta. Mañana, también. Yo te animo desde aquí.',
  'Un paso pequeño hoy vale más que uno enorme que no llega.',
];

/* Rumbi's check-in questions («Rumbi te escribe»). Same texts as
   src/domain/coach/asks.ts (a test keeps them equal); only the key goes in
   the link, and the app puts the question in the chat. */
/* ASKS:start */
const ASKS = {
  "sleep": "¡Buenos días! ¿Qué tal has dormido? Cuéntame y vemos cómo enfocar el día.",
  "trained": "¡Entreno hecho! ¿Cómo te has sentido? ¿Algo que te haya costado más de la cuenta?",
  "pending": "Hoy toca {label}. ¿Te animas o lo movemos a otro día?",
  "rest": "Hoy es día de descanso. ¿Qué tal el cuerpo? ¿Alguna molestia o agujetas?",
  "day": "¿Cómo va el día? Si te apetece, hablamos de cómo seguir esta semana."
};
/* ASKS:end */

const TRAIN = ['¿Vamos a por ella? Yo ya estoy calentando.', 'Tu sesión te espera. ¡A darlo todo, con buena técnica!', 'Un rato para ti. ¿Empezamos?'];

const fmtWater = (ml, imperial) =>
  imperial ? `${Math.round(ml / 29.5735)} oz` : ml >= 1000 ? `${(Math.round(ml / 100) / 10).toString().replace('.', ',')} L` : `${Math.round(ml)} ml`;

/** Today in the app's data: trained already? rest day? which session? */
async function todayPlan(db, today, weekday) {
  if (!db) return { done: false };
  const done = ((await byDate(db, 'workouts', today)) || []).some((w) => w.status === 'completed');
  const schedule = await get(db, 'settings', 'planSchedule');
  const plan = (schedule && schedule.value) || {};
  // A session moved to or from today wins over the plan.
  const moved = plan.overrides && plan.overrides[today];
  if (!moved && plan.mode === 'rotation') return { done, rotation: true };
  const day = moved || (await get(db, 'plan', weekday));
  return { done, rest: !!(day && day.rest), label: day && !day.rest ? day.label : undefined };
}

async function compose(kind) {
  const db = await openDb();
  const today = todayKey();
  const weekday = (new Date().getDay() + 6) % 7;
  try {
    if (kind === 'train') {
      const t = await todayPlan(db, today, weekday);
      if (t.done) return { title: '¡Entreno de hoy, hecho!', body: 'Qué máquina. Descansa bien y mañana, más.', url: '/' };
      if (t.rotation) return { title: 'Te toca entrenar', body: 'Toca la siguiente rutina de tu rotación. ' + pick(TRAIN), url: '/entreno' };
      if (t.rest) return { title: 'Hoy toca descansar', body: 'Descansar también es progresar. ¡Recupera bien!', url: '/' };
      if (t.label) return { title: `Hoy toca ${t.label}`, body: pick(TRAIN), url: '/entreno' };
      return { title: '¿Movemos el cuerpo hoy?', body: 'Aunque sean 20 minutos, cuentan. Te espero en Entreno.', url: '/entreno' };
    }
    if (kind === 'coach') {
      // Rumbi asks something that fits the moment; tapping opens the chat with the question in it.
      const t = await todayPlan(db, today, weekday);
      const key = new Date().getHours() < 12 ? 'sleep' : t.done ? 'trained' : t.rest ? 'rest' : t.label || t.rotation ? 'pending' : 'day';
      const body = ASKS[key].replace('{label}', (t.label && String(t.label).trim()) || 'entrenar');
      return { title: 'Rumbi te escribe', body, url: '/entreno/coach?rumbi=' + key };
    }
    if (kind === 'water') {
      const profile = db ? await get(db, 'profile', 'me') : undefined;
      const goal = profile && profile.waterGoalMl;
      const imperial = profile && profile.units === 'imperial';
      const ml = db ? ((await byDate(db, 'water', today)) || []).reduce((n, w) => n + (w.ml || 0), 0) : 0;
      if (goal && ml >= goal) return { title: '¡Objetivo de agua cumplido!', body: 'Así da gusto. Sigue escuchando a tu sed.', url: '/habitos?tab=agua' };
      if (goal) return { title: '¿Un vaso de agua?', body: `Llevas ${fmtWater(ml, imperial)} de ${fmtWater(goal, imperial)} hoy.`, url: '/habitos?tab=agua' };
      return { title: '¿Un vaso de agua?', body: 'Un sorbito ahora y sigues como nuevo.', url: '/habitos?tab=agua' };
    }
    if (kind === 'weigh') return { title: '¿Te pesas?', body: 'Mismo momento del día y misma báscula: así la tendencia no engaña.', url: '/progresos?tab=registros' };
    if (kind === 'review') return { title: '¿Qué tal la semana?', body: 'Un minuto con Rumbi y enfocamos la que viene.', url: '/progresos?tab=semana' };
    if (kind === 'test') return { title: '¡Hola! Soy Rumbi', body: 'Así te llegarán mis avisos. Tranqui, no voy a ponerme pesado.', url: '/perfil#notifs' };
    return { title: 'Rumbi', body: pick(MOTIVATION), url: '/' };
  } finally {
    if (db) db.close();
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    compose(data.kind).then((n) =>
      self.registration.showNotification(n.title, {
        body: n.body,
        icon: '/icon-192.png',
        badge: '/badge-96.png',
        tag: `rumbo-${data.kind || 'rumbi'}`,
        lang: 'es-ES',
        data: { url: n.url },
      }),
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          return client.focus().then((c) => (c && 'navigate' in c ? c.navigate(url) : c));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
