import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type Finding } from '../../../model/index.ts';
import {
  sampleExcerpts,
  sampleField,
  sampleImage,
  sampleLink,
  samplePage,
} from '../../../test-support/ai-excerpts.ts';
import type { ImageExcerpt } from '../extract/index.ts';
import { verdictsToResult } from './convert.ts';
import type { JudgeItem } from './response.ts';
import { AI_TEXT_TASKS, type AiTextTask } from './tasks.ts';

function taskFor(criterion: string): AiTextTask {
  const task = AI_TEXT_TASKS.find((t) => t.criterion === criterion);
  if (task === undefined) throw new Error(`Aucune tâche pour ${criterion}`);
  return task;
}

function verdict(
  id: string,
  value: JudgeItem['verdict'],
  reason = 'Raison du modèle.',
  suggestion: string | null = null,
): JudgeItem {
  return { id, verdict: value, reason, suggestion };
}

describe('verdictsToResult : liens (6.1)', () => {
  const excerpts = sampleExcerpts({
    links: [
      sampleLink('lnk-1'),
      sampleLink(
        'lnk-2',
        { name: 'En savoir plus', href: 'https://mairie.example/actus/1' },
        { selectors: ['#a', '#b'], html: '<a id="a" href="/actus/1">En savoir plus</a>', count: 3 },
      ),
      sampleLink('lnk-3', { name: 'Formulaire' }),
    ],
  });

  const result = () =>
    verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-1', 'pertinent'),
        verdict(
          'lnk-2',
          'non_pertinent',
          'L’intitulé ne dit pas la destination.',
          'Lire l’actualité « Travaux »',
        ),
        verdict('lnk-3', 'incertain', 'Plusieurs formulaires possibles.'),
      ],
    });

  it('pertinent : rien ; non pertinent et incertain : constats `ai`, sans test RGAA', () => {
    expect(result().findings).toEqual<Finding[]>([
      {
        criterion: '6.1',
        detector: 'ai-link',
        ruleId: 'ai-link-not-explicit',
        level: 'ai',
        message:
          "Lien « En savoir plus » (3 occurrences) : intitulé jugé non explicite par l'IA. Raison : L’intitulé ne dit pas la destination.",
        recommendation: "Proposition de l'IA : « Lire l’actualité « Travaux » »",
        evidence: [
          { kind: 'element', selector: '#a', html: '<a id="a" href="/actus/1">En savoir plus</a>' },
          { kind: 'element', selector: '#b' },
          { kind: 'excerpt', label: 'intitulé', value: 'En savoir plus' },
        ],
      },
      {
        criterion: '6.1',
        detector: 'ai-link',
        ruleId: 'ai-link-uncertain',
        level: 'ai',
        message:
          "Lien « Formulaire » : pertinence incertaine selon l'IA. Raison : Plusieurs formulaires possibles.",
        evidence: [
          { kind: 'element', selector: '#lnk-3', html: '<x id="lnk-3">' },
          { kind: 'excerpt', label: 'intitulé', value: 'Formulaire' },
        ],
      },
    ]);
  });

  it('aucun avertissement, rien de « non applicable » ; résultat valide', () => {
    expect(result().warnings).toEqual([]);
    expect(result().notApplicable).toEqual([]);
    expect(detectorResultSchema.parse(result())).toEqual(result());
  });

  it('constats dans l’ordre des éléments, pas dans celui de la réponse', () => {
    const reversed = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-3', 'incertain'),
        verdict('lnk-2', 'non_pertinent'),
        verdict('lnk-1', 'pertinent'),
      ],
    });
    expect(reversed.findings.map((f) => f.ruleId)).toEqual([
      'ai-link-not-explicit',
      'ai-link-uncertain',
    ]);
  });

  it('lien sans intitulé : message adapté, pas de preuve d’extrait vide', () => {
    const empty = sampleExcerpts({ links: [sampleLink('lnk-1', { name: '' })] });
    const [finding] = verdictsToResult(taskFor('6.1'), empty, {
      items: [verdict('lnk-1', 'non_pertinent', 'Aucun intitulé.')],
    }).findings;
    expect(finding?.message).toBe(
      "Lien sans intitulé : intitulé jugé non explicite par l'IA. Raison : Aucun intitulé.",
    );
    expect(finding?.evidence).toEqual([
      { kind: 'element', selector: '#lnk-1', html: '<x id="lnk-1">' },
    ]);
  });
});

