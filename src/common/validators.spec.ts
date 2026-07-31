import { FormControl } from '@angular/forms';
import { meaningfulText } from './validators';

const check = (value: string) => meaningfulText(5)(new FormControl(value));

describe('meaningfulText', () => {
	it('rejects an empty value as required', () => {
		expect(check('')).toEqual({ required: true });
	});

	it('rejects a whitespace-only value as required', () => {
		expect(check('       ')).toEqual({ required: true });
	});

	it('rejects a value shorter than the minimum', () => {
		expect(check('abc')).toEqual({ minlength: { requiredLength: 5, actualLength: 3 } });
	});

	it('measures length after trimming', () => {
		expect(check('  abc  ')).toEqual({ minlength: { requiredLength: 5, actualLength: 3 } });
	});

	it('accepts a value that is long enough once trimmed', () => {
		expect(check('  bad supplier  ')).toBeNull();
	});
});
