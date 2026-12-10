import { describe, expect, it, onTestFinished } from 'vitest';
import {
  LlmError,
  createFakeLlmClient,
  createLlmBudget,
  createLlmGateway,
  createMemoryLlmCache,
  type FakeLlmClient,
  type FakeLlmResponse,
  type LlmCache,
} from '../../../llm/index.ts';
import { auditPage, type PageAudit } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAiTextDetectors } from './detectors.ts';

const referential = loadRgaaReferential('4.1.2');
const PAGE = 'ai-text/page.html';

function judged(...items: [string, string, string?][]): FakeLlmResponse {
  return {
    text: JSON.stringify({
      items: items.map(([id, verdict, suggestion]) => ({
        id,
        verdict,
        reason: 'Raison factice.',
        suggestion: suggestion ?? null,
      })),
    }),
    inputTokens: 1000,
    outputTokens: 100,
  };
}

/** Réponses des quatre détecteurs sur `ai-text/page.html`, dans l'ordre image, lien, titre, champ. */
const PAGE_RESPONSES: FakeLlmResponse[] = [
  judged(['img-1', 'non_pertinent', 'Mairie d’Exemple']),
  judged(['lnk-1', 'non_pertinent', 'Travaux rue des Lilas'], ['lnk-2', 'pertinent']),
  judged(['page-title', 'non_pertinent', 'Actualités - Mairie']),
  judged(['fld-1', 'incertain']),
];

function gatewayFor(
  client: FakeLlmClient,
  options: { maxUsd?: number; cache?: LlmCache; inputPrice?: number } = {},
) {
  return createLlmGateway(client, {
    budget: createLlmBudget(options.maxUsd ?? 1),
    pricing: { 'fake-model': { inputPerMTok: options.inputPrice ?? 0, outputPerMTok: 0 } },
    sleep: () => Promise.resolve(),
    ...(options.cache === undefined ? {} : { cache: options.cache }),
  });
}

async function audit(path: string, client: FakeLlmClient, gatewayOptions = {}) {
  const { context } = await newGuardedContext();
  onTestFinished(() => context.close());
  return auditPage(context, fixtureUrl(path), {
    detectors: createAiTextDetectors({ gateway: gatewayFor(client, gatewayOptions) }),
    referential,
    collect: { settleMs: 0 },
  });
}

function audited(result: PageAudit): Extract<PageAudit, { ok: true }> {
  if (!result.ok) throw new Error(`Audit en échec : ${result.error.message}`);
  return result;
}

function statusOf(result: PageAudit, criterion: string): string | undefined {
  return audited(result).aggregation.verdicts.find((v) => v.criterion === criterion)
    ?.proposedStatus;
}

describe('détecteurs IA sur une vraie page (client factice)', () => {
  it('extraction réelle, données envoyées, constats sur les éléments de la page', async () => {
    const { ctx } = await useDetectorContext(PAGE);
    const client = createFakeLlmClient({ responses: PAGE_RESPONSES });
    const [image, link, title, field] = createAiTextDetectors({ gateway: gatewayFor(client) });
    const results = [];
    for (const detector of [image, link, title, field]) {
      if (detector === undefined) throw new Error('détecteur absent');
      results.push(await detector.run(ctx));
    }

    expect(client.requests).toHaveLength(4);
    expect(client.requests[1]?.user).toContain('"name":"En savoir plus"');
    expect(client.requests[1]?.user).toContain('"href":"');
    expect(client.requests[2]?.user).toContain('{"id":"page-title","title":"Accueil"}');
    for (const request of client.requests) {
      expect(request.user).not.toContain('#logo');
      expect(request.user).not.toContain('<img');
    }

    expect(results.map((r) => r.findings.map((f) => [f.ruleId, f.evidence[0]]))).toEqual([
      [['ai-image-alt-not-relevant', expect.objectContaining({ selector: '#logo' })]],
      [['ai-link-not-explicit', expect.objectContaining({ selector: '#more' })]],
      [['ai-page-title-not-relevant', { kind: 'excerpt', label: 'titre', value: 'Accueil' }]],
      [['ai-field-label-uncertain', expect.objectContaining({ selector: '#q' })]],
    ]);
    expect(results[1]?.findings[0]?.recommendation).toBe(
      "Proposition de l'IA : « Travaux rue des Lilas »",
    );
  });

  it('famille vide : aucune demande pour les images ni les champs', async () => {
    const { ctx } = await useDetectorContext('ai-text/links-only.html');
    const client = createFakeLlmClient({
      responses: [judged(['lnk-1', 'pertinent']), judged(['page-title', 'pertinent'])],
    });
    for (const detector of createAiTextDetectors({ gateway: gatewayFor(client) })) {
      expect(await detector.run(ctx)).toEqual({ findings: [], notApplicable: [], warnings: [] });
    }
    expect(client.requests).toHaveLength(2);
  });
});

