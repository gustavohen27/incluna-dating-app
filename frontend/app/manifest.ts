import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Incluna",
    short_name: "Incluna",
    description:
      "Discover meaningful connections through personality, interests, and shared affinities.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#090914",
    theme_color: "#090914",
    orientation: "portrait",
    icons: [
      {
        src: "/incluna-icon-192.svg?v=20261231",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/incluna-icon-512.svg?v=20261231",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
