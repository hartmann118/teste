# Security Specification - WorkLog

## Data Invariants
1. A work log must belong to a valid user (`userId`).
2. `startTime` must be before `endTime` if `endTime` is present.
3. Users can only read, create, update, or delete their own logs.
4. `userId` is immutable after creation.
5. `createdAt` (if used) is immutable.

## The Dirty Dozen Payloads
1. Create log for another user.
2. Read logs of another user.
3. Update `userId` to take over a log.
4. Set `endTime` before `startTime`.
5. Injection attack in `logId`.
6. Updating a completed log to "running" (status jump).
7. Adding a 1MB string to `notes`.
8. Create log without `startTime`.
9. Delete another user's log.
10. List all logs without `userId` filter.
11. Update `startTime` to the future.
12. Create log with `email` field in private collection (PII leak test - though not using split collection currently, we ensure only owner reads).

## Test Runner (Conceptual/Test Plan)
- Verify `PERMISSION_DENIED` for all unauthorized owner access.
- Verify `resource.data.userId == request.auth.uid`.
