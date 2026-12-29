/**
 * @project AncestorTree
 * @file src/components/tree/__tests__/family-tree-layout.test.ts
 * @description Correctness and performance tests for the O(N) Map-indexed family tree layout builder
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { describe, it, expect } from 'vitest';
import type { Family, Person } from '@/types';
import type { TreeData } from '@/lib/supabase-data';
import {
  buildTreeLayout,
  computeCollapseNodesFromGeneration,
  getDefaultAutoCollapseGen,
} from '../family-tree-layout';

function makePerson(id: string, generation: number, gender: 1 | 2 = 1, name = id): Person {
  return {
    id,
    handle: id,
    display_name: name,
    gender,
    generation,
    is_living: true,
    is_patrilineal: gender === 1,
    privacy_level: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function makeFamily(id: string, fatherId: string | null, motherId: string | null, order = 0): Family {
  return {
    id,
    handle: id,
    father_id: fatherId ?? undefined,
    mother_id: motherId ?? undefined,
    sort_order: order,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function buildLargeTree(targetCount = 1000, maxGenerations = 11): TreeData {
  const people: Person[] = [];
  const families: Family[] = [];
  const children: { family_id: string; person_id: string; sort_order: number }[] = [];

  const root = makePerson('p-0', 1, 1, 'Cụ Tổ');
  people.push(root);
  let currentLevel = [root];
  let idx = 1;
  let famIdx = 0;

  while (people.length < targetCount && currentLevel.length > 0) {
    const nextLevel: Person[] = [];
    for (const parent of currentLevel) {
      if (people.length >= targetCount || parent.generation >= maxGenerations) break;
      const famId = `f-${famIdx++}`;
      families.push(makeFamily(famId, parent.id, null));
      const numChildren = Math.min(2, targetCount - people.length);
      for (let c = 0; c < numChildren; c++) {
        const child = makePerson(`p-${idx++}`, parent.generation + 1, c % 2 === 0 ? 1 : 2, `Thành viên ${idx}`);
        people.push(child);
        children.push({ family_id: famId, person_id: child.id, sort_order: c });
        nextLevel.push(child);
      }
    }
    currentLevel = nextLevel;
  }

  return { people, families, children };
}

describe('family-tree-layout', () => {
  it('lays out polygamy and parent-child hierarchies properly', () => {
    const data: TreeData = {
      people: [
        makePerson('h', 1, 1, 'Cha'),
        makePerson('w1', 1, 2, 'Vợ 1'),
        makePerson('w2', 1, 2, 'Vợ 2'),
        makePerson('c1', 2, 1, 'Con 1'),
        makePerson('c2', 2, 2, 'Con 2'),
      ],
      families: [
        makeFamily('f1', 'h', 'w1', 0),
        makeFamily('f2', 'h', 'w2', 1),
      ],
      children: [
        { family_id: 'f1', person_id: 'c1', sort_order: 0 },
        { family_id: 'f2', person_id: 'c2', sort_order: 0 },
      ],
    };

    const layout = buildTreeLayout(data, new Set(), 'all', null);
    expect(layout.nodes).toHaveLength(5);
    expect(layout.connections.filter((c) => c.type === 'couple')).toHaveLength(2);
    expect(layout.connections.filter((c) => c.type === 'parent-child')).toHaveLength(2);

    const hNode = layout.nodes.find((n) => n.person.id === 'h')!;
    const w1Node = layout.nodes.find((n) => n.person.id === 'w1')!;
    const w2Node = layout.nodes.find((n) => n.person.id === 'w2')!;
    expect(w1Node.x).toBeGreaterThan(hNode.x);
    expect(w2Node.x).toBeGreaterThan(w1Node.x);
  });

  it('keeps hasChildren=true on collapsed nodes so they can be re-expanded', () => {
    const data: TreeData = {
      people: [makePerson('root', 1), makePerson('child', 2)],
      families: [makeFamily('f1', 'root', null)],
      children: [{ family_id: 'f1', person_id: 'child', sort_order: 0 }],
    };

    const layout = buildTreeLayout(data, new Set(['root']), 'all', null);
    expect(layout.nodes).toHaveLength(1);
    expect(layout.nodes[0].isCollapsed).toBe(true);
    expect(layout.nodes[0].hasChildren).toBe(true);
  });

  it('computes auto-collapse nodes from a chosen generation', () => {
    const data = buildLargeTree(60, 7);
    expect(getDefaultAutoCollapseGen(data)).toBe(5);
    const collapsed = computeCollapseNodesFromGeneration(data, 4);
    expect(collapsed.size).toBeGreaterThan(0);
    for (const id of collapsed) {
      const p = data.people.find((x) => x.id === id)!;
      expect(p.generation).toBeGreaterThanOrEqual(4);
    }
    expect(computeCollapseNodesFromGeneration(data, 15).size).toBe(0);
  });

  it('supports ancestors, descendants, and branch filter modes', () => {
    const data: TreeData = {
      people: [
        makePerson('g1', 1),
        makePerson('g2a', 2),
        makePerson('g2b', 2),
        makePerson('g3', 3),
      ],
      families: [makeFamily('f1', 'g1', null), makeFamily('f2', 'g2a', null)],
      children: [
        { family_id: 'f1', person_id: 'g2a', sort_order: 0 },
        { family_id: 'f1', person_id: 'g2b', sort_order: 1 },
        { family_id: 'f2', person_id: 'g3', sort_order: 0 },
      ],
    };

    const anc = buildTreeLayout(data, new Set(), 'ancestors', 'g3');
    expect(anc.nodes.map((n) => n.person.id).sort()).toEqual(['g1', 'g2a', 'g3']);

    const branch = buildTreeLayout(data, new Set(), 'all', null, 'g2a');
    expect(branch.nodes.map((n) => n.person.id).sort()).toEqual(['g2a', 'g3']);
  });

  it('lays out 1,000 people across 11 generations in under 200ms', () => {
    const largeTree = buildLargeTree(1000, 11);
    expect(largeTree.people).toHaveLength(1000);

    const start = performance.now();
    const layout = buildTreeLayout(largeTree, new Set(), 'all', null);
    const elapsedMs = performance.now() - start;

    expect(layout.nodes).toHaveLength(1000);
    expect(layout.width).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(200);
  });
});
