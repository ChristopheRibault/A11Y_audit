import { describe, expect, it } from 'vitest';
import { createDomInventoryDetector } from './dom-inventory-detector.ts';

describe('createDomInventoryDetector', () => {
  it('identité : id dom-inventory, statique, version 1.0.0', () => {
    expect(createDomInventoryDetector()).toMatchObject({
      id: 'dom-inventory',
      kind: 'static',
      version: '1.0.0',
    });
  });

  it('ne couvre aucun critère : il ne peut pas rendre un critère « aucun problème détecté »', () => {
    expect(createDomInventoryDetector().criteria).toEqual([]);
  });
});
