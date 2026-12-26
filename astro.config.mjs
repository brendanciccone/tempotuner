import { defineConfig, fontProviders } from "astro/config"
import react from "@astrojs/react"
import cascadeLayers from "@csstools/postcss-cascade-layers"
import tailwindcss from "@tailwindcss/vite"

// Michroma sets the badge and Barlow Semi Condensed everything else. The files
// are downloaded at build time and served from this site, never hotlinked from
// Google.
const googleFont = (name, cssVariable, weights) => ({
  provider: fontProviders.google(),
  name,
  cssVariable,
  weights,
  styles: ["normal"],
  subsets: ["latin"],
  display: "swap",
  fallbacks: ["sans-serif"],
})

// The oldest browsers the build supports: Safari 14.1 is the last one for macOS
// Mojave, Chrome 95 for Android 5 and Firefox 78 for OS X 10.9 to 10.11. Below
// these, flexbox gaps and other parts of the layout are missing.
const BROWSER_TARGETS = ["chrome87", "edge88", "firefox78", "safari14.1", "ios14.5"]

export default defineConfig({
  // The canonical URL: the layout's OpenGraph tags and the sitemap both read
  // it from here. public/robots.txt carries its own copy.
  site: "https://tempotuner.fourpixels.workers.dev",
  integrations: [react()],
  vite: {
    // Tailwind's own optimizer is off because its targets are fixed at Safari
    // 16.4 and Chrome 111. It dropped the 100vh fallback and kept media queries
    // Safari 15 cannot read. Vite still minifies the CSS, for the targets here.
    plugins: [tailwindcss({ optimize: false })],
    // Tailwind 4 puts every rule in a cascade layer. Browsers from before
    // spring 2022 skip those whole, which left an unstyled page, so the build
    // flattens the layers into plain rules that win in the same order.
    css: { postcss: { plugins: [cascadeLayers()] } },
    build: { target: BROWSER_TARGETS, cssTarget: BROWSER_TARGETS },
  },
  fonts: [
    googleFont("Barlow Semi Condensed", "--font-barlow", [500, 600]),
    googleFont("Michroma", "--font-michroma", [400]),
  ],
})
