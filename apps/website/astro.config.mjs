import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

const production = process.env.VERCEL_ENV === "production";
const origin =
  process.env.SITE_URL ||
  (production && process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined);

const head = [{ tag: "meta", attrs: { name: "theme-color", content: "#101010" } }];
if (!production || !origin) {
  head.push({ tag: "meta", attrs: { name: "robots", content: "noindex, nofollow" } });
}
if (origin) {
  head.push({
    tag: "meta",
    attrs: { property: "og:image", content: new URL("/og.png", origin).href },
  });
}

export default defineConfig({
  site: origin,
  output: "static",
  integrations: [
    react(),
    starlight({
      title: "Toolseam",
      description:
        "Build Toolseam, describe your provider and consumer contracts, and catch incompatible tool changes in CI.",
      favicon: "/favicon.svg",
      head,
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/DevJoaoLopes/toolseam",
        },
      ],
      customCss: ["./src/styles/starlight.css"],
      components: {
        SiteTitle: "./src/components/docs/DocsSiteTitle.astro",
        ThemeSelect: "./src/components/docs/NoThemeSelect.astro",
        Footer: "./src/components/docs/DocsFooter.astro",
      },
      expressiveCode: {
        themes: ["starlight-dark"],
        useStarlightDarkModeSwitch: false,
        styleOverrides: {
          codeBackground: "#1a1a1a",
          borderColor: "color-mix(in srgb, #10b981 30%, #1a1a1a)",
          borderRadius: "10px",
          frames: {
            editorBackground: "#1a1a1a",
            terminalBackground: "#1a1a1a",
            editorTabBarBackground: "#101010",
            terminalTitlebarBackground: "#101010",
            frameBoxShadowCssValue: "none",
          },
        },
      },
      sidebar: [
        {
          label: "Getting Started",
          items: [{ label: "Quickstart", slug: "docs" }],
        },
        {
          label: "Reference",
          items: [{ label: "Diagnostic codes", slug: "docs/diagnostics" }],
        },
      ],
    }),
  ],
  vite: { plugins: [tailwindcss()] },
});
