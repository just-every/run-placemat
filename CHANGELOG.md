# Changelog

## 0.1.1 — 2026-12-02

The staff console header fits a 390-pixel phone for a business name of any length.

- A longer business name now wraps in the header instead of pushing the page wider than the screen, so the phone booking form and every other staff page stay inside a 390 or 360 pixel screen.

## 0.1.0 — 2026-11-27

First release of Placemat, with a hosted demo and setup for a Business with or without a mail provider.

- Manage restaurant reservations, the host stand, waitlists and guest history.
- Deploy with a configured mail provider or set `MAIL_PROVIDER=none` and use `rer signin` for the owner.
- The hosted demo deploys from the published release tag.

This is the first tagged release. Apply all migrations on new installations and preserve any migration bytes already applied.
