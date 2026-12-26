import { defineConfig, fontProviders } from "astro/config"
import react from "@astrojs/react"
import tailwindcss from "@tailwindcss/vite"

// Both faces are bitmap: VT323 carries everything, Silkscreen is reserved for
// the micro labels that ride under 12px. Each has a single weight and no
// italic, so only 400/normal is requested. The files are downloaded at build
// time and served from this site, never hotlinked from Google.
const bitmapFace = (name, cssVariable) => ({
  provider: fontProviders.google(),
  name,
  cssVariable,
  weights: [400],
  styles: ["normal"],
  subsets: ["latin"],
  display: "swap",
  fallbacks: ["monospace"],
})

// The oldest browsers the build supports. Tailwind 4 puts every rule in a
// cascade layer, which browsers before these ignore, so going lower would ship
// an unstyled page. This still covers Safari on iOS 15 and macOS Catalina, and
// Chrome 109 on Windows 7 and 8.
const BROWSER_TARGETS = ["chrome99", "edge99", "firefox97", "safari15.4", "ios15.4"]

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
    build: { target: BROWSER_TARGETS, cssTarget: BROWSER_TARGETS },
  },
  fonts: [bitmapFace("VT323", "--font-vt323"), bitmapFace("Silkscreen", "--font-silkscreen")],
})
