import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * Requires a non-blank value of at least `minLength` characters, measured AFTER trimming — the
 * control must judge the same string the caller submits, or whitespace passes validation and
 * arrives empty.
 */
export function meaningfulText(minLength: number): ValidatorFn {
	return (control: AbstractControl): ValidationErrors | null => {
		const text = (control.value ?? '').trim();
		if (!text) return { required: true };
		return text.length < minLength ? { minlength: { requiredLength: minLength, actualLength: text.length } } : null;
	};
}
