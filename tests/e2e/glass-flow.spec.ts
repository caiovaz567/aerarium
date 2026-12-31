import { expect, test } from '@playwright/test'
import { e2eClient, resetFixture } from './fixture'
import { signedIn } from './session'

// The new look saves for real: an expense launched there is in the database
// and still on the screen after a reload.
signedIn()
test.beforeEach(async () => resetFixture(await e2eClient()))
test.afterAll(async () => resetFixture(await e2eClient()))

for (const [screen, viewport] of [
  ['celular', { width: 390, height: 844 }],
  ['computador', { width: 1280, height: 800 }],
] as const)
  test(`Paisagem no ${screen}: lança um gasto e ele fica`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.addInitScript(() =>
      localStorage.setItem('aerarium.visual', 'paisagem'),
    )
    await page.goto('/meses/2026-09')
    const month = page.getByRole('region', { name: 'Resumo do mês' })
    await expect(month).toContainText('4.226,83')
    await page
      .getByRole('button', { name: 'Lançar gasto ou entrada' })
      .first()
      .click()
    const dialog = page.getByRole('dialog', { name: 'Lançar' })
    await dialog.getByLabel('Quanto foi?').fill('1234')
    await dialog.getByRole('button', { name: 'Lançar', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(month).toContainText('4.214,49')
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(month).toContainText('4.214,49')
  })
