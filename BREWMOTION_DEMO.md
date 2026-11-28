# BrewMotion Temporary Demo

This branch is an isolated, temporary preview of the existing BrewMotion Renderer.

## Safety boundaries
- The demo starts directly in BrewMotion.
- It uses the existing static renderer and local manual-pour practice only.
- No Firebase, Firestore, production BrewSession, BrewLog, legacy localStorage, or CSV data is read or written.
- The elapsed timer is a local visual demo, not Timer Core.
- Pour practice scores and observations are not saved.
- This branch is separate from the production/default branch and must not be merged as part of the demo deployment.

## Deploy
The workflow `.github/workflows/brewmotion-temporary-demo.yml` is manual-only. Run it from this branch after confirming the repository's GitHub Pages setting uses **GitHub Actions**. The deployment publishes only `public/`.

The URL printed by the GitHub Pages deployment job is the demo URL. Do not assume a URL before the workflow succeeds.

## End of demo
Disable or remove the GitHub Pages deployment when the preview is no longer needed. Do not merge this branch into the main application.
