# Implementation Notes

## 1. What I changed

The diff bug: `computeDiff` only compared `unitPrice`, so a quantity change came back as unchanged. It
now compares quantity, price and description. I wrote it as `isSameLine` and negated it. Easier to say what
"identical" means than to list every way two lines can differ.

The permission bug: `canApprove` only checked the CR status and never looked at the user. There was
already a `canApprovePolicy` helper in `permissions.ts` that nothing called. Both `canApprove` and
`canReject` now need status and permission.

List: implemented the status filter, and separated the two "nothing here" cases (org has no CRs vs the
filter matched nothing) so they show different messages.

Detail: timeline sorted oldest-first with formatted dates, approve and reject implemented, reject
reason validation, and a Description column in the diff so CR-2's supplier swap explains why the row
says "changed".

Two things I found that weren't in the task list. Clicking a list row didn't load that CR. The detail
loaded in `ngOnInit`, which only runs once, so it ignored the new `[id]`. Changed to `ngOnChanges`.
And after approving, the list still showed the old status, so the detail now emits an event and the
shell reloads the list.

Changing to `ngOnChanges` introduced a race: two loads can now be in flight at once, and if the older
one answers last it overwrites the newer. `load()` remembers which id it asked for and drops a response
that has been superseded.

## 2. Component & state model

Both components load their own data into the provided `ViewState` (loading / loaded / empty / error).

The list loads once. `statusFilter` is a separate field and `visibleRows` derives from both.
Filtering is a view concern, it doesn't touch `state`.

The detail takes an id as an input and reloads whenever it changes. Besides `state` it has `submitting`
and `actionError`. Everything else (diff, timeline, canApprove, canReject) is a getter off `state`, so
there's nothing to keep in sync.

I kept `state` and `submitting` separate on purpose. `state` is about loading the page; `submitting` is
about an action running. If approve set `state = loading()` it would blank the whole panel
(diff, timeline and all) while the request is in flight.

The API returns the updated CR from approve/reject, so on success I just assign that. No refetch.

## 3. Invariants I keep

- Approve/Reject are only enabled when the status allows it and the user is permitted. Both methods
  re-check the same getters before calling the API, because a disabled button isn't a rule.
- Only one action at a time. `submitting` disables both buttons and stops a second call getting through.
- A failed action leaves the CR alone, since I only assign the response on success, and always
  re-enables the buttons, because `submitting = false` is in `finally`.
- `actionError` is cleared before each attempt rather than after, so a message can't outlive its attempt.
  (I had this in `finally` at first, which wiped every error before it could render.)
- Reject can't go through without a real reason, and the reason I validate is the reason I send. Both
  work on the trimmed string.
- Rendering doesn't change data. The timeline sorts a copy. The mock API returns a shallow
  clone, so sorting in place was actually reordering the service's own store.
- Only one empty-ish message shows at a time. They're all gated on `state.status`.
- The panel always shows the CR it was asked for. `load()` compares the id it requested against the
  current one before assigning, so a late response for an old id is thrown away.

## 4. Testing strategy

43 tests. Component tests assert on the rendered DOM rather than component fields, because both of the
original bugs were mismatches between the state and the template. A test reading `canApprove` directly
wouldn't have caught the permission bug at all.

I drive interactions the way a user reaches them, so the filter test sets the `<select>` and dispatches
a change event instead of assigning `statusFilter`. That covers the binding too. Slow and failing paths
use `latencyMs` and `failNext` rather than real delays.

Covered: the diff rules, list states and filter, permission × status for both actions, timeline order,
both action happy paths, their failure and retry paths, the double-click guard, the reject validation
cases, and the superseded-response case (stubbing the API so the older request answers last).

For each bug I fixed I put the bug back and checked the test went red before trusting it. Twice that
showed a test was weaker than I thought. The timeline renders in the right order whether or not the
sort mutates the source, so those needed separate tests.

I didn't test `AppComponent`. It's demo glue and the `@ViewChild` wiring is awkward to test for what it
would tell me. The part that matters, the detail emitting on success and not on failure, is tested on
the component.

## 5. Assumptions

A description-only change counts as changed. CR-2 keeps the same quantity and price but swaps supplier.
Same money, but an approver needs to see it.

SKU identifies a line, so a renamed SKU shows as one removed plus one added rather than a change.

Reject uses the same permission as approve. The policy convention has read, approve and apply but no
reject, and a reviewer who can't say no isn't much of a reviewer.

Actions the user can't take are disabled, not hidden. The provided test needs the Approve button to
exist and be disabled, so hiding Reject would have been inconsistent. The reject block is a
`fieldset[disabled]`, which also greys out the textarea without binding `[disabled]` on a reactive-forms
control.

A rejection reason has to be at least 5 characters after trimming. The brief only says "a reason". The
minimum is my call, to keep "n/a" out of a permanent audit trail. It's one constant if you disagree.

When the detail changes a CR I refetch the list instead of patching the row. One more call, but the list
stays a single source of truth.

I left `cr-api.service.ts` and `fixtures.ts` alone even though they fail `prettier --check`. They arrived
that way. I formatted what I touched.

## 6. Where I used AI

I used Claude throughout this exercise. The loop was usually: talk through the problem and the options,
write the change, then have it review the result and drive the running app to confirm the behaviour
actually held rather than assuming it did.

The split varied by task. I wrote most of the component logic. It drafted the `meaningfulText`
validator, a good share of the tests, and some of the template and shell wiring, all of which I read
and adjusted. It was most useful on the async problems: the timeline sort reordering the mock API's
own store, a superseded response overwriting a newer one once I moved loading to `ngOnChanges`, and
`actionError` being cleared in the wrong place so failures showed nothing. None of those look wrong
in the browser.

I reviewed everything that went in and can walk through and change any of it.

## 7. What I'd improve with more time

A shared service for the CR data instead of two components holding separate copies with the
shell reconciling them. Worth it once there's a third consumer. Turning on `strictTemplates`, since
template expressions aren't type-checked right now and I had a template reference a getter that didn't
exist, which compiled fine and silently rendered nothing. A message explaining why the buttons are dead
on a terminal CR. An "Approving…" label during slow requests. And caching `visibleRows` / `diff` /
`timeline`, which recompute on every change detection pass. Irrelevant at fixture size, not at real
volumes.