describe('verdictsToResult : images (1.3)', () => {
  it('message, proposition et preuve de l’alternative', () => {
    const excerpts = sampleExcerpts({ images: [sampleImage('img-1', { alternative: 'logo' })] });
    const [finding] = verdictsToResult(taskFor('1.3'), excerpts, {
      items: [verdict('img-1', 'non_pertinent', 'Mot générique.', 'Mairie d’Exemple')],
    }).findings;
    expect(finding).toEqual<Finding>({
      criterion: '1.3',
      test: '1.3.1',
      detector: 'ai-image-alt',
      ruleId: 'ai-image-alt-not-relevant',
      level: 'ai',
      message:
        "Image « logo » : alternative jugée non pertinente par l'IA. Raison : Mot générique.",
      recommendation: "Proposition de l'IA : « Mairie d’Exemple »",
      evidence: [
        { kind: 'element', selector: '#img-1', html: '<x id="img-1">' },
        { kind: 'excerpt', label: 'alternative', value: 'logo' },
      ],
    });
  });

  it('incertain : ruleId et message', () => {
    const excerpts = sampleExcerpts({ images: [sampleImage('img-1', { alternative: 'Photo' })] });
    const [finding] = verdictsToResult(taskFor('1.3'), excerpts, {
      items: [verdict('img-1', 'incertain', 'Image non vue.')],
    }).findings;
    expect(finding?.ruleId).toBe('ai-image-alt-uncertain');
    expect(finding?.message).toBe(
      "Image « Photo » : pertinence incertaine selon l'IA. Raison : Image non vue.",
    );
  });

  it.each<[ImageExcerpt['kind'], string]>([
    ['img', '1.3.1'],
    ['role-img', '1.3.1'],
    ['area', '1.3.2'],
    ['input-image', '1.3.3'],
    ['svg', '1.3.6'],
  ])('type %s : test %s', (kind, test) => {
    const excerpts = sampleExcerpts({ images: [sampleImage('img-1', { kind })] });
    const [finding] = verdictsToResult(taskFor('1.3'), excerpts, {
      items: [verdict('img-1', 'non_pertinent')],
    }).findings;
    expect(finding?.test).toBe(test);
  });
});

describe('verdictsToResult : champs (11.2)', () => {
  it('message, sans test RGAA, preuve de l’étiquette', () => {
    const excerpts = sampleExcerpts({ fields: [sampleField('fld-1', { name: 'Champ 1' })] });
    const [finding] = verdictsToResult(taskFor('11.2'), excerpts, {
      items: [verdict('fld-1', 'non_pertinent', 'Générique.', 'Nom de naissance')],
    }).findings;
    expect(finding).toEqual<Finding>({
      criterion: '11.2',
      detector: 'ai-field-label',
      ruleId: 'ai-field-label-not-relevant',
      level: 'ai',
      message: "Champ « Champ 1 » : étiquette jugée non pertinente par l'IA. Raison : Générique.",
      recommendation: "Proposition de l'IA : « Nom de naissance »",
      evidence: [
        { kind: 'element', selector: '#fld-1', html: '<x id="fld-1">' },
        { kind: 'excerpt', label: 'étiquette', value: 'Champ 1' },
      ],
    });
  });

  it('incertain : ruleId', () => {
    const excerpts = sampleExcerpts({ fields: [sampleField('fld-1')] });
    const [finding] = verdictsToResult(taskFor('11.2'), excerpts, {
      items: [verdict('fld-1', 'incertain')],
    }).findings;
    expect(finding?.ruleId).toBe('ai-field-label-uncertain');
  });
});

