import type { Config } from "@react-router/dev/config";

export default {
  // A static SPA behind nginx. `prerender` is deliberately absent: it cannot
  // cover dynamic routes like /finance/invoices/:id, and nginx already falls
  // back to index.html for anything it does not find on disk.
  ssr: false,
} satisfies Config;