describe('détecteurs IA dans auditPage', () => {
  it('constats `ai` → critères « à vérifier » ; versions enregistrées', async () => {
    const client = createFakeLlmClient({ responses: PAGE_RESPONSES });
    const result = await audit(PAGE, client);
    expect(audited(result).runs.map((r) => [r.detector, r.detectorVersion, r.outcome])).toEqual([
      ['ai-image-alt', '1.1.0/fake/fake-model', 'succeeded'],
      ['ai-link', '1.1.0/fake/fake-model', 'succeeded'],
      ['ai-page-title', '1.1.0/fake/fake-model', 'succeeded'],
      ['ai-field-label', '1.1.0/fake/fake-model', 'succeeded'],
    ]);
    for (const criterion of ['1.3', '6.1', '8.6', '11.2']) {
      expect(statusOf(result, criterion)).toBe('a_verifier');
    }
  });

  it('refus du fournisseur pour un détecteur : lui seul en échec, son critère « non évalué »', async () => {
    const client = createFakeLlmClient({
      responses: [
        PAGE_RESPONSES[0] ?? '',
        new LlmError('auth', 'Clé refusée (401).'),
        PAGE_RESPONSES[2] ?? '',
        PAGE_RESPONSES[3] ?? '',
      ],
    });
    const result = await audit(PAGE, client);
    expect(audited(result).runs.map((r) => r.outcome)).toEqual([
      'succeeded',
      'failed',
      'succeeded',
      'succeeded',
    ]);
    const failed = audited(result).runs[1];
    expect(failed?.outcome === 'failed' ? failed.error.message : '').toBe(
      'Jugement IA impossible (auth) : Clé refusée (401).',
    );
    expect(statusOf(result, '6.1')).toBe('non_evalue');
    expect(statusOf(result, '1.3')).toBe('a_verifier');
  });

  it('plafond atteint après le premier appel : les suivants en échec (budget_exceeded)', async () => {
    // 1 000 jetons d'entrée à 1 000 $ le million : 1 $ dès le premier appel, plafond de 0,5 $.
    const client = createFakeLlmClient({ responses: PAGE_RESPONSES });
    const result = await audit(PAGE, client, { maxUsd: 0.5, inputPrice: 1000 });
    expect(audited(result).runs.map((r) => r.outcome)).toEqual([
      'succeeded',
      'failed',
      'failed',
      'failed',
    ]);
    for (const run of audited(result).runs.slice(1)) {
      expect(run.outcome === 'failed' ? run.error.message : '').toMatch(
        /^Jugement IA impossible \(budget_exceeded\) : /,
      );
    }
    expect(client.requests).toHaveLength(1);
  });

  it('cache : un deuxième audit de la même page ne fait aucun appel', async () => {
    const cache = createMemoryLlmCache();
    const client = createFakeLlmClient({ responses: PAGE_RESPONSES });
    const first = await audit(PAGE, client, { cache });
    const second = await audit(PAGE, client, { cache });
    expect(client.requests).toHaveLength(4);
    expect(audited(second).runs.map((r) => r.outcome)).toEqual(
      audited(first).runs.map((r) => r.outcome),
    );
    expect(audited(second).aggregation.verdicts).toEqual(audited(first).aggregation.verdicts);
  });
});
