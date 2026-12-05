/** @type {import('next').NextConfig} */
const nextConfig = {
  reactCompiler: true,
  outputFileTracingIncludes: {
    "/api/cron/evidence-integrity": ["./data/*.csv"],
    "/api/admin/evidence-integrity": ["./data/*.csv"],
    "/api/admin/evidence-integrity/robustness": [
      "./data/*.csv", "./src/answering/**/*.ts", "./src/ingestion/profiles/**/*.ts",
      "./src/app/api/ask.ts", "./src/lib/answers/loadSearchCorpusIntelligence.ts",
      "./src/lib/evidence-integrity/automation/robustness.ts", "./src/lib/evidence-integrity/automation/countingScope.ts",
    ],
    "/api/intelligence/exploration": ["./data/*.csv"],
    "/api/module-intelligence/evidence": ["./data/*.csv"],
    "/api/intelligence/conversations": ["./data/*.csv", "./src/ingestion/curated/gene_therapy.json"],
    "/api/executive/brief": ["./data/glp-1.csv"],
    "/api/chat/session": ["./data/*.csv"],
    "/api/ask": [
      "./data/*.csv",
      "./config/strategic-intelligence/*.json",
      "./config/heor/glp1-source-annotations.json",
      "./src/ingestion/curated/gene_therapy.json",
    ],
    "/api/module-intelligence": ["./data/*.csv"],
    "/api/patient-intelligence": ["./data/*.csv"],
    "/api/monitoring/run": ["./data/*.csv"],
    "/api/cron/monitoring": ["./data/*.csv"],
    "/api/pv/corpora/botulinum-toxin": ["./data/botulinum-toxin-pv-relevance.csv"],
    "/api/pv/corpora/glp-1": ["./data/glp-1.csv"],
    "/api/pv/corpora/glp-1/triage": ["./data/glp-1.csv"],
  },
};

export default nextConfig;
