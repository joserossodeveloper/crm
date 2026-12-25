import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CRM",
    short_name: "CRM",
    description: "Clientes, ventas y WhatsApp en un solo lugar.",
    lang: "es",
    start_url: "/",
    display: "standalone",
    background_color: "#eff2f0",
    theme_color: "#0e2a23",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
