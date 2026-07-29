import type { Config } from "@react-router/dev/config";

export default {
  ssr: false,
  prerender: ["/", "/crm", "/inventory", "/finance"],
} satisfies Config;
