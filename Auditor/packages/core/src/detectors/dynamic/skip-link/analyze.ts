import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { SKIP_LINK_DETECTOR_ID } from './ids.ts';
import type { SkipLinkCandidate, SkipLinkProbe } from './probe.ts';

const label = (target: FocusTarget): string => target.name || target.selector;

const element = (target: FocusTarget): Evidence => ({
  kind: 'element',
  selector: target.selector,
  html: target.html,
});

function finding(
  fields: Pick<Finding, 'test' | 'ruleId' | 'level' | 'message'>,
  evidence: Evidence[],
): Finding {
  return { criterion: '12.7', detector: SKIP_LINK_DETECTOR_ID, ...fields, evidence };
}

/** Fonctionnement (cible absente, ou Tab qui ne part pas de la cible), visibilité, cible. */
function linkFindings(chosen: SkipLinkCandidate, probe: SkipLinkProbe): Finding[] {
  const name = label(chosen.link);
  const withTarget =
    chosen.target === null
      ? [element(chosen.link)]
      : [element(chosen.link), element(chosen.target)];
  const findings: Finding[] = [];

  if (chosen.target === null) {
    findings.push(
      finding(
        {
          test: '12.7.2',
          ruleId: 'skip-link-target-missing',
          level: 'certain',
          message: `Le lien d'évitement « ${name} » mène à #${chosen.fragment}, absent de la page.`,
        },
        [element(chosen.link)],
      ),
    );
  } else if (probe.activation?.position === 'before') {
    const nextName = label(probe.activation.next);
    findings.push(
      finding(
        {
          test: '12.7.2',
          ruleId: 'skip-link-not-functional',
          level: 'certain',
          message: `Après activation du lien d'évitement « ${name} », la tabulation ne part pas de sa cible (élément suivant : « ${nextName} »).`,
        },
        withTarget,
      ),
    );
  }

  if (!chosen.visibleOnFocus) {
    findings.push(
      finding(
        {
          test: '12.7.2',
          ruleId: 'skip-link-hidden',
          level: 'review',
          message: `Le lien d'évitement « ${name} » n'est pas visible quand il a le focus.`,
        },
        [element(chosen.link)],
      ),
    );
  }

  if (chosen.targetVsMain === 'unrelated') {
    findings.push(
      finding(
        {
          test: '12.7.1',
          ruleId: 'skip-link-target-not-main',
          level: 'review',
          message: `Le lien d'évitement « ${name} » mène à #${chosen.fragment}, hors de la zone de contenu principal (main).`,
        },
        withTarget,
      ),
    );
  }
  return findings;
}

/** Relevé → constats 12.7. Pure. */
export function analyzeSkipLink(probe: SkipLinkProbe): DetectorResult {
  const [first] = probe.reached;
  const chosen = probe.chosen === null ? undefined : probe.candidates[probe.chosen];
  let findings: Finding[] = [];
  if (chosen !== undefined) {
    findings = linkFindings(chosen, probe);
  } else if (first !== undefined) {
    findings = [
      finding(
        {
          test: '12.7.1',
          ruleId: 'skip-link-missing',
          level: 'review',
          message: `Aucun lien d'évitement parmi les ${probe.reached.length} premiers éléments atteints au clavier (premier : <${first.tag}> « ${label(first)} »).`,
        },
        [element(first)],
      ),
    ];
  }
  return { findings, notApplicable: [], warnings: [] };
}
