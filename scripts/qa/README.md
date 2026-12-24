# Final release verification

Run from the repository root in Windows PowerShell 5 or later:

```powershell
.\scripts\qa\run-final-verification.ps1
```

Expected duration is about 20–40 minutes when Docker, the local replica set, npm dependencies and browser binaries are already ready. First-time `npm ci` in the temporary `origin/main` worktree can add several minutes. The script never uses a database outside `sello_test` on `partner-qa` at `127.0.0.1:27151`; it checks the container, TCP port, replica-set name and writable primary before running tests. It prints no credentials.

The script writes logs and a machine-readable and Markdown summary under `qa-evidence/final/`. It exits nonzero on any failed check, backend failure, skip, cancellation, build failure, or new lint diagnostic. Existing lint errors are allowed only when the normalized diagnostics match `origin/main` exactly.

## Troubleshooting Docker and MongoDB

Check Docker Desktop is running and the expected container exists:

```powershell
docker ps -a --filter name=sello-mongo-test
```

If it is stopped:

```powershell
docker start sello-mongo-test
```

If it is running but not responding:

```powershell
docker restart sello-mongo-test
docker port sello-mongo-test
Test-NetConnection 127.0.0.1 -Port 27151
```

The published mapping must show `127.0.0.1:27151`. The verification script then uses `docker exec sello-mongo-test mongosh` to require a writable `partner-qa` primary. If the container is missing, stop and restore the repository-approved local test fixture; do not substitute another database or edit the test URI.

