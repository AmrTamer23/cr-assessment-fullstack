import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrListComponent } from './cr-list.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Starts the load without waiting for it. `arrange` runs before ngOnInit, so `failNext` can be set first. */
async function start(user: ReqUser, arrange?: (api: CrApiService) => void): Promise<ComponentFixture<CrListComponent>> {
	TestBed.configureTestingModule({
		imports: [CrListComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	arrange?.(TestBed.inject(CrApiService));
	const fixture = TestBed.createComponent(CrListComponent);
	fixture.detectChanges(); // ngOnInit -> load()
	return fixture;
}

/** Starts the load and lets it settle. */
async function render(user: ReqUser, arrange?: (api: CrApiService) => void): Promise<ComponentFixture<CrListComponent>> {
	const fixture = await start(user, arrange);
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded/empty/error state
	return fixture;
}

/** Goes through the select so the (change) binding is covered too. */
function selectStatus(fixture: ComponentFixture<CrListComponent>, status: string): void {
	const select: HTMLSelectElement = fixture.nativeElement.querySelector('.cr-list__filter');
	select.value = status;
	select.dispatchEvent(new Event('change'));
	fixture.detectChanges();
}

describe('CrListComponent', () => {
	it('renders a row per change request in the user org', async () => {
		const fixture = await render(users.approver);
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3); // org-alpha: CR-1, CR-2, CR-3
	});

	it('shows the empty state when the org has no change requests', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	describe('status filter', () => {
		it('narrows the rendered rows to the selected status', async () => {
			const fixture = await render(users.approver);
			selectStatus(fixture, 'PENDING_APPROVAL');
			const rows = fixture.nativeElement.querySelectorAll('.cr-list__row');
			expect(rows.length).toBe(1);
			expect(rows[0].textContent).toContain('CR-1');
		});

		it('restores every row when the filter returns to ALL', async () => {
			const fixture = await render(users.approver);
			selectStatus(fixture, 'DRAFT');
			selectStatus(fixture, 'ALL');
			expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3);
		});

		it('shows a no-matches message instead of an empty table', async () => {
			const fixture = await render(users.approver); // org-alpha has no CANCELLED CRs
			selectStatus(fixture, 'CANCELLED');
			const el = fixture.nativeElement;
			expect(el.querySelector('.cr-list__table')).toBeNull();
			expect(el.querySelector('.cr-list__no-matches').textContent).toContain('CANCELLED');
			expect(el.querySelector('.cr-list__empty')).toBeNull(); // not the org-empty message
		});
	});

	describe('view states', () => {
		it('shows only the loading message while the request is in flight', async () => {
			const fixture = await start(users.approver); // not flushed
			const el = fixture.nativeElement;
			expect(el.querySelector('.cr-list__loading')).not.toBeNull();
			expect(el.querySelector('.cr-list__empty')).toBeNull();
			expect(el.querySelector('.cr-list__no-matches')).toBeNull();
			expect(el.querySelector('.cr-list__table')).toBeNull();
		});

		it('shows only the error message when the load fails', async () => {
			const fixture = await render(users.approver, (api) => (api.failNext = true));
			const el = fixture.nativeElement;
			expect(el.querySelector('.cr-list__error')).not.toBeNull();
			expect(el.querySelector('.cr-list__empty')).toBeNull();
			expect(el.querySelector('.cr-list__no-matches')).toBeNull();
			expect(el.querySelector('.cr-list__table')).toBeNull();
		});

		it('recovers from an error when the retry succeeds', async () => {
			const fixture = await render(users.approver, (api) => (api.failNext = true));
			fixture.nativeElement.querySelector('.cr-list__error button').click(); // Retry
			await flush();
			fixture.detectChanges();
			expect(fixture.nativeElement.querySelector('.cr-list__error')).toBeNull();
			expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3);
		});
	});
});
