// Staff controls that the operations page folds away, opened the way a person opens them.
import {expect} from '@playwright/test'

// On phones the section menu sits behind the Menu button. Judge it only once the operations
// page has loaded with its styles and script, not while a previous page is still showing.
export async function openMenu(page) {
  await page.locator('#operations-nav').waitFor({state: 'attached'})
  await page.waitForLoadState('load')
  const menu = page.locator('.operations-menu')
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') !== 'true') {
    await menu.click()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
  }
}

export async function openSection(page, name) {
  await openMenu(page)
  await page.getByRole('link', {name, exact: true}).click()
}

// The service timeline keeps source, status, room, server, scale and arrival window under More filters.
export async function moreFilters(form) {
  const options = form.locator('details.timeline-options')
  if (!await options.evaluate(details => details.open)) await options.locator(':scope > summary').click()
}
