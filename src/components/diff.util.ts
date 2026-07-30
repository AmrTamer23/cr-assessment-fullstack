import { LineItem } from '../models/cr.models';

export type DiffKind = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DiffRow {
	sku: string;
	kind: DiffKind;
	baseline?: LineItem;
	proposed?: LineItem;
}

/**
 * True when every reviewable field of a line item is identical. A line counts as changed if its
 * quantity, unit price OR description moved — a supplier swap keeps the money the same but is still
 * material to an approver, so it must not be hidden as "unchanged".
 */
function isSameLine(a: LineItem, b: LineItem): boolean {
	return a.quantity === b.quantity && a.unitPrice === b.unitPrice && a.description === b.description;
}

/**
 * Compute the line-item diff shown in the preview panel: which SKUs were added, removed, changed,
 * or left unchanged between the baseline and the proposed line items. SKU is the identity of a line.
 */
export function computeDiff(baseline: LineItem[], proposed: LineItem[]): DiffRow[] {
	const rows: DiffRow[] = [];
	const proposedBySku = new Map(proposed.map((p) => [p.sku, p]));
	const baselineBySku = new Map(baseline.map((b) => [b.sku, b]));

	for (const b of baseline) {
		const p = proposedBySku.get(b.sku);
		if (!p) {
			rows.push({ sku: b.sku, kind: 'removed', baseline: b });
			continue;
		}
		rows.push({ sku: b.sku, kind: isSameLine(b, p) ? 'unchanged' : 'changed', baseline: b, proposed: p });
	}
	for (const p of proposed) {
		if (!baselineBySku.has(p.sku)) {
			rows.push({ sku: p.sku, kind: 'added', proposed: p });
		}
	}
	return rows;
}
