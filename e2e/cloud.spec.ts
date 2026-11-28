import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { authRoute, syncRoute } from '../netlify/lib/cloud/routes';
import { memoryKV, type KV } from '../netlify/lib/cloud/store';
import { dismissCelebration, onboard } from './helpers';

/**
 * Two devices, one account, through the real handlers: the browsers talk to
 * the cloud functions' code (with an in-memory store) as they would on
 * Netlify, cookies and all.
 */

async function device(browser: Browser, kv: KV, opts: Parameters<Browser['newContext']>[0]): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(opts);
  await context.route('**/.netlify/functions/cloud-*', async (route) => {
    const r = route.request();
    const headers = await r.allHeaders();
    const url = r.url();
    const req = new Request(url, {
      method: r.method(),
      headers: { cookie: headers.cookie ?? '', origin: new URL(url).origin, 'content-type': 'application/json' },
      body: r.method() === 'POST' ? (r.postData() ?? '') : undefined,
    });
    const res = await (url.includes('cloud-auth') ? authRoute : syncRoute)(req, kv);
    const out: Record<string, string> = {};
    res.headers.forEach((v, k) => (out[k] = v));
    await route.fulfill({ status: res.status, headers: out, body: await res.text() });
  });
  await context.addInitScript(() => localStorage.setItem('rumbo.intro', 'off'));
  return { context, page: await context.newPage() };
}

const EMAIL = 'ana@example.com';
const PASSWORD = 'mi frase secreta 2026';

const account = (page: Page) => page.locator('#cuenta');

test.describe('Cuenta y sincronización', () => {
  test.setTimeout(150_000);

  test('a phone and a computer stay in step, and the recovery code gives access back', async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'Two devices in one test: run once.');
    const kv = memoryKV();

    // ── Phone: uses the app, then creates the account ──
    const phone = await device(browser, kv, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await onboard(phone.page, 'Ana');
    await phone.page.goto('/perfil#cuenta');
    await account(phone.page).getByRole('button', { name: 'Crear cuenta' }).click();
    const signup = phone.page.getByRole('dialog', { name: 'Crea tu cuenta' });
    await signup.getByRole('textbox', { name: 'Email' }).fill(EMAIL);
    await signup.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    await signup.getByLabel('Repite la contraseña').fill(PASSWORD);
    await expect(signup.getByText(/Seguridad: (Buena|Muy buena)/)).toBeVisible();
    await phone.page.getByRole('button', { name: 'Crear cuenta' }).last().click();

    const codeSheet = phone.page.getByRole('dialog', { name: 'Tu código de recuperación' });
    await expect(codeSheet).toBeVisible({ timeout: 20_000 });
    const label = await codeSheet.locator('.cloud-code__value').getAttribute('aria-label');
    const code = label!.replace('Código de recuperación: ', '').split(', ').join('-');
    expect(code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    // It cannot be dismissed before confirming it was saved.
    await expect(codeSheet.getByRole('button', { name: 'Hecho' })).toBeDisabled();
    await codeSheet.getByRole('checkbox', { name: 'Lo he guardado en un lugar seguro' }).check();
    await codeSheet.getByRole('button', { name: 'Hecho' }).click();
    await expect(account(phone.page).getByText(EMAIL)).toBeVisible();
    await expect(account(phone.page).getByRole('status')).toContainText('Sincronizado', { timeout: 20_000 });

    // ── Computer: signs in from the first screen and gets everything ──
    const computer = await device(browser, kv, { viewport: { width: 1440, height: 900 } });
    await computer.page.goto('/');
    await computer.page.getByRole('button', { name: '¿Ya usas RUMBO en otro dispositivo? Inicia sesión' }).click();
    const login = computer.page.getByRole('dialog', { name: 'Inicia sesión' });
    await login.getByRole('textbox', { name: 'Email' }).fill(EMAIL);
    await login.getByLabel('Contraseña', { exact: true }).fill('otra contraseña');
    await computer.page.getByRole('button', { name: 'Entrar' }).click();
    await expect(login.getByRole('alert')).toHaveText('Email o contraseña incorrectos.', { timeout: 20_000 });
    await login.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    await computer.page.getByRole('button', { name: 'Entrar' }).click();
    await dismissCelebration(computer.page);
    await expect(computer.page.getByRole('heading', { name: /Ana/ }).first()).toBeVisible({ timeout: 20_000 });

    // ── An edit on the computer reaches the phone ──
    await computer.page.goto('/perfil#personal');
    await computer.page.getByRole('textbox', { name: 'Nombre o alias' }).fill('Ana Ordenador');
    await computer.page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(account(computer.page).getByRole('status')).toContainText(/Sincronizado/, { timeout: 20_000 });
    await expect(async () => {
      await account(computer.page).getByRole('button', { name: 'Sincronizar ahora' }).click();
      expect(await kv.list('log/')).not.toHaveLength(0);
    }).toPass({ timeout: 15_000 });

    await expect(async () => {
      await account(phone.page).getByRole('button', { name: 'Sincronizar ahora' }).click();
      await expect(phone.page.locator('.profile-hero').getByRole('heading', { name: 'Ana Ordenador' })).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30_000 });

    // ── Forgotten password: the recovery code gives access, and the other devices must sign in again ──
    const third = await device(browser, kv, { viewport: { width: 1280, height: 800 } });
    await third.page.goto('/');
    await third.page.getByRole('button', { name: '¿Ya usas RUMBO en otro dispositivo? Inicia sesión' }).click();
    await third.page.getByRole('button', { name: 'He olvidado la contraseña' }).click();
    const recover = third.page.getByRole('dialog', { name: 'Recupera el acceso' });
    await recover.getByRole('textbox', { name: 'Email' }).fill(EMAIL);
    await recover.getByRole('textbox', { name: 'Código de recuperación' }).fill(code.toLowerCase());
    await recover.getByLabel('Contraseña nueva').fill('una contraseña nueva');
    await recover.getByLabel('Repite la contraseña').fill('una contraseña nueva');
    await third.page.getByRole('button', { name: 'Poner contraseña nueva' }).click();
    const newCode = third.page.getByRole('dialog', { name: 'Tu código de recuperación' });
    await expect(newCode).toBeVisible({ timeout: 20_000 });
    await newCode.getByRole('checkbox', { name: 'Lo he guardado en un lugar seguro' }).check();
    await newCode.getByRole('button', { name: 'Hecho' }).click();
    await dismissCelebration(third.page);
    await expect(third.page.getByRole('heading', { name: /Ana Ordenador/ }).first()).toBeVisible({ timeout: 20_000 });

    await account(phone.page).getByRole('button', { name: 'Sincronizar ahora' }).click();
    await expect(account(phone.page).getByRole('button', { name: 'Volver a iniciar sesión' })).toBeVisible({ timeout: 20_000 });

    for (const d of [phone, computer, third]) await d.context.close();
  });
});
