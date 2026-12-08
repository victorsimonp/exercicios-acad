import { expect, test } from '@playwright/test';

test('cardio, refeição e água persistem e aparecem no Dashboard', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Atleta E2E');
  await page
    .getByLabel('Email', { exact: true })
    .fill(`e2e-${crypto.randomUUID()}@example.invalid`);
  await page.getByLabel('Senha', { exact: true }).fill('Senha-E2E-12345');
  await page
    .getByLabel('Confirmar senha', { exact: true })
    .fill('Senha-E2E-12345');
  await page.getByRole('button', { name: 'Criar minha conta' }).click();
  await expect(
    page.getByRole('heading', { name: 'Vamos evoluir, Atleta.' }),
  ).toBeVisible();

  const mobile = testInfo.project.name === 'mobile';
  const nav = page.locator(mobile ? '.mobile-nav' : '.sidebar');
  if (mobile) await nav.locator('summary').click();
  await nav.getByRole('link', { name: 'Cardio', exact: true }).click();
  await expect(page.getByText(/19:00–21:00 · Inclinação 4/)).toBeVisible();
  await page.getByRole('button', { name: 'Iniciar protocolo padrão' }).click();
  await page.getByRole('button', { name: 'Iniciar', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Finalizar', exact: true }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Finalizar', exact: true }).click();
  await page.getByLabel('Duração (segundos)').fill('1260');
  await page.getByRole('button', { name: 'Registrar sessão' }).click();
  await expect(
    page.getByText('21:00 executados / 21:00 planejados'),
  ).toBeVisible();

  if (mobile) await nav.locator('summary').click();
  await nav.getByRole('link', { name: 'Alimentação', exact: true }).click();
  await page.getByRole('button', { name: 'Adicionar refeição' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Arroz');
  await page.getByLabel('Quantidade', { exact: true }).fill('150');
  await page.getByLabel('Unidade', { exact: true }).fill('g');
  await page.getByLabel('Calorias (kcal)', { exact: true }).fill('192');
  await page.getByRole('button', { name: 'Salvar refeição' }).click();
  await expect(page.getByText('192 kcal · Arroz')).toBeVisible();
  await page.getByRole('button', { name: '+250 ml' }).click();
  await expect(page.getByText('250 ml registrados no dia')).toBeVisible();
  await page.reload();
  await expect(page.getByText('192 kcal · Arroz')).toBeVisible();
  await expect(page.getByText('250 ml registrados no dia')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.goto('/');
  await expect(
    page.getByRole('link', { name: /Alimentação · 192 kcal/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Hidratação · 250 ml' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /21 min na semana/ }),
  ).toBeVisible();
});
