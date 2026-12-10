import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { PageSnapshot } from '../../../collect/index.ts';
import {
  LlmError,
  createFakeLlmClient,
  createLlmBudget,
  createLlmGateway,
  type FakeLlmResponse,
  type LlmCache,
} from '../../../llm/index.ts';
import type { Detector, DetectorContext } from '../../../model/index.ts';
import {
  sampleExcerpts,
  sampleField,
  sampleImage,
  sampleLink,
} from '../../../test-support/ai-excerpts.ts';
import type { PageExcerpts, SelectOptions } from '../extract/index.ts';
import {
  AI_TEXT_ATTEMPT_TIMEOUT_MS,
  AI_TEXT_TIMEOUT_MS,
  createAiTextDetectors,
} from './detectors.ts';
import { buildJudgeRequest } from './request.ts';
import { JUDGE_RESPONSE_SCHEMA } from './response.ts';
import { AI_TEXT_TASKS } from './tasks.ts';
import { z } from 'zod';

const EXCERPTS = sampleExcerpts({
  images: [sampleImage('img-1', { alternative: 'logo' })],
  links: [sampleLink('lnk-1', { name: 'En savoir plus' })],
  fields: [sampleField('fld-1')],
});

/** Contexte minimal : l'extraction est remplacée, la page n'est qu'une clé. */
function contextFor(page: object = {}): DetectorContext {
  return {
    url: 'https://mairie.example/demarches/etat-civil',
    page: page as Page,
    snapshot: {} as PageSnapshot,
    artifacts: createMemoryArtifactStore(),
  };
}

function judged(...items: [string, string][]): string {
  return JSON.stringify({
    items: items.map(([id, verdict]) => ({ id, verdict, reason: 'R.', suggestion: null })),
  });
}

interface SetupOptions {
  responses?: FakeLlmResponse[];
  excerpts?: PageExcerpts;
  extract?: (page: Page, options: SelectOptions) => Promise<PageExcerpts>;
  maxUsd?: number;
  cache?: LlmCache;
  maxPerFamily?: number;
}

function setup(options: SetupOptions = {}) {
  const client = createFakeLlmClient({ responses: options.responses ?? [] });
  const gateway = createLlmGateway(client, {
    budget: createLlmBudget(options.maxUsd ?? 1),
    pricing: { 'fake-model': { inputPerMTok: 0, outputPerMTok: 0 } },
    sleep: () => Promise.resolve(),
    ...(options.cache === undefined ? {} : { cache: options.cache }),
  });
  const extractions: { page: Page; options: SelectOptions }[] = [];
  const extract =
    options.extract ??
    ((page: Page, selectOptions: SelectOptions) => {
      extractions.push({ page, options: selectOptions });
      return Promise.resolve(options.excerpts ?? EXCERPTS);
    });
  const detectors = createAiTextDetectors({
    gateway,
    extract,
    ...(options.maxPerFamily === undefined ? {} : { maxPerFamily: options.maxPerFamily }),
  });
  const byId = (id: string): Detector => {
    const detector = detectors.find((d) => d.id === id);
    if (detector === undefined) throw new Error(`Détecteur absent : ${id}`);
    return detector;
  };
  return { client, detectors, byId, extractions };
}

describe('createAiTextDetectors : description', () => {
  it('quatre détecteurs `ai`, un par critère, dans l’ordre des tâches', () => {
    const { detectors } = setup();
    expect(detectors.map((d) => [d.id, d.kind, d.criteria])).toEqual([
      ['ai-image-alt', 'ai', ['1.3']],
      ['ai-link', 'ai', ['6.1']],
      ['ai-page-title', 'ai', ['8.6']],
      ['ai-field-label', 'ai', ['11.2']],
    ]);
  });

  it('version : consignes, fournisseur et modèle', () => {
    const { detectors } = setup();
    expect(new Set(detectors.map((d) => d.version))).toEqual(new Set(['1.1.0/fake/fake-model']));
  });

  it('délai propre de 200 s : deux tentatives de 90 s, attente, extraction', () => {
    expect(AI_TEXT_ATTEMPT_TIMEOUT_MS).toBe(90_000);
    expect(AI_TEXT_TIMEOUT_MS).toBe(200_000);
    expect(setup().detectors.map((d) => d.timeoutMs)).toEqual([200_000, 200_000, 200_000, 200_000]);
  });
});

