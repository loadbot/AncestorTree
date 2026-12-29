/**
 * @project AncestorTree
 * @file src/components/tree/family-tree-layout.ts
 * @description O(1) Map-indexed hierarchical layout builder and auto-collapse helpers
 *              for the interactive family tree (handles 1,000+ members efficiently).
 * @version 1.0.0
 * @updated 2026-12-29
 */

import type { Person } from '@/types';
import type { TreeData } from '@/lib/supabase-data';

// ═══════════════════════════════════════════════════════════════════════════
// Layout Constants
// ═══════════════════════════════════════════════════════════════════════════

export const NODE_WIDTH = 160;
export const NODE_HEIGHT = 100;
export const LEVEL_HEIGHT = 165;
export const SIBLING_GAP = 20;
export const BRANCH_GAP = 60;
export const COUPLE_GAP = 16;
export const MINIMAP_WIDTH = 160;
export const MINIMAP_HEIGHT = 100;

export const DEFAULT_COLLAPSE_GEN = 15;
export const MIN_COLLAPSE_GEN = 1;
export const MAX_COLLAPSE_GEN = 99;
export const COLLAPSE_GEN_STORAGE_KEY = 'ancestortree_collapse_gen';

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export type ViewMode = 'all' | 'ancestors' | 'descendants';

export interface TreeNodeData {
  person: Person;
  x: number;
  y: number;
  isCollapsed: boolean;
  hasChildren: boolean;
  isVisible: boolean;
}

export interface TreeConnectionData {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: 'parent-child' | 'couple';
  isVisible: boolean;
}

export interface TreeLayoutResult {
  nodes: TreeNodeData[];
  connections: TreeConnectionData[];
  width: number;
  height: number;
  offsetX: number;
}

// ═══════════════════════════════════════════════════════════════════════════
// Auto-Collapse Helpers
// ═══════════════════════════════════════════════════════════════════════════

export function normalizeCollapseGen(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_COLLAPSE_GEN;
  return Math.min(MAX_COLLAPSE_GEN, Math.max(MIN_COLLAPSE_GEN, Math.round(value)));
}

/**
 * Returns the set of fathers who have at least one recorded child
 * using O(N) Set/Map indexing (no quadratic scans).
 */
export function findParentsWithChildren(data: TreeData): Set<string> {
  const familyHasChildren = new Set<string>();
  for (const child of data.children) {
    familyHasChildren.add(child.family_id);
  }
  const parents = new Set<string>();
  for (const family of data.families) {
    if (family.father_id && familyHasChildren.has(family.id)) {
      parents.add(family.father_id);
    }
  }
  return parents;
}

/**
 * Compute all node IDs to collapse when collapsing every branch starting at
 * generation `fromGen` and deeper.
 */
export function computeCollapseNodesFromGeneration(
  data: TreeData,
  fromGen: number,
): Set<string> {
  const parentsWithChildren = findParentsWithChildren(data);
  const toCollapse = new Set<string>();
  for (const person of data.people) {
    if ((person.generation || 1) >= fromGen && parentsWithChildren.has(person.id)) {
      toCollapse.add(person.id);
    }
  }
  return toCollapse;
}

/**
 * Default auto-collapse generation when user has no saved preference:
 * large trees (>50 people) show the first 4 generations relative to `minGen`,
 * smaller trees open completely.
 */
export function getDefaultAutoCollapseGen(data: TreeData): number {
  if (data.people.length <= 50) return DEFAULT_COLLAPSE_GEN;
  let minGen = Infinity;
  for (const person of data.people) {
    const gen = person.generation || 1;
    if (gen < minGen) minGen = gen;
  }
  return isFinite(minGen) ? minGen + 4 : DEFAULT_COLLAPSE_GEN;
}

// ═══════════════════════════════════════════════════════════════════════════
// Main Hierarchical Layout Builder (O(N) Indexed)
// ═══════════════════════════════════════════════════════════════════════════

