// Established AskSocial production project. Nonproduction may never target it,
// even if an operator accidentally copies both the URL and the expected ref.
const productionRef = "hvnwbigjohspncdrhsjy";
const projectReference = /^[a-z0-9]{20}$/;
const hostedTarget = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/;
const loopbackTarget = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})\/?$/;

const invalidTarget = () => new Error("Supabase target configuration is invalid for this environment.");

type ValidationMode = "runtime" | "production-preflight";

export function createSupabaseTargetValidator(approvedProductionRef: string) {
  if (!projectReference.test(approvedProductionRef)) throw invalidTarget();

  return function validateTarget(env: Readonly<Record<string, string | undefined>>, mode: ValidationMode = "runtime"): string {
    const deployIdentity = [env.VERCEL, env.VERCEL_ENV, env.VERCEL_TARGET_ENV].some(value => value !== undefined);
    const vercelEnv = env.VERCEL_ENV;
    if (deployIdentity && (env.VERCEL !== "1" ||
        (vercelEnv !== "production" && vercelEnv !== "preview" && vercelEnv !== "development") ||
        (env.VERCEL_TARGET_ENV !== undefined && env.VERCEL_TARGET_ENV !== vercelEnv))) {
      throw invalidTarget();
    }
    if (mode === "production-preflight" && deployIdentity && vercelEnv !== "production") throw invalidTarget();
    if (mode === "runtime" && !deployIdentity && env.NODE_ENV === "production") throw invalidTarget();

    const url = env.SUPABASE_URL;
    if (!url || url.trim() !== url) throw invalidTarget();

    const expectedRef = env.ASKSOCIAL_SUPABASE_EXPECTED_REF;
    const expectedLoopback = env.ASKSOCIAL_SUPABASE_EXPECTED_LOOPBACK_URL;
    const production = vercelEnv === "production" || mode === "production-preflight";

    if (expectedLoopback) {
      // HTTP and explicit ports are permitted solely for local emulation.
      const local = loopbackTarget.exec(url);
      const expected = loopbackTarget.exec(expectedLoopback);
      if (production || vercelEnv === "preview" || env.NODE_ENV === "production" || expectedRef ||
          expectedLoopback.trim() !== expectedLoopback || !local || !expected || Number(local[2]) > 65535 ||
          local[1] !== expected[1] || local[2] !== expected[2]) throw invalidTarget();
      return new URL(url).origin;
    }

    const target = hostedTarget.exec(url);
    if (!target || !expectedRef || !projectReference.test(expectedRef) || target[1] !== expectedRef ||
        production !== (expectedRef === approvedProductionRef)) throw invalidTarget();
    return `https://${expectedRef}.supabase.co`;
  };
}

export const validateSupabaseTarget = createSupabaseTargetValidator(productionRef);
