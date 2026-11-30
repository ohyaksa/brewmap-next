# BrewMap Next

Personal Coffee Management System

## Project status

Application Foundation v0.1 is being built on a dedicated feature branch. This public repository contains development source; do not commit credentials, private keys, real customer data, or personal coffee logs.

## Technology

- React + TypeScript + Vite
- Firebase Modular SDK (configuration supplied through environment variables)
- Vitest for unit tests
- Firebase Hosting build output: `dist/`

## Local development

1. Install Node.js LTS and npm.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and enter the Firebase web app configuration.
4. Run `npm run dev`.
5. Run `npm test` and `npm run build` before submitting changes.

Firebase configuration is optional for the UI shell. Without configuration, the application displays a Firebase connection-pending state and does not initialize Firebase Auth.

## Firebase environment variables

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

Never place Admin SDK credentials or service-account private keys in Vite environment variables. Variables prefixed with `VITE_` are included in browser assets.

## Protected project constraints

- Preserve BM-SDB Schema v1.1.0 and DB Design v2.4.
- No Production Firestore writes, security-rule changes, migrations, merge, or deployment without separate approval.
- Keep legacy BrewMap v1.655 data and Coffee Notes 1.0 compatibility work separate from this UI foundation.

## Repository visibility

This repository is intentionally **Public**, as confirmed by the project owner on 2026-11-30. Do not commit secrets or personal data.


## Legacy Hosting placeholder

The original `public/index.html` is retained unchanged for source-history safety. Vite's `publicDir` is disabled in this foundation slice so that the legacy Firebase placeholder cannot overwrite the new application entry in `dist/index.html`. Static asset migration will be handled separately.
