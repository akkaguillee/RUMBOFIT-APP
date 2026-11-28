import { expect, test, type Page } from '@playwright/test';
import { dismissCelebration, noHorizontalOverflow, onboard } from './helpers';

/** Centres a control first: the floating tab bar and toasts cover the bottom of the screen. */
async function tap(_page: Page, locator: ReturnType<Page['locator']>) {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await locator.click();
}

const SHOTS = process.env.COACH_SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png`, fullPage: false });
}

async function answerIntake(page: Page, opts: { consent?: boolean } = {}) {
  if (opts.consent) {
    await expect(page.getByRole('heading', { name: 'Tu coach con IA' })).toBeVisible();
    await shot(page, '01-consent');
    await page.getByRole('button', { name: 'Aceptar y continuar' }).click();
  }
  await expect(page.getByRole('heading', { name: '¿Para qué entrenas?' })).toBeVisible();
  await page.getByRole('radio', { name: /Ganar músculo/ }).click();
  await shot(page, '02-goal');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('radio', { name: /Entreno con regularidad/ }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('radiogroup', { name: 'Días por semana' }).getByRole('radio', { name: '4', exact: true }).click();
  await shot(page, '03-days');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('radio', { name: '60 min' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('radio', { name: /Gimnasio/ }).click();
  await shot(page, '04-equipment');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Saltar' }).click();
  await page.getByRole('textbox', { name: 'Lesiones, molestias o movimientos que evitar' }).fill('Me molesta la rodilla derecha al bajar');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await shot(page, '05-extras');
  await page.getByRole('button', { name: 'Crear mi plan' }).click();
}

test.describe('Coach Rumbi', () => {
  test('builds a plan from the questionnaire on the device and saves it to the week', async ({ page }) => {
    await onboard(page);
    await page.goto('/entreno');
    await page.getByRole('button', { name: /Crea tu plan con unas preguntas/ }).click();
    await answerIntake(page);

    const card = page.locator('.coach-plan').last();
    await expect(card.getByText('Plan creado con tus respuestas')).toBeVisible();
    await expect(card.getByText(/rodilla/)).toBeVisible();
    await expect(card.getByRole('tab')).toHaveCount(4);
    await expect(card.locator('.coach-ex').first()).toBeVisible();
    // The knee limitation keeps barbell squats and lunges out.
    await expect(card.getByText('Sentadilla', { exact: true })).toHaveCount(0);
    await shot(page, '06-plan');
    await noHorizontalOverflow(page);

    await card.getByRole('button', { name: 'Guardar plan' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
    await dismissCelebration(page);
    await expect(card.getByText('Guardado en tu entreno')).toBeVisible();

    await page.goto('/entreno');
    await expect(page.getByText('Plan activo: Plan de 4 días · Ganar músculo')).toBeVisible();
    await expect(page.locator('.plan-day').filter({ hasText: 'Torso A' })).toHaveCount(1);
    await shot(page, '07-week');

    // Undo puts the week back as it was.
    await tap(page, page.locator('.plan-tools').getByRole('button', { name: 'Deshacer' }));
    await expect(page.getByText('Plan activo: Plan de 4 días · Ganar músculo')).toBeVisible();
    await expect(page.locator('.plan-day').filter({ hasText: 'Torso A' })).toHaveCount(0);
  });

  test('imports a pasted plan and starts a session with targets, cues and tools', async ({ page }) => {
    await onboard(page);
    await page.goto('/entreno/coach?accion=importar');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Importar un plan' })).toBeVisible();
    const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    const today = days[(new Date().getDay() + 6) % 7];
    await dialog.getByRole('textbox', { name: 'Tu plan' }).fill(`${today}: Torso
