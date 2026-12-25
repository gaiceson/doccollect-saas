export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { validateEnv } = await import('@/lib/env');
  for (const warning of validateEnv()) console.warn(`[doccollect:env] ${warning}`);
}
