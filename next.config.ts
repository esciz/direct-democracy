import type { NextConfig } from "next";
import { PACKED_CIVIC_FILES, packedCivicPath } from "./lib/dataops/packed-runtime";
import { paths } from "./lib/ai/site";

const financialData = [
  "./data/seed/nevada-records-dec-2026.json", "./data/seed/nevada-checkbook-review.json",
  "./data/generated/nevada-financial-records-runtime.json",
];

const researchData = [
  ...financialData, "./data/generated/nevada-financial-coverage.json",
  "./data/generated/events-runtime.json", "./data/generated/public-meeting-items-runtime.json",
  "./data/generated/public-meeting-bodies.json", "./data/generated/officials-runtime.json",
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    // Keep the full civic release within the standard hosting build limit.
    webpackMemoryOptimizations: true,
    webpackBuildWorker: true,
    cpus: 2,
    serverActions: {
      bodySizeLimit: "11mb",
    },
  },
  webpack(config, { dev, isServer }) {
    // The production server trace includes a large changing records tree.
    // Serializing its multi-GB webpack cache can exhaust the build host.
    // Keep client and development caches and runtime record tracing intact.
    if (!dev && isServer) config.cache = false;
    return config;
  },
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    "/data-health": ["./data/seed/nevada-records-dec-2026.json"],
    "/ai": researchData,
    "/issues/tracker": [...researchData, "./data/generated/nevada-community-officials.json"],
    "/issues/tracker/**": [...researchData, "./data/generated/nevada-community-officials.json"],
    "/profile/updates": [...researchData, "./data/generated/nevada-community-officials.json"],
    "/news/**": [...researchData, "./data/generated/nevada-community-officials.json"],
    "/admin/news-review": [...researchData, "./data/generated/nevada-community-officials.json"],
    "/credibility": researchData,
    "/groups": [...researchData, "./data/generated/nevada-public-organizations.json"],
    "/notifications": researchData,
    "/decisions/**": researchData,
    "/organizations": ["./data/generated/nevada-public-organizations.json", "./data/generated/public-meeting-bodies.json"],
    "/organizations/**": ["./data/generated/nevada-public-organizations.json", "./data/generated/public-meeting-bodies.json"],
    "/api/group-updates": researchData,
    "/mcp": researchData,
    "/api/ai/**": researchData,
    "/": [
      "./data/generated/events-runtime.json", "./data/generated/public-meeting-bodies.json",
      "./data/seed/nevada-records-dec-2026.json", "./data/seed/nevada-checkbook-review.json", "./data/generated/nevada-financial-records-runtime.json",
    ],
    "/voices": ["./data/generated/events-runtime.json", "./data/generated/public-meeting-bodies.json"],
    "/records/state-filings": ["./data/generated/nevada-financial-coverage.json", "./data/generated/civic-data-release.json"],
    "/api/carson-payments": ["./data/seed/nevada-records-dec-2026.json", "./data/generated/nevada-financial-records-runtime.json", "./data/generated/civic-data-release.json"],
    "/api/state-filings": ["./data/generated/nevada-financial-coverage.json", "./data/generated/civic-data-release.json"],
    "/records": ["./data/generated/nevada-financial-coverage.json", "./data/seed/nevada-records-dec-2026.json", "./data/seed/nevada-checkbook-review.json", "./data/generated/nevada-financial-records-runtime.json"],
    "/accountability": ["./data/generated/nevada-financial-coverage.json", "./data/seed/nevada-records-dec-2026.json", "./data/seed/nevada-checkbook-review.json", "./data/generated/nevada-financial-records-runtime.json"],
    "/*": ["./data/seed/public-meeting-sources.json", "./data/generated/civic-data-release.json", ...PACKED_CIVIC_FILES.map(name => `./data/generated/${packedCivicPath(name)}`)],
  },
  outputFileTracingExcludes: {
    "/*": [
      ...PACKED_CIVIC_FILES.map(name => `./data/generated/${name}`),
      "./data/generated/.*",
      "./data/generated/nevada-financial-timeline-review-queue.json",
      "./data/manual-sources/**/*",
      "./data/raw/**/*",
      "./data/imports/**/*",
      "./data/private/**/*",
      "./data/generated/public-meeting-text/**/*",
      // Worker evidence bytes stay in the persistent pipeline cache / object
      // store. Public and admin routes use runtime JSON, reports, and source URLs.
      "./data/generated/public-meeting-document-cache/**/*",
      "./data/generated/public-meeting-document-text-cache/**/*",
      "./data/generated/public-meeting-ocr-text-cache/**/*",
      "./data/generated/public-meeting-adapter-text-cache/**/*",
      // Detailed retrieval/extraction manifests are worker inputs. Web pages read
      // the runtime artifacts and aggregate source/cache audit reports instead.
      "./data/generated/public-meeting-source-documents.json",
      "./data/generated/public-meeting-document-cache-index.json",
      "./data/generated/public-meeting-document-text.json",
      "./data/generated/public-meeting-cache-reconciliation.json",
      "./data/generated/public-meeting-cache-quarantine.json",
      "./data/generated/public-meeting-item-processing-state.json",
      "./data/generated/public-meeting-document-refresh-state.json",
      "./data/generated/public-meeting-document-association-review-candidates.json",
      "./data/generated/dataops-change-log.json",
      // Local Finder copies are not canonical generated artifacts or web inputs.
      "./data/generated/* 2.json",
      "./data/generated/audits/**/*",
      "./data/generated/admin-operations/**/*",
      "./data/generated/**/*.pdf",
      "./data/generated/nv-sos-text/**/*",
      "./data/generated/accountability-graph.json",
      // Lossless build copies retain all votes, evidence and community links.
      "./data/generated/public-meeting-votes.json",
      "./data/generated/nevada-community-relationships.json",
      "./data/generated/voting-cards.json",
      "./data/generated/nevada-political-ads.json",
      "./data/generated/projects-runtime.json",
      "./data/generated/public-cases-runtime.json",
      "./data/generated/public-meeting-items.json",
      "./data/generated/public-meeting-voting-cards.json",
      "./data/generated/public-meetings.json",
      "./data/generated/public-meeting-provider-report.json",
      "./data/generated/public-meeting-manual-provider-report.json",
      "./data/generated/public-meeting-ingestion-report.json",
      "./data/generated/public-meeting-official-actions.json",
      "./data/generated/public-meeting-official-roster-report.json",
      "./data/generated/public-civic-cases.json",
      "./node_modules/.prisma/client/*.d.ts",
      "./node_modules/.prisma/client/* 2*",
      "./node_modules/.prisma/client/* 3*",
      "./node_modules/.prisma/client/* 4*",
      "./node_modules/.prisma/client/* 5*",
      "./node_modules/.prisma/client/* 6*",
      "./node_modules/.prisma/client/* 7*",
      "./node_modules/.prisma/client/* 8*",
      "./node_modules/.prisma/client/* 9*",
      "./node_modules/.prisma/client/* 1*",
      "./node_modules/@prisma/client/runtime/*.map",
      "./node_modules/@prisma/client/runtime/query_compiler_bg.*",
      "./node_modules/@prisma/client/runtime/query_engine_bg.*",
      "./node_modules/@prisma/engines/schema-engine-*",
      "./poppler-*",
      "./.local/**/*",
      "./.next/cache/**/*",
      "./build-next/**/*",
    ],
  },
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow",
          },
        ],
      },
      // Keep the beta closed to indexing except for the public AI interface.
      ...[...Object.values(paths), paths.records + "/:id"].map(source => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "index, follow" }],
      })),
      {
        source: "/",
        headers: [{ key: "Link", value: '<' + paths.catalog + '>; rel="ai-catalog", <' + paths.overview + '>; rel="describedby"' }],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/vote",
        destination: "/voting",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