export function buildTreeLayout(
  data: TreeData,
  collapsedNodes: Set<string>,
  viewMode: ViewMode,
  focusPersonId: string | null,
  filterRootId: string | null = null,
): TreeLayoutResult {
  const { people, families, children } = data;
  if (people.length === 0) {
    return { nodes: [], connections: [], width: 0, height: 0, offsetX: 0 };
  }

  // Build O(1) relationship indexes once per layout calculation
  const familyById = new Map<string, (typeof families)[number]>();
  const fatherToFamilies = new Map<string, (typeof families)[number][]>();
  const motherToFamilies = new Map<string, (typeof families)[number][]>();

  for (const family of families) {
    familyById.set(family.id, family);
    if (family.father_id) {
      let list = fatherToFamilies.get(family.father_id);
      if (!list) {
        list = [];
        fatherToFamilies.set(family.father_id, list);
      }
      list.push(family);
    }
    if (family.mother_id) {
      let list = motherToFamilies.get(family.mother_id);
      if (!list) {
        list = [];
        motherToFamilies.set(family.mother_id, list);
      }
      list.push(family);
    }
  }

  const childrenByFamily = new Map<string, (typeof children)[number][]>();
  const childToFamily = new Map<string, (typeof families)[number]>();

  for (const child of children) {
    let list = childrenByFamily.get(child.family_id);
    if (!list) {
      list = [];
      childrenByFamily.set(child.family_id, list);
    }
    list.push(child);

    if (!childToFamily.has(child.person_id)) {
      const fam = familyById.get(child.family_id);
      if (fam) childToFamily.set(child.person_id, fam);
    }
  }

  // Pre-sort children in each family by sort_order once
  for (const list of childrenByFamily.values()) {
    if (list.length > 1) {
      list.sort((a, b) => a.sort_order - b.sort_order);
    }
  }

  // Visible people selection
  const visibleIds = new Set<string>();

  const addDescendantsOf = (rootId: string) => {
    const stack = [rootId];
    while (stack.length > 0) {
      const personId = stack.pop()!;
      if (visibleIds.has(personId)) continue;
      visibleIds.add(personId);
      const fatherFams = fatherToFamilies.get(personId);
      if (fatherFams) {
        for (const fam of fatherFams) {
          if (fam.father_id && fam.father_id !== personId) visibleIds.add(fam.father_id);
          if (fam.mother_id && fam.mother_id !== personId) visibleIds.add(fam.mother_id);
          const famChildren = childrenByFamily.get(fam.id);
          if (famChildren) {
            for (const c of famChildren) {
              if (!visibleIds.has(c.person_id)) stack.push(c.person_id);
            }
          }
        }
      }
      const motherFams = motherToFamilies.get(personId);
      if (motherFams) {
        for (const fam of motherFams) {
          if (fam.father_id && fam.father_id !== personId) visibleIds.add(fam.father_id);
          if (fam.mother_id && fam.mother_id !== personId) visibleIds.add(fam.mother_id);
          const famChildren = childrenByFamily.get(fam.id);
          if (famChildren) {
            for (const c of famChildren) {
              if (!visibleIds.has(c.person_id)) stack.push(c.person_id);
            }
          }
        }
      }
    }
  };

  if (filterRootId) {
    addDescendantsOf(filterRootId);
  } else if (viewMode === 'all') {
    for (const p of people) visibleIds.add(p.id);
    const hideVisited = new Set<string>();
    const stack: string[] = [];
    for (const nodeId of collapsedNodes) {
      stack.push(nodeId);
    }
    while (stack.length > 0) {
      const personId = stack.pop()!;
      if (hideVisited.has(personId)) continue;
      hideVisited.add(personId);
      const fams = fatherToFamilies.get(personId);
      if (!fams) continue;
      for (const fam of fams) {
        const famChildren = childrenByFamily.get(fam.id);
        if (!famChildren) continue;
        for (const c of famChildren) {
          visibleIds.delete(c.person_id);
          if (!hideVisited.has(c.person_id)) stack.push(c.person_id);
        }
      }
    }
  } else if (viewMode === 'ancestors' && focusPersonId) {
    const stack = [focusPersonId];
    while (stack.length > 0) {
      const personId = stack.pop()!;
      if (visibleIds.has(personId)) continue;
      visibleIds.add(personId);
      const fam = childToFamily.get(personId);
      if (fam?.father_id && !visibleIds.has(fam.father_id)) stack.push(fam.father_id);
      if (fam?.mother_id && !visibleIds.has(fam.mother_id)) stack.push(fam.mother_id);
    }
  } else if (viewMode === 'descendants' && focusPersonId) {
    addDescendantsOf(focusPersonId);
  } else {
    for (const p of people) visibleIds.add(p.id);
  }

  const visiblePeople = people.filter((p) => visibleIds.has(p.id));
  if (visiblePeople.length === 0) {
    return { nodes: [], connections: [], width: 0, height: 0, offsetX: 0 };
  }

  // Wives positioned adjacent to husband (supports polygamy)
  const positionedAsWife = new Set<string>();
  for (const p of visiblePeople) {
    if (p.gender === 2) {
      const fams = motherToFamilies.get(p.id);
      if (fams && fams.some((f) => f.father_id && visibleIds.has(f.father_id))) {
        positionedAsWife.add(p.id);
      }
    }
  }

  // Memoized per-call lookups for visible children and wives
  const visibleChildrenCache = new Map<string, string[]>();
  const getVisibleChildrenAsFather = (personId: string): string[] => {
    const cached = visibleChildrenCache.get(personId);
    if (cached) return cached;
    const fams = fatherToFamilies.get(personId);
    if (!fams) {
      const empty: string[] = [];
      visibleChildrenCache.set(personId, empty);
      return empty;
    }
    const result: string[] = [];
    const seen = new Set<string>();
    for (const fam of fams) {
      const famChildren = childrenByFamily.get(fam.id);
      if (!famChildren) continue;
      for (const c of famChildren) {
        if (visibleIds.has(c.person_id) && !positionedAsWife.has(c.person_id) && !seen.has(c.person_id)) {
          seen.add(c.person_id);
          result.push(c.person_id);
        }
      }
    }
    visibleChildrenCache.set(personId, result);
    return result;
  };

  const hasAnyRecordedChild = (personId: string): boolean => {
    const fams = fatherToFamilies.get(personId);
    if (!fams) return false;
    for (const fam of fams) {
      const famChildren = childrenByFamily.get(fam.id);
      if (famChildren && famChildren.length > 0) return true;
    }
    return false;
  };

  const visibleWivesCache = new Map<string, string[]>();
  const getVisibleWives = (personId: string): string[] => {
    const cached = visibleWivesCache.get(personId);
    if (cached) return cached;
    const fams = fatherToFamilies.get(personId);
    if (!fams) {
      const empty: string[] = [];
      visibleWivesCache.set(personId, empty);
      return empty;
    }
    const wives: string[] = [];
    for (const fam of fams) {
      if (fam.mother_id && visibleIds.has(fam.mother_id)) {
        wives.push(fam.mother_id);
      }
    }
    visibleWivesCache.set(personId, wives);
    return wives;
  };

  // Root nodes: not positioned as wife, and no visible father
  const roots: string[] = [];
  for (const p of visiblePeople) {
    if (positionedAsWife.has(p.id)) continue;
    const parentFam = childToFamily.get(p.id);
    if (!parentFam?.father_id || !visibleIds.has(parentFam.father_id)) {
      roots.push(p.id);
    }
  }

  const siblingGap = (childA: string, childB: string): number => {
    const aHasKids = !collapsedNodes.has(childA) && getVisibleChildrenAsFather(childA).length > 0;
    const bHasKids = !collapsedNodes.has(childB) && getVisibleChildrenAsFather(childB).length > 0;
    return aHasKids || bHasKids ? BRANCH_GAP : SIBLING_GAP;
  };

  // Bottom-up subtree widths (with cycle guard)
  const subtreeWidths = new Map<string, number>();
  const widthInProgress = new Set<string>();
  const computeSubtreeWidth = (personId: string): number => {
    const cached = subtreeWidths.get(personId);
    if (cached !== undefined) return cached;
    if (widthInProgress.has(personId)) return NODE_WIDTH;
    widthInProgress.add(personId);

    const wives = getVisibleWives(personId);
    const visChildren = collapsedNodes.has(personId) ? [] : getVisibleChildrenAsFather(personId);
    const coupleWidth = NODE_WIDTH + wives.length * (COUPLE_GAP + NODE_WIDTH);
    let childrenWidth = 0;
    for (let i = 0; i < visChildren.length; i++) {
      childrenWidth += computeSubtreeWidth(visChildren[i]);
      if (i < visChildren.length - 1) {
        childrenWidth += siblingGap(visChildren[i], visChildren[i + 1]);
      }
    }

    widthInProgress.delete(personId);
    const result = Math.max(coupleWidth, childrenWidth);
    subtreeWidths.set(personId, result);
    return result;
  };
  for (const root of roots) computeSubtreeWidth(root);

  // Top-down X positioning (with cycle guard)
  const xPositions = new Map<string, number>();
  const assignPositions = (personId: string, startX: number) => {
    if (xPositions.has(personId)) return;
    const sw = subtreeWidths.get(personId) || NODE_WIDTH;
    const wives = getVisibleWives(personId);
    const visChildren = collapsedNodes.has(personId) ? [] : getVisibleChildrenAsFather(personId);
    const coupleWidth = NODE_WIDTH + wives.length * (COUPLE_GAP + NODE_WIDTH);
    const centerX = startX + sw / 2;

    const fatherX = centerX - coupleWidth / 2;
    xPositions.set(personId, fatherX);
    let nextWifeX = fatherX + NODE_WIDTH + COUPLE_GAP;
    for (const wifeId of wives) {
      if (!xPositions.has(wifeId)) {
        xPositions.set(wifeId, nextWifeX);
      }
      nextWifeX += NODE_WIDTH + COUPLE_GAP;
    }

    if (visChildren.length > 0) {
      let totalChildW = 0;
      for (let i = 0; i < visChildren.length; i++) {
        totalChildW += subtreeWidths.get(visChildren[i]) || NODE_WIDTH;
        if (i < visChildren.length - 1) {
          totalChildW += siblingGap(visChildren[i], visChildren[i + 1]);
        }
      }
      let childX = centerX - totalChildW / 2;
      for (let i = 0; i < visChildren.length; i++) {
        assignPositions(visChildren[i], childX);
        childX += subtreeWidths.get(visChildren[i]) || NODE_WIDTH;
        if (i < visChildren.length - 1) {
          childX += siblingGap(visChildren[i], visChildren[i + 1]);
        }
      }
    }
  };

  let rootStartX = 0;
  for (const root of roots) {
    assignPositions(root, rootStartX);
    rootStartX += (subtreeWidths.get(root) || NODE_WIDTH) + SIBLING_GAP * 2;
  }

  let minGen = Infinity;
  for (const p of visiblePeople) {
    const gen = p.generation || 1;
    if (gen < minGen) minGen = gen;
  }
  if (!isFinite(minGen)) minGen = 1;

  const nodes: TreeNodeData[] = [];
  const personPos = new Map<string, { x: number; y: number }>();

  for (const person of visiblePeople) {
    const x = xPositions.get(person.id);
    if (x === undefined) continue;
    const y = (person.generation - minGen) * LEVEL_HEIGHT + 20;
    const isCollapsed = collapsedNodes.has(person.id);
    const hasChildren =
      isCollapsed && viewMode === 'all'
        ? hasAnyRecordedChild(person.id)
        : getVisibleChildrenAsFather(person.id).length > 0;
    nodes.push({
      person,
      x,
      y,
      isCollapsed,
      hasChildren,
      isVisible: true,
    });
    personPos.set(person.id, { x, y });
  }

  // Build connections via O(1) childrenByFamily lookup
  const connections: TreeConnectionData[] = [];
  for (const family of families) {
    const fatherPos = family.father_id ? personPos.get(family.father_id) : undefined;
    const motherPos = family.mother_id ? personPos.get(family.mother_id) : undefined;
    if (!fatherPos && !motherPos) continue;

    if (fatherPos && motherPos) {
      connections.push({
        id: `couple-${family.id}`,
        x1: motherPos.x - COUPLE_GAP,
        y1: fatherPos.y + NODE_HEIGHT / 2,
        x2: motherPos.x,
        y2: motherPos.y + NODE_HEIGHT / 2,
        type: 'couple',
        isVisible: true,
      });
    }

    const parentIsCollapsed =
      (family.father_id && collapsedNodes.has(family.father_id)) ||
      (!family.father_id && family.mother_id && collapsedNodes.has(family.mother_id));
    if (parentIsCollapsed) continue;

    const parentPos = fatherPos ?? motherPos!;
    const familyCenterX =
      fatherPos && motherPos
        ? (fatherPos.x + NODE_WIDTH + motherPos.x) / 2
        : parentPos.x + NODE_WIDTH / 2;

    const famChildren = childrenByFamily.get(family.id);
    if (!famChildren) continue;
    for (const child of famChildren) {
      const childPos = personPos.get(child.person_id);
      if (childPos) {
        connections.push({
          id: `child-${family.id}-${child.person_id}`,
          x1: familyCenterX,
          y1: parentPos.y + NODE_HEIGHT,
          x2: childPos.x + NODE_WIDTH / 2,
          y2: childPos.y,
          type: 'parent-child',
          isVisible: true,
        });
      }
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x + NODE_WIDTH > maxX) maxX = n.x + NODE_WIDTH;
    if (n.y + NODE_HEIGHT > maxY) maxY = n.y + NODE_HEIGHT;
  }
  if (!isFinite(minX)) {
    minX = 0;
    maxX = 0;
  }

  return {
    nodes,
    connections,
    width: maxX - minX + 100,
    height: maxY + 50,
    offsetX: -minX + 50,
  };
}