describe('verdictsToResult : titre de page (8.6)', () => {
  const excerpts = sampleExcerpts({ page: samplePage({ title: 'Accueil' }) });

  it('non pertinent : test 8.6.1, preuve = extrait du titre seul', () => {
    const result = verdictsToResult(taskFor('8.6'), excerpts, {
      items: [verdict('page-title', 'non_pertinent', 'Titre générique.', 'État civil - Mairie')],
    });
    expect(result.findings).toEqual<Finding[]>([
      {
        criterion: '8.6',
        test: '8.6.1',
        detector: 'ai-page-title',
        ruleId: 'ai-page-title-not-relevant',
        level: 'ai',
        message:
          "Titre de page « Accueil » : titre jugé non pertinent par l'IA. Raison : Titre générique.",
        recommendation: "Proposition de l'IA : « État civil - Mairie »",
        evidence: [{ kind: 'excerpt', label: 'titre', value: 'Accueil' }],
      },
    ]);
    expect(result.notApplicable).toEqual([]);
  });

  it('incertain : ruleId', () => {
    const result = verdictsToResult(taskFor('8.6'), excerpts, {
      items: [verdict('page-title', 'incertain')],
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(['ai-page-title-uncertain']);
  });

  it('pertinent : aucun constat', () => {
    const result = verdictsToResult(taskFor('8.6'), excerpts, {
      items: [verdict('page-title', 'pertinent')],
    });
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it.each([null, '', '  '])('titre %j : aucune demande, « non applicable » proposé', (title) => {
    const noTitle = sampleExcerpts({ page: samplePage({ title }) });
    expect(verdictsToResult(taskFor('8.6'), noTitle, null)).toEqual({
      findings: [],
      notApplicable: ['8.6'],
      warnings: [],
    });
  });
});

describe('verdictsToResult : réponse incomplète ou anormale', () => {
  const excerpts = sampleExcerpts({
    links: [sampleLink('lnk-1'), sampleLink('lnk-2', { name: 'Accès' })],
  });

  it('élément sans verdict : constat incertain, raison fixe, avertissement', () => {
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [verdict('lnk-1', 'pertinent')],
    });
    expect(result.findings).toEqual<Finding[]>([
      {
        criterion: '6.1',
        detector: 'ai-link',
        ruleId: 'ai-link-uncertain',
        level: 'ai',
        message:
          "Lien « Accès » : pertinence incertaine selon l'IA. Raison : Le modèle n'a rendu aucun verdict pour cet élément.",
        evidence: [
          { kind: 'element', selector: '#lnk-2', html: '<x id="lnk-2">' },
          { kind: 'excerpt', label: 'intitulé', value: 'Accès' },
        ],
      },
    ]);
    expect(result.warnings).toEqual([
      "Le modèle n'a rendu aucun verdict pour lnk-2 : pertinence incertaine.",
    ]);
  });

  it('verdict d’un identifiant inconnu : ignoré, avertissement', () => {
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-1', 'pertinent'),
        verdict('lnk-2', 'pertinent'),
        verdict('lnk-99', 'non_pertinent'),
      ],
    });
    expect(result.findings).toEqual([]);
    expect(result.warnings).toEqual(['Verdict ignoré : identifiant inconnu « lnk-99 ».']);
  });

  it('deux verdicts pour un même élément : le premier est gardé, avertissement', () => {
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-1', 'pertinent'),
        verdict('lnk-2', 'non_pertinent', 'Premier.'),
        verdict('lnk-2', 'pertinent', 'Second.'),
      ],
    });
    expect(result.findings.map((f) => f.message)).toEqual([
      "Lien « Accès » : intitulé jugé non explicite par l'IA. Raison : Premier.",
    ]);
    expect(result.warnings).toEqual(['Verdict en double pour lnk-2 : seul le premier est gardé.']);
  });

  it('raison coupée à 300 caractères, proposition à 200 (« … » compris)', () => {
    const [finding] = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-1', 'pertinent'),
        verdict('lnk-2', 'non_pertinent', 'r'.repeat(400), 's'.repeat(400)),
      ],
    }).findings;
    expect(finding?.message).toBe(
      `Lien « Accès » : intitulé jugé non explicite par l'IA. Raison : ${'r'.repeat(299)}…`,
    );
    expect(finding?.recommendation).toBe(`Proposition de l'IA : « ${'s'.repeat(199)}… »`);
  });

  it('proposition vide ou blanche : pas de recommandation', () => {
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [
        verdict('lnk-1', 'non_pertinent', 'R.', ''),
        verdict('lnk-2', 'incertain', 'R.', ' '),
      ],
    });
    expect(result.findings.map((f) => f.recommendation)).toEqual([undefined, undefined]);
    expect(result.findings[0]).not.toHaveProperty('recommendation');
  });

  it('raison vide : message sans « Raison »', () => {
    const [finding] = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [verdict('lnk-1', 'pertinent'), verdict('lnk-2', 'non_pertinent', '  ')],
    }).findings;
    expect(finding?.message).toBe("Lien « Accès » : intitulé jugé non explicite par l'IA.");
  });

  it('au plus 10 preuves d’élément, HTML sur la première seulement', () => {
    const selectors = Array.from({ length: 12 }, (_, i) => `#s${i + 1}`);
    const many = sampleExcerpts({
      links: [sampleLink('lnk-1', {}, { selectors, count: 12 })],
    });
    const [finding] = verdictsToResult(taskFor('6.1'), many, {
      items: [verdict('lnk-1', 'non_pertinent')],
    }).findings;
    const elements = finding?.evidence.filter((e) => e.kind === 'element') ?? [];
    expect(elements.map((e) => e.selector)).toEqual(selectors.slice(0, 10));
    expect(elements.filter((e) => e.html !== undefined)).toHaveLength(1);
    expect(finding?.message).toContain('(12 occurrences)');
  });
});

