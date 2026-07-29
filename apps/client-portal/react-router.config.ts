import type { Config } from "@react-router/dev/config";

export default {
  // A static SPA behind nginx; nginx falls back to index.html for any route
  // it does not find on disk, so no prerender list is needed or wanted.
  ssr: false,
} satisfies Config;
