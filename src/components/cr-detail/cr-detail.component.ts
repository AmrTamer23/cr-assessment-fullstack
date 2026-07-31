import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, TimelineEntry } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { computeDiff, DiffRow } from '../diff.util';
import { formatMoney } from '../../common/money.util';
import { canApprovePolicy } from '../../common/permissions';
import { meaningfulText } from '../../common/validators';

const MIN_REASON_LENGTH = 5;

/**
 * Change Request DETAIL page: loads a CR and renders the diff/preview, the approval timeline, and
 * permission-aware Approve/Reject actions. `load`, the diff binding, and the template skeleton are
 * provided; the timeline ordering, permission gating, actions, and reject validation are yours.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
})
export class CrDetailComponent implements OnChanges {
	@Input() id!: string;
	@Output() changed = new EventEmitter<CrDetail>();

	state: ViewState<CrDetail> = idle();
	submitting = false;
	actionError?: string;
	rejectControl = new FormControl<string>('', { nonNullable: true, validators: [meaningfulText(MIN_REASON_LENGTH)] });

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnChanges(): void {
		void this.load();
	}

	async load(): Promise<void> {
		const requestedId = this.id;
		this.state = loading();
		this.actionError = undefined;
		try {
			const detail = await this.api.getChangeRequest(this.session.user, requestedId);
			if (requestedId !== this.id) return;
			this.state = { status: 'loaded', data: detail };
		} catch (err) {
			if (requestedId !== this.id) return;
			this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	get detail(): CrDetail | null {
		return this.state.data;
	}

	get diff(): DiffRow[] {
		return this.detail ? computeDiff(this.detail.baselineLineItems, this.detail.proposedLineItems) : [];
	}

	describeChange(row: DiffRow): string {
		const before = row.baseline?.description;
		const after = row.proposed?.description;
		if (before && after) return before === after ? before : `${before} → ${after}`;
		return before ?? after ?? '—';
	}

	/** Approval timeline, oldest-first. */
	get timeline(): TimelineEntry[] {
		return [...(this.detail?.audit ?? [])].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
	}

	/** No reject policy exists in the `cr_{action}_{scope}` convention, so reject uses approve authority. */
	private get canReview(): boolean {
		return canApprovePolicy(this.session.user);
	}

	/** Whether the current user may approve the loaded CR. */
	get canApprove(): boolean {
		return this.detail?.status === 'PENDING_APPROVAL' && this.canReview;
	}

	/** Whether the current user may reject the loaded CR. */
	get canReject(): boolean {
		return this.detail?.status === 'PENDING_APPROVAL' && this.canReview;
	}

	get rejectReasonError(): string | null {
		if (this.rejectControl.valid) return null;
		return this.rejectControl.hasError('required') ? 'Please enter a reason.' : `Please give at least ${MIN_REASON_LENGTH} characters.`;
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	async approve(): Promise<void> {
		if (!this.canApprove || this.submitting) return;
		this.actionError = undefined;
		this.submitting = true;
		try {
			const updatedDetail = await this.api.approve(this.session.user, this.id, new Date().toISOString());
			this.state = { status: 'loaded', data: updatedDetail };
			this.changed.emit(updatedDetail);
		} catch (err) {
			this.actionError = (err as Error).message;
		} finally {
			this.submitting = false;
		}
	}

	async reject(): Promise<void> {
		if (!this.canReject || this.submitting) return;
		this.actionError = undefined;
		this.rejectControl.markAsTouched(); // otherwise the inline reason error stays hidden
		if (this.rejectControl.invalid) return;
		this.submitting = true;
		try {
			const updatedDetail = await this.api.reject(this.session.user, this.id, new Date().toISOString(), this.rejectControl.value.trim());
			this.state = { status: 'loaded', data: updatedDetail };
			this.rejectControl.reset();
			this.changed.emit(updatedDetail);
		} catch (err) {
			this.actionError = (err as Error).message;
		} finally {
			this.submitting = false;
		}
	}
}