describe('verdictsToResult : éléments non jugés', () => {
  it('au-delà de la limite : constat `review` après les jugements, mesure du nombre', () => {
    const excerpts = sampleExcerpts({
      links: [sampleLink('lnk-1', {}, { count: 3 }), sampleLink('lnk-2')],
      totals: { images: 0, links: 312, fields: 0 },
    });
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [verdict('lnk-1', 'pertinent'), verdict('lnk-2', 'non_pertinent')],
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual([
      'ai-link-not-explicit',
      'ai-link-not-judged',
    ]);
    expect(result.findings[1]).toEqual<Finding>({
      criterion: '6.1',
      detector: 'ai-link',
      ruleId: 'ai-link-not-judged',
      level: 'review',
      message: "308 liens sur 312 n'ont pas été jugés (limite de 40 par page) : à vérifier.",
      evidence: [{ kind: 'measure', name: 'éléments non jugés', value: 308 }],
    });
  });

  it('limite citée : celle de l’option', () => {
    const excerpts = sampleExcerpts({
      fields: [sampleField('fld-1')],
      totals: { images: 0, links: 0, fields: 6 },
    });
    const result = verdictsToResult(
      taskFor('11.2'),
      excerpts,
      { items: [verdict('fld-1', 'pertinent')] },
      { maxPerFamily: 1 },
    );
    expect(result.findings).toEqual([
      expect.objectContaining({
        ruleId: 'ai-field-label-not-judged',
        message: "5 champs sur 6 n'ont pas été jugés (limite de 1 par page) : à vérifier.",
      }),
    ]);
  });

  it('singulier, féminin : « 1 image sur 3 n’a pas été jugée »', () => {
    const excerpts = sampleExcerpts({
      images: [sampleImage('img-1'), sampleImage('img-2')],
      totals: { images: 3, links: 0, fields: 0 },
    });
    const result = verdictsToResult(taskFor('1.3'), excerpts, {
      items: [verdict('img-1', 'pertinent'), verdict('img-2', 'pertinent')],
    });
    expect(result.findings).toEqual([
      expect.objectContaining({
        ruleId: 'ai-image-alt-not-judged',
        message: "1 image sur 3 n'a pas été jugée (limite de 40 par page) : à vérifier.",
      }),
    ]);
    expect(result.findings[0]).not.toHaveProperty('test');
  });

  it('toutes les occurrences retenues : aucun constat', () => {
    const excerpts = sampleExcerpts({ links: [sampleLink('lnk-1', {}, { count: 4 })] });
    expect(excerpts.totals.links).toBe(4);
    const result = verdictsToResult(taskFor('6.1'), excerpts, {
      items: [verdict('lnk-1', 'pertinent')],
    });
    expect(result.findings).toEqual([]);
  });
});

describe('verdictsToResult : famille vide et avertissements de l’extraction', () => {
  it.each(['1.3', '6.1', '11.2'])('%s : famille vide, aucune demande → rien', (criterion) => {
    expect(verdictsToResult(taskFor(criterion), sampleExcerpts(), null)).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });

  const warnings = [
    '1 cadre : son contenu n’est pas jugé.',
    'Images : 40 jugées sur 41 relevées.',
    'Liens : 40 jugés sur 312 relevés (dédoublonnés : 50).',
    'Champs : 40 jugés sur 45 relevés.',
  ];

  it.each([
    ['1.3', [warnings[0], warnings[1]]],
    ['6.1', [warnings[0], warnings[2]]],
    ['11.2', [warnings[0], warnings[3]]],
    ['8.6', []],
  ])('%s : avertissements de sa famille et avertissements généraux', (criterion, expected) => {
    const excerpts = sampleExcerpts({ warnings });
    expect(verdictsToResult(taskFor(criterion), excerpts, null).warnings).toEqual(expected);
  });
});
