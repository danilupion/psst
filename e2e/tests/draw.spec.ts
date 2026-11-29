import { devices, expect, type Page, test } from '@playwright/test';

/**
 * The whole story on phones: the organizer creates an event, adds the family, draws, copies a link; a link preview
 * fetches the page without opening anything; the participant reveals their result; the organizer sees that the link
 * was opened (when, on what device), never what it says.
 */
const addHousehold = async (
  page: Page,
  household: string,
  people: Array<[string, 'Adulto' | 'Niño']>,
) => {
  await page.getByLabel('Nombre del nuevo hogar').fill(household);
  await page.getByRole('button', { name: 'Añadir hogar' }).click();
  const form = page.locator('form', { has: page.getByLabel(`Nueva persona en ${household}`) });
  for (const [name, kind] of people) {
    await form.getByLabel(`Nueva persona en ${household}`).fill(name);
    await form.getByLabel('Adulto o niño', { exact: true }).selectOption({ label: kind });
    await form.getByRole('button', { name: 'Añadir', exact: true }).click();
  }
};

test('organizer draws, copies a link, and the participant reveals it', async ({
  page,
  context,
  browser,
  request,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // The organizer creates the event and is asked, once, to keep the admin link.
  await page.goto('/');
  await page.getByLabel('Nombre', { exact: true }).fill('Navidad 2026 familia');
  await page.getByLabel('Presupuesto (opcional)').fill('30 €');
  await page.getByRole('button', { name: 'Crear evento' }).click();
  await expect(
    page.getByRole('heading', { name: 'Guarda tu enlace de organizador' }),
  ).toBeVisible();
  expect(page.url()).toMatch(/\/admin\/[\w-]{22}#[\w-]{43}$/u);
  await page.getByRole('button', { name: 'Ya lo he guardado' }).click();

  await addHousehold(page, 'Casa Ríos', [
    ['Ana', 'Adulto'],
    ['Luis', 'Adulto'],
    ['Marta', 'Niño'],
  ]);
  await addHousehold(page, 'Casa Soto', [
    ['Pedro', 'Adulto'],
    ['Laura', 'Adulto'],
    ['Nora', 'Niño'],
  ]);
  await addHousehold(page, 'Piso de Sofía', [['Sofía', 'Adulto']]);

  // Checked live, before drawing: one household can't be drawn alone.
  await page.getByRole('button', { name: '+ Sorteo clásico' }).click();
  await page.getByRole('button', { name: '+ Sorteo de niños' }).click();
  await expect(page.getByText('✓ Se puede sortear')).toHaveCount(2);
  await expect(page.getByText('Recibirán un enlace (5)')).toBeVisible();
  await expect(
    page.getByText('Solo reciben, sin enlace: Marta y Nora.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sortear', exact: true }).click();
  await expect(page.getByText('¡Sorteo hecho!')).toBeVisible();
  const anaRow = page.locator('.links__row', { hasText: 'Ana' });
  await expect(anaRow.getByText('Sin abrir')).toBeVisible();
  await expect(page.locator('.links__row')).toHaveCount(5);
  // The organizer's page lists givers and their status, never a result.
  await expect(page.getByText('Te ha tocado')).toHaveCount(0);

  await anaRow.getByRole('button', { name: 'Copiar' }).click();
  await expect(anaRow.getByRole('button', { name: '¡Copiado!' })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/s\/[\w-]{22}#[\w-]{43}$/u);

  // What a messenger's link preview does: GET the URL, which never carries the fragment. Not an open.
  const preview = await request.get(link.split('#')[0] ?? '');
  expect(preview.ok()).toBe(true);
  expect(preview.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(preview.headers()['referrer-policy']).toBe('no-referrer');
  await page.getByRole('button', { name: 'Actualizar estado' }).click();
  await expect(anaRow.getByText('Sin abrir')).toBeVisible();

  // Ana, on her own phone.
  const phone = await browser.newContext({ ...devices['iPhone 15'] });
  const participant = await phone.newPage();
  await participant.goto(link);
  await expect(participant.getByRole('heading', { name: 'Este enlace es para Ana' })).toBeVisible();
  await participant.getByRole('button', { name: 'Descubrir' }).click();
  await expect(participant.getByRole('heading', { name: 'Navidad 2026 familia' })).toBeVisible();
  await expect(participant.getByText('Presupuesto: 30 €')).toBeVisible();
  const [adults, kids] = await participant.locator('.result').all();
  // Never her own household.
  expect(['Pedro', 'Laura', 'Sofía']).toContain(
    await adults?.locator('.result__name').textContent(),
  );
  expect(await kids?.locator('.result__name').textContent()).toBe('Nora');
  await expect(
    kids?.getByText('Compráis juntos: Luis') ?? participant.locator('none'),
  ).toBeVisible();
  await expect(
    participant.getByText(/Primera apertura: .* desde iPhone · Safari\. Abierto 1 vez\./u),
  ).toBeVisible();
  await expect(participant.getByText('Si la primera apertura no fuiste tú')).toBeVisible();
  await phone.close();

  // The organizer sees that it was opened, when and on what device.
  await page.getByRole('button', { name: 'Actualizar estado' }).click();
  await expect(anaRow.getByText(/Abierto · .* · iPhone · Safari/u)).toBeVisible();

  // Re-drawing warns, and says who has already looked.
  await page.getByRole('button', { name: 'Volver a sortear' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Ana ya ha abierto su enlace', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
});

test('a link without its key, or with a wrong one, never opens', async ({ page }) => {
  await page.goto('/s/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByRole('heading', { name: 'Enlace incompleto' })).toBeVisible();
  await page.goto(`/s/AAAAAAAAAAAAAAAAAAAAAA#${'A'.repeat(43)}`);
  await expect(page.getByRole('heading', { name: 'Este enlace ya no es válido' })).toBeVisible();
});
