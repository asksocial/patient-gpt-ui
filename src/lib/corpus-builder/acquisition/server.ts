import "server-only";

import { getSupabaseServerClient } from "../../supabase/server";
import { createApifyHttpTransport } from "./apify-http";
import { createAcquisitionService } from "./service";
import type { AcquisitionProvider } from "./provider";

/** Resolve the isolated runtime secret only when explicitly constructing a transport. */
export function acquisitionApifyTransport(request: typeof fetch = fetch) {
  return createApifyHttpTransport(process.env.APIFY_API_TOKEN ?? "", request);
}

/** No provider or transport is registered by default. */
export function corpusAcquisitionFor(
  providers: readonly AcquisitionProvider[],
  session: Parameters<typeof createAcquisitionService>[0]["session"],
) {
  return createAcquisitionService({
    providers,
    enabled: () => process.env.ASKSOCIAL_CORPUS_BUILDER_ENABLED === "true" &&
      process.env.ASKSOCIAL_ACQUISITION_CONNECTOR_ENABLED === "true",
    session,
    async rpc(name, args) {
      return getSupabaseServerClient().rpc(name, args);
    },
  });
}
