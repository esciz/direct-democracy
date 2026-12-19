import { paths } from "@/lib/ai/site";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: [...Object.values(paths).map(path => path + "$"), paths.records + "?", paths.records + "/"],
        disallow: "/",
      },
    ],
  };
}
