import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import type { TestProject } from 'vitest/node';
import { startFixtureServer } from './fixture-server.ts';

declare module 'vitest' {
  interface ProvidedContext {
    /** URL de base du serveur des fixtures (`Auditor/fixtures/pages/`). */
    fixturesBaseUrl: string;
    /** Adresse WebSocket du navigateur Chromium partagé. */
    browserWsEndpoint: string;
  }
}

const FIXTURES_DIR = fileURLToPath(new URL('../../../../../fixtures/pages/', import.meta.url));

/**
 * Lancé une fois pour le projet d'intégration : démarre le serveur des fixtures et un navigateur partagé,
 * transmet leurs adresses aux tests, et les arrête à la fin de la suite (même en échec).
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const fixtureServer = await startFixtureServer(FIXTURES_DIR);
  const browserServer = await chromium.launchServer().catch(async (error: unknown) => {
    await fixtureServer.close();
    throw error;
  });

  project.provide('fixturesBaseUrl', fixtureServer.baseUrl);
  project.provide('browserWsEndpoint', browserServer.wsEndpoint());

  return async () => {
    await browserServer.close();
    await fixtureServer.close();
  };
}
