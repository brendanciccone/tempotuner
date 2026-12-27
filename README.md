<p align="center">
  <img src="public/android-chrome-192x192.png" width="96" height="96" alt="TempoTuner logo: a cream letter T with red, orange and yellow stripes curving down either side">
</p>

<h1 align="center">TempoTuner</h1>

<p align="center">
  A free chromatic tuner, metronome and tap tempo that runs in the browser, styled as a retro audio plugin.<br>
  <a href="https://tempotuner.fourpixels.workers.dev"><strong>Open the app</strong></a>: nothing to install, and no audio leaves your device.
</p>

<p align="center">
  <a href="https://tempotuner.fourpixels.workers.dev">
    <img src="docs/screenshots/desktop.png" width="860" alt="The tuner on a desktop: a needle meter with its green lamp lit, beside a red LED readout showing A at 440.6 Hz, 2 cents sharp and in tune">
  </a>
</p>

<p align="center">
  <img src="docs/screenshots/tuner.png" width="270" alt="The tuner on a phone set to guitar: the needle meter and LED readout show the A string in tune, above a key for each string">
  <img src="docs/screenshots/tempo.png" width="270" alt="Tap tempo on a phone at 120 BPM, with the metronome running on beat two">
  <img src="docs/screenshots/calculator.png" width="270" alt="The delay and reverb calculator on a phone, with note lengths at 120 BPM in milliseconds">
</p>

## Features

- **Tuner:** hears any note through your microphone, or goes string by string on guitar and bass. Set the A4 reference, and choose sharps or flats.
- **Reference tones:** play A4 or any open string to tune by ear.
- **Tap tempo:** tap the pad or any key to find a song's BPM.
- **Metronome:** 40 to 240 BPM in simple, compound and odd time signatures, with one to four clicks per beat.
- **Delay and reverb calculator:** note lengths in milliseconds for the current tempo.

Your settings are remembered on your device, and in browsers that allow it the screen stays on while you tune or play.

## Browser support

Safari 14.1 (iOS 14.5), Chrome 87, Edge 88, Firefox 78, and anything newer. In-app browsers such as Instagram's often block the microphone, so open the site in a full browser to use the tuner.

## Development

Needs Node.js 24 and pnpm. Open the dev server on `localhost`, because browsers block the microphone on a plain LAN address.

```bash
pnpm install
pnpm dev
```

`pnpm run verify` runs the linter, the tests and the build. Built with Astro, React, TypeScript, Tailwind CSS and the Web Audio API. Merges to `main` deploy to Cloudflare: see [DEPLOY.md](DEPLOY.md).

## License

[MIT](LICENSE)
