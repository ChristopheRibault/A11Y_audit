import type { NextConfig } from 'next';

// Application locale (spec 5.1) : le cœur n'est pas compilé (sources TypeScript), Next le transpile.
const config: NextConfig = {
  transpilePackages: ['@a11y-auditor/core'],
  poweredByHeader: false,
  turbopack: { root: new URL('../..', import.meta.url).pathname },
};

export default config;
