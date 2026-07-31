import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { CrDetail, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Type a rejection reason the way a user does. */
function typeReason(fixture: ComponentFixture<CrDetailComponent>, text: string): void {
	const box: HTMLTextAreaElement = fixture.nativeElement.querySelector('.cr-actions__reason');
	box.value = text;
	box.dispatchEvent(new Event('input'));
	fixture.detectChanges();
}

function button(fixture: ComponentFixture<CrDetailComponent>, selector: string): HTMLButtonElement {
	return fixture.nativeElement.querySelector(selector);
}

async function render(user: ReqUser, id: string): Promise<ComponentFixture<CrDetailComponent>> {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentRef.setInput('id', id);
	fixture.detectChanges(); // ngOnChanges -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded state
	return fixture;
}

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
	});

	it('enables Approve for a permitted approver on a pending CR', async () => {
		const fixture = await render(users.approver, 'CR-1'); // approver: cr_a_o
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(false);
	});

	it('disables Approve on a CR that is no longer pending, even for a permitted approver', async () => {
		const fixture = await render(users.approver, 'CR-2'); // CR-2 is APPLIED
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
	});

	it('keeps the Reject controls visible but disabled for a read-only viewer', async () => {
		const fixture = await render(users.viewer, 'CR-1');
		const rejectBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__reject-btn');
		const fieldset: HTMLFieldSetElement = fixture.nativeElement.querySelector('.cr-actions__reject');
		expect(rejectBtn).not.toBeNull(); // shown, not hidden
		expect(rejectBtn.disabled).toBe(true);
		expect(fieldset.disabled).toBe(true);
	});

	it('loads the new change request when the id input changes', async () => {
		const fixture = await render(users.approver, 'CR-1');
		fixture.componentRef.setInput('id', 'CR-2');
		fixture.detectChanges(); // ngOnChanges -> load()
		await flush();
		fixture.detectChanges();
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Replace SKU-B supplier');
	});

	it('ignores a response that a newer request has superseded', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const api = TestBed.inject(CrApiService);
		const real = api.getChangeRequest.bind(api);
		// CR-2 answers slowly, CR-3 quickly, so the older request resolves last.
		jest.spyOn(api, 'getChangeRequest').mockImplementation((user, id) => {
			api.latencyMs = id === 'CR-2' ? 60 : 0;
			return real(user, id);
		});

		fixture.componentRef.setInput('id', 'CR-2');
		fixture.detectChanges();
		fixture.componentRef.setInput('id', 'CR-3');
		fixture.detectChanges();
		await wait(120);
		fixture.detectChanges();

		expect(fixture.componentInstance.detail?.id).toBe('CR-3');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Extend agreement term');
	});

	it('renders the timeline oldest first', async () => {
		const fixture = await render(users.approver, 'CR-1'); // CR-1's audit is stored newest-first
		const actions = [...fixture.nativeElement.querySelectorAll('.cr-timeline__action')].map((el) => el.textContent.trim());
		expect(actions).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
	});

	it('leaves the loaded audit data in the order the API returned it', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.componentInstance.detail?.audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
	});

	describe('diff panel', () => {
		it('shows both descriptions when only the description changed', async () => {
			const fixture = await render(users.approver, 'CR-2'); // SKU-B: same qty and price, new supplier
			const row = fixture.nativeElement.querySelector('.cr-diff__row');
			expect(row.querySelector('.cr-diff__kind').textContent.trim()).toBe('changed');
			expect(row.querySelector('.cr-diff__description').textContent.trim()).toBe('Widget B → Widget B (new supplier)');
		});

		it('shows the description once when it did not change', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const cells = [...fixture.nativeElement.querySelectorAll('.cr-diff__description')].map((c: Element) => c.textContent?.trim());
			expect(cells).toEqual(['Widget A', 'Widget B']);
		});
	});

	describe('approve', () => {
		it('applies the new status and audit entry from the response', async () => {
			const fixture = await render(users.approver, 'CR-1');
			button(fixture, '.cr-actions__approve').click();
			await flush();
			fixture.detectChanges();

			const el = fixture.nativeElement;
			expect(el.querySelector('.cr-detail__header .cr-status').textContent.trim()).toBe('APPROVED');
			expect([...el.querySelectorAll('.cr-timeline__action')].map((a: Element) => a.textContent?.trim())).toContain('APPROVE');
			expect(button(fixture, '.cr-actions__approve').disabled).toBe(true);
		});

		it('records the acting user and an ISO timestamp', async () => {
			const fixture = await render(users.approver, 'CR-1');
			button(fixture, '.cr-actions__approve').click();
			await flush();

			const entry = fixture.componentInstance.detail?.audit.at(-1);
			expect(entry?.byUserId).toBe('mona');
			expect(entry?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		});

		it('surfaces the error and leaves the change request untouched when the call fails', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).failNext = true;
			button(fixture, '.cr-actions__approve').click();
			await flush();
			fixture.detectChanges();

			const el = fixture.nativeElement;
			expect(el.querySelector('.cr-actions__error').textContent).toContain('Network error');
			expect(el.querySelector('.cr-detail__header .cr-status').textContent.trim()).toBe('PENDING_APPROVAL');
			expect(button(fixture, '.cr-actions__approve').disabled).toBe(false);
		});

		it('clears a previous error once a retry succeeds', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).failNext = true;
			button(fixture, '.cr-actions__approve').click();
			await flush();
			fixture.detectChanges();

			button(fixture, '.cr-actions__approve').click();
			await flush();
			fixture.detectChanges();
			expect(fixture.nativeElement.querySelector('.cr-actions__error')).toBeNull();
		});

		it('disables both actions while the request is in flight', async () => {
			const fixture = await render(users.approver, 'CR-1');
			TestBed.inject(CrApiService).latencyMs = 20;
			button(fixture, '.cr-actions__approve').click();
			fixture.detectChanges();

			expect(button(fixture, '.cr-actions__approve').disabled).toBe(true);
			expect(button(fixture, '.cr-actions__reject-btn').disabled).toBe(true);
			await wait(40);
		});

		it('ignores a second click while the first is still in flight', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const api = TestBed.inject(CrApiService);
			api.latencyMs = 20;
			const spy = jest.spyOn(api, 'approve');

			button(fixture, '.cr-actions__approve').click();
			button(fixture, '.cr-actions__approve').click();
			await wait(40);
			fixture.detectChanges();

			expect(spy).toHaveBeenCalledTimes(1);
			expect(fixture.componentInstance.detail?.audit.filter((e) => e.action === 'APPROVE').length).toBe(1);
		});
	});

	describe('reject', () => {
		it('keeps Reject disabled until the reason is acceptable', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(button(fixture, '.cr-actions__reject-btn').disabled).toBe(true);

			typeReason(fixture, '       ');
			expect(button(fixture, '.cr-actions__reject-btn').disabled).toBe(true);

			typeReason(fixture, 'abc');
			expect(button(fixture, '.cr-actions__reject-btn').disabled).toBe(true);

			typeReason(fixture, 'bad supplier');
			expect(button(fixture, '.cr-actions__reject-btn').disabled).toBe(false);
		});

		it('never calls the API with an unacceptable reason', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const spy = jest.spyOn(TestBed.inject(CrApiService), 'reject');

			typeReason(fixture, '       ');
			await fixture.componentInstance.reject();
			await flush();

			expect(spy).not.toHaveBeenCalled();
			expect(fixture.componentInstance.detail?.status).toBe('PENDING_APPROVAL');
		});

		it('explains the problem once the user has tried to reject', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(fixture.nativeElement.querySelector('.cr-actions__reason-error')).toBeNull();

			await fixture.componentInstance.reject();
			fixture.detectChanges();
			expect(fixture.nativeElement.querySelector('.cr-actions__reason-error').textContent).toContain('Please enter a reason.');
		});

		it('sends a trimmed reason and clears the box on success', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, '  bad supplier  ');
			button(fixture, '.cr-actions__reject-btn').click();
			await flush();
			fixture.detectChanges();

			expect(fixture.componentInstance.detail?.status).toBe('REJECTED');
			expect(fixture.componentInstance.detail?.audit.at(-1)?.note).toBe('bad supplier');
			expect(fixture.componentInstance.rejectControl.value).toBe('');
		});

		it('announces the change so other views can refresh', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const emitted: CrDetail[] = [];
			fixture.componentInstance.changed.subscribe((d) => emitted.push(d));

			typeReason(fixture, 'bad supplier');
			button(fixture, '.cr-actions__reject-btn').click();
			await flush();

			expect(emitted.map((d) => d.status)).toEqual(['REJECTED']);
		});

		it('announces nothing when the call fails', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const emitted: CrDetail[] = [];
			fixture.componentInstance.changed.subscribe((d) => emitted.push(d));

			typeReason(fixture, 'bad supplier');
			TestBed.inject(CrApiService).failNext = true;
			button(fixture, '.cr-actions__reject-btn').click();
			await flush();

			expect(emitted).toEqual([]);
		});

		it('keeps the typed reason when the call fails', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, 'bad supplier');
			TestBed.inject(CrApiService).failNext = true;
			button(fixture, '.cr-actions__reject-btn').click();
			await flush();
			fixture.detectChanges();

			expect(fixture.componentInstance.rejectControl.value).toBe('bad supplier');
			expect(fixture.nativeElement.querySelector('.cr-actions__error').textContent).toContain('Network error');
		});
	});
});