describe('createAiTextDetectors : extraction partagée', () => {
  it('une seule extraction pour les quatre détecteurs sur une même page', async () => {
    const { detectors, extractions } = setup({
      responses: [
        judged(['img-1', 'pertinent']),
        judged(['lnk-1', 'pertinent']),
        judged(['page-title', 'pertinent']),
        judged(['fld-1', 'pertinent']),
      ],
    });
    const ctx = contextFor();
    for (const detector of detectors) await detector.run(ctx);
    expect(extractions).toHaveLength(1);
    expect(extractions[0]?.page).toBe(ctx.page);
  });

  it('une extraction par page', async () => {
    const { byId, extractions } = setup({
      responses: [judged(['lnk-1', 'pertinent']), judged(['lnk-1', 'pertinent'])],
    });
    await byId('ai-link').run(contextFor({ n: 1 }));
    await byId('ai-link').run(contextFor({ n: 2 }));
    expect(extractions).toHaveLength(2);
  });

  it('limite par famille transmise à l’extraction (défaut 40)', async () => {
    const withDefault = setup({ responses: [judged(['lnk-1', 'pertinent'])] });
    await withDefault.byId('ai-link').run(contextFor());
    expect(withDefault.extractions[0]?.options).toEqual({ maxPerFamily: 40 });

    const limited = setup({ responses: [judged(['lnk-1', 'pertinent'])], maxPerFamily: 5 });
    await limited.byId('ai-link').run(contextFor());
    expect(limited.extractions[0]?.options).toEqual({ maxPerFamily: 5 });
  });

  it('extraction en échec : les quatre détecteurs échouent avec le même message, aucun appel', async () => {
    let calls = 0;
    const { detectors, client } = setup({
      extract: () => {
        calls++;
        return Promise.reject(new Error('page fermée'));
      },
    });
    const ctx = contextFor();
    for (const detector of detectors) {
      await expect(detector.run(ctx)).rejects.toThrow(
        'Extraction des éléments à juger impossible : page fermée',
      );
    }
    expect(calls).toBe(1);
    expect(client.requests).toHaveLength(0);
  });
});

describe('createAiTextDetectors : demande et résultat', () => {
  it('demande = consigne et données de buildJudgeRequest, schéma de la réponse', async () => {
    const { byId, client } = setup({ responses: [judged(['lnk-1', 'pertinent'])] });
    await byId('ai-link').run(contextFor());
    const task = AI_TEXT_TASKS.find((t) => t.detectorId === 'ai-link');
    if (task === undefined) throw new Error('tâche absente');
    const expected = buildJudgeRequest(task, EXCERPTS);
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]).toMatchObject({
      system: expected?.system,
      user: expected?.user,
      jsonSchema: z.toJSONSchema(JUDGE_RESPONSE_SCHEMA),
    });
  });

  it('verdicts → constats du critère', async () => {
    const { byId } = setup({ responses: [judged(['img-1', 'non_pertinent'])] });
    const result = await byId('ai-image-alt').run(contextFor());
    expect(result.findings).toEqual([
      expect.objectContaining({
        criterion: '1.3',
        test: '1.3.1',
        detector: 'ai-image-alt',
        ruleId: 'ai-image-alt-not-relevant',
        level: 'ai',
      }),
    ]);
  });

  it('famille vide : aucune demande, aucun constat', async () => {
    const { byId, client } = setup({ excerpts: sampleExcerpts({ links: [sampleLink('lnk-1')] }) });
    for (const id of ['ai-image-alt', 'ai-field-label']) {
      expect(await byId(id).run(contextFor())).toEqual({
        findings: [],
        notApplicable: [],
        warnings: [],
      });
    }
    expect(client.requests).toHaveLength(0);
  });

  it('8.6 sans titre : aucune demande, « non applicable » proposé', async () => {
    const noTitle = sampleExcerpts({ page: { ...EXCERPTS.page, title: null } });
    const { byId, client } = setup({ excerpts: noTitle });
    expect(await byId('ai-page-title').run(contextFor())).toEqual({
      findings: [],
      notApplicable: ['8.6'],
      warnings: [],
    });
    expect(client.requests).toHaveLength(0);
  });

  it('limite par famille citée dans le constat des éléments non jugés', async () => {
    const partial = sampleExcerpts({
      links: [sampleLink('lnk-1')],
      totals: { images: 0, links: 3, fields: 0 },
    });
    const { byId } = setup({
      excerpts: partial,
      maxPerFamily: 1,
      responses: [judged(['lnk-1', 'pertinent'])],
    });
    const result = await byId('ai-link').run(contextFor());
    expect(result.findings.map((f) => f.message)).toEqual([
      "2 liens sur 3 n'ont pas été jugés (limite de 1 par page) : à vérifier.",
    ]);
  });
});

describe('createAiTextDetectors : échecs de la passerelle', () => {
  it('refus du fournisseur (auth) : le détecteur lève une erreur', async () => {
    const { byId } = setup({ responses: [new LlmError('auth', 'Clé refusée (401).')] });
    await expect(byId('ai-link').run(contextFor())).rejects.toThrow(
      'Jugement IA impossible (auth) : Clé refusée (401).',
    );
  });

  it('plafond atteint : budget_exceeded, aucun appel', async () => {
    const { byId, client } = setup({ maxUsd: 0 });
    await expect(byId('ai-link').run(contextFor())).rejects.toThrow(
      /^Jugement IA impossible \(budget_exceeded\) : /,
    );
    expect(client.requests).toHaveLength(0);
  });

  it('réponse invalide deux fois : invalid_response', async () => {
    const { byId } = setup({ responses: ['pas du JSON', '{"items":"non"}'] });
    await expect(byId('ai-link').run(contextFor())).rejects.toThrow(
      /^Jugement IA impossible \(invalid_response\) : /,
    );
  });

  it('avertissements de la passerelle (cache) ajoutés au résultat', async () => {
    const brokenCache: LlmCache = {
      get: () => Promise.reject(new Error('disque illisible')),
      set: () => Promise.resolve(),
    };
    const { byId } = setup({
      cache: brokenCache,
      responses: [judged(['lnk-1', 'pertinent'])],
    });
    const result = await byId('ai-link').run(contextFor());
    expect(result.warnings).toEqual(['Cache LLM illisible : disque illisible']);
  });
});
