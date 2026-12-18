// Staff controls that the operations page folds away, opened the way a person opens them.

// On phones the section menu sits behind the Menu button.
export async function openMenu(page) {
  const menu = page.locator('.operations-menu')
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') !== 'true') await menu.click()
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