Press banca 4x8 60kg
Remo con barra 4x10
Elevaciones laterales 3x12-15
Saltos al cajón con giro 3x8`);
    await shot(page, '08-import');
    await dialog.getByRole('button', { name: 'Leer plan' }).click();

    const card = page.locator('.coach-plan').last();
    await expect(card.getByRole('heading', { name: 'Plan importado' })).toBeVisible();
    await expect(card.getByText('Revisa estos ejercicios')).toBeVisible();
    await expect(card.getByText('Press banca', { exact: true })).toBeVisible();
    await shot(page, '09-imported');
    await card.getByRole('button', { name: 'Guardar plan' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
    await dismissCelebration(page);
    await expect(card.getByText('Guardado en tu entreno')).toBeVisible();

    await page.goto('/entreno');
    await page.getByRole('button', { name: /Empezar/ }).first().click();
    await expect(page).toHaveURL(/\/entreno\/sesion/);
    await expect(page.getByText('Objetivo de hoy.').first()).toBeVisible();
    await page.getByRole('button', { name: 'Discos' }).first().click();
    await expect(page.getByRole('dialog').getByText('En cada lado:')).toBeVisible();
    await shot(page, '10-plates');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Pregunta al coach' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Voy con poco tiempo' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Ajustar mi sesión' }).click();
    await expect(page.getByRole('dialog').getByText('Calculado en tu dispositivo.')).toBeVisible();
    await shot(page, '11-adapt');
    await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText('Sesión ajustada')).toBeVisible();
  });

  test('with the AI coach: consent, a validated plan and a chat answer with changes', async ({ page }) => {
    const sent: { task: string; payload: Record<string, unknown> }[] = [];
    await page.route('**/.netlify/functions/coach-status', (route) => route.fulfill({ json: { ok: true, ai: true } }));
    await page.route('**/.netlify/functions/coach', async (route) => {
      const body = route.request().postDataJSON() as { task: string; payload: Record<string, unknown> };
      sent.push(body);
      const plan = {
        task: 'plan',
        reply: 'Aquí tienes un plan de torso y pierna pensado para ganar músculo.',
        proposal: {
          source: 'coach',
          name: 'Torso / Pierna para ganar músculo',
          summary: 'Cuatro días alternando torso y pierna, sin cargar la rodilla.',
          basedOn: 'tus respuestas',
          week: ['a', 'b', null, 'a', 'b', null, null],
          routines: [
            { key: 'a', name: 'Torso', muscleGroups: ['chest', 'back'], why: 'Empuje y tirón.', exercises: [{ exerciseId: 'bench-press', sets: 4, repsMin: 6, repsMax: 10, restSec: 120, progression: 'double', why: 'Quieres ganar músculo y ya entrenas: press banca como base.', note: 'Escápulas juntas.' }] },
            { key: 'b', name: 'Pierna', muscleGroups: ['hamstrings'], why: 'Sin cargar la rodilla.', exercises: [{ exerciseId: 'romanian-deadlift', sets: 3, repsMin: 8, repsMax: 12, restSec: 90, progression: 'double', why: 'Trabaja la cadena posterior sin flexionar mucho la rodilla.' }] },
          ],
          newExercises: [],
          createdAt: 1,
        },
      };
      const routines = (body.payload.plan as { routines?: { id: number }[] } | undefined)?.routines ?? [];
      const chat = {
        task: 'chat',
        reply: 'Puedes subir a 4 series el press banca: completas todo con margen.',
        suggest: 'none',
        changes: routines.length ? [{ type: 'sets', templateId: routines[0]!.id, exerciseId: 'bench-press', sets: 5, why: 'Completas todas las series con margen.' }] : [],
      };
      const data = body.task === 'plan' ? plan : chat;
      await route.fulfill({
        headers: { 'content-type': 'application/x-ndjson' },
        body: `${JSON.stringify({ t: 'ping', s: 0 })}\n${JSON.stringify({ t: 'ping', s: 4 })}\n${JSON.stringify({ t: 'result', data })}\n`,
      });
    });

    await onboard(page, 'Alex');
    await page.goto('/entreno/coach/plan');
    await answerIntake(page, { consent: true });
    const card = page.locator('.coach-plan').last();
    await expect(card.getByText('Propuesta del coach')).toBeVisible();
    await expect(card.getByText('Quieres ganar músculo y ya entrenas: press banca como base.')).toBeVisible();
    // The allowlist: never the name, never the photo.
    expect(JSON.stringify(sent[0])).not.toContain('Alex');
    expect(sent[0]!.task).toBe('plan');

    await card.getByRole('button', { name: 'Guardar plan' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
    await dismissCelebration(page);
    await expect(card.getByText('Guardado en tu entreno')).toBeVisible();

    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
    await page.getByRole('textbox', { name: 'Mensaje para el coach' }).fill('¿Puedo meter más volumen de pecho?');
    await page.getByRole('button', { name: 'Enviar' }).click();
    const changes = page.locator('.coach-changes').last();
    await expect(changes.getByText('Torso: Press banca a 5 series')).toBeVisible();
    await shot(page, '12-chat');
    await tap(page, changes.getByRole('button', { name: /Aplicar/ }));
    await expect(changes.getByText('Cambio aplicado')).toBeVisible();
    await noHorizontalOverflow(page);
  });
});
