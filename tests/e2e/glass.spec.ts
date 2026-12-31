import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { NEW_BROWSER } from './looks'
import { signedIn } from './session'

// The glass looks: "Carteira" on the phone and its own page on the computer.
// "Atual" is what every other file checks. Read only.

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

async function healthy(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((item) => item.effect?.getTiming().iterations !== Infinity)
        .map((item) => item.finished.catch(() => {})),
    ),
  )
  const width = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ])
  expect(width[0], 'rolagem lateral').toBeLessThanOrEqual(width[1]!)
  // Names, roles and order. Contrast over a picture cannot be read by axe.
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(['color-contrast'])
    .analyze()
  const found = violations.map(
    (item) =>
      `${item.id}: ${item.nodes[0]!.target.join(' ')} ${item.nodes[0]!.html.slice(0, 200)}`,
  )
  expect(found, found.join('\n')).toEqual([])
}

test.describe('quem abre pela primeira vez', () => {
  test.use({ storageState: NEW_BROWSER })

  test('entra na Paisagem, já na tela de entrar', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator('html')).toHaveAttribute('data-look', 'paisagem')
    await expect(page.getByLabel('E-mail')).toBeVisible()
    await healthy(page)
    await page.getByRole('button', { name: 'Esqueci a senha' }).click()
    await expect(page.getByLabel('Senha', { exact: true })).toBeHidden()
    expect(errors).toEqual([])
  })
})

test.describe('com a conta aberta', () => {
  signedIn()
  const wear = (page: Page, look: string) =>
    page.addInitScript(
      (value) => localStorage.setItem('aerarium.visual', value),
      look,
    )

  for (const [name, path] of [
    ['Mês', '/meses/2026-09'],
    ['Cartão', '/meses/2026-09'],
    ['Pessoas', '/pessoas'],
    ['Ajustes', '/config'],
  ] as const)
    test(`Paisagem: ${name}`, async ({ page }) => {
      const errors = collectErrors(page)
      await wear(page, 'paisagem')
      await page.goto(path)
      const month = page.getByRole('region', {
        name: 'Resumo do mês',
        includeHidden: true,
      })
      if (path.startsWith('/meses')) await expect(month).toContainText('4.226')
      if (name === 'Cartão')
        await page
          .getByRole('button', { name: /^Nubank Teste/ })
          .first()
          .click()
      if (name === 'Pessoas' || name === 'Ajustes')
        await expect(
          page.getByRole('heading', { name, exact: true }).first(),
        ).toBeVisible()
      await healthy(page)
      expect(errors).toEqual([])
    })

  test('os outros visuais abrem com os mesmos números', async ({ page }) => {
    const errors = collectErrors(page)
    for (const look of ['cristal', 'grafite', 'ambar', 'cidade']) {
      await wear(page, look)
      await page.goto('/meses/2026-09')
      await expect(page.locator('html')).toHaveAttribute('data-look', look)
      await expect(
        page.getByRole('region', { name: 'Resumo do mês' }),
      ).toContainText('4.226')
    }
    expect(errors).toEqual([])
  })

  test('Lançar abre pronto pra digitar, e Esc volta', async ({ page }) => {
    await wear(page, 'paisagem')
    await page.goto('/meses/2026-09')
    await page
      .getByRole('button', { name: 'Lançar gasto ou entrada' })
      .first()
      .click()
    const dialog = page.getByRole('dialog', { name: 'Lançar' })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel('Quanto foi?').fill('4590')
    await expect(dialog.getByLabel('Quanto foi?')).toHaveValue('45,90')
    await healthy(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })
})
