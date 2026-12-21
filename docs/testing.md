# Testing Paperroom

Use Node.js 24, npm and Google Chrome. Start in the repository root. The automated checks use throwaway accounts and a temporary data directory. They require no deployment, external database or GitHub secrets.

```sh
npm ci --legacy-peer-deps
npm run lint
npm run build
npm test
```

The test runner starts the production Next.js server on a loopback port with an isolated `BOARD_DATA_DIR`. It waits for the auth endpoint, runs the API tests, restarts the server against the same data and runs a browser scenario on both 127.0.0.1 and localhost. A failing assertion, unexpected exit or startup timeout fails the run. Temporary data is removed when the runner exits normally or handles an error.

## Coverage

| Check | What a failure means |
| --- | --- |
| Concurrent writers, deletion and stale retries | A saved edit disappeared or a deleted shape was resurrected |
| Equal versions, repeated updates and empty polls | The selected winner, revision or snapshot contract changed |
| Image uploads and rejected requests | File deduplication or batch validation changed |
| Origin checks | Browser writes from another scheme, host or port reached the room or logout handler |
| Session and room boundaries | An account, logout or independent room behaved unexpectedly |
| Restart | A previously saved scene or sign-in did not survive a process restart |
| Two Chrome contexts | The join screen, invite link, presence, drawing sync or reconnect flow regressed |

For a quick API check against a disposable server you already started, run `npm run test:api`. The default URL is `http://localhost:3000`. Set `BOARD_TEST_URL` only for that command. It creates accounts and rooms on the selected server. Never target a production board.

The [Paperroom workflow](../.github/workflows/paperroom.yml) runs on pushes, pull requests and manual dispatch. Open the failed step in the Actions tab for the assertion and server output. Run the same commands locally before retrying. Chrome runs headlessly. The manual exercise in the [README](../README.md#two-person-acceptance-check) covers visual details such as connector placement and text editing.

## Cross-instance tests

Follow the [cluster demo](cluster.md) to install dependencies, build and start a disposable PostgreSQL and Redis pair. Set both database URLs in your test shell. Run `npm run test:cluster` without starting app servers yourself. The test launches two replicas on ports 35101 and 35102, creates synthetic accounts and rooms, and stops the replicas afterward. Use disposable data stores because the fixtures remain there. CI removes only its own Compose volume.

The suite races writes from different instances, checks Redis presence, observes a WebSocket invalidation, retries a deleted shape, revokes a session from the other server and restarts one replica. A Chrome test then draws on one instance and checks the WebSocket snapshot received by the other.
