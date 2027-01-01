import { describe, expect, it } from 'vitest';
import { parseDecision, totals } from './decision.js';

const cell = (score: number) => ({ score, basis: 'Example input', assumption: true });
const sample = {
	question: 'Choose one',
	options: ['A', 'B'],
	criteria: [
		{ name: 'Speed', weight: 70, cells: [cell(90), cell(10)] },
		{ name: 'Cost', weight: 30, cells: [cell(10), cell(90)] }
	]
};

describe('Decision Mode', () => {
	it('normalizes priorities, handles ties and preserves input evidence', () => {
		const data = parseDecision(JSON.stringify(sample));
		expect(totals(data, [70, 30])).toEqual([66, 34]);
		expect(totals(data, [1, 3])).toEqual([30, 70]);
		expect(totals(data, [1, 1])).toEqual([50, 50]);
		expect(totals(data, [0, 0])).toBeNull();
		expect(data).toEqual(sample);
	});

	it('rejects malformed, incomplete or unsupported scores', () => {
		expect(parseDecision('{')).toBeNull();
		for (const cells of [[cell(2)], [cell(-1), cell(2)], [cell(101), cell(2)],
			[cell(2), { score: 3 }]]) {
			const criteria = [{ ...sample.criteria[0], cells }];
			expect(parseDecision(JSON.stringify({ ...sample, criteria }))).toBeNull();
		}
	});
});
