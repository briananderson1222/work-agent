# P1-G4b Scripted First-Run Transcript — Lane B

Date: 2026-05-01
Scope: Phase 1 proof only for P1-G4/P1-G4b onboarding, doctor, and scripted first-run adoption evidence.
Worktree: `.omx/team/continue-phase-1-phase-2-close/worktrees/worker-2`

## Clean-home CLI doctor pass

The CLI doctor was run with a clean temporary home and a clean Stallion config directory, with AWS credential environment variables removed:

```bash
TMP_HOME=/tmp/stallion-lane-b-home-iPpe34
TMP_STALLION=/tmp/stallion-lane-b-config-xcg6uk
env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN -u AWS_PROFILE \
  HOME="$TMP_HOME" \
  STALLION_AI_DIR="$TMP_STALLION" \
  npx tsx packages/cli/src/cli.ts doctor
```

Observed output:

```text
Checking prerequisites and runtime readiness...

  ✓ Node.js — v24.14.1
  ✓ npm — 11.11.0
  ✓ git — git version 2.50.1 (Apple Git-155)
  ✓ tsx — tsx v4.21.0
node v24.14.1
  ✓ Rust — 1.94.1
  ⚠ App config — No app config yet; it will be created on first start.
  ⚠ Configured chat providers — No enabled chat-capable provider connection saved yet.
  ✓ Ollama — Reachable at http://127.0.0.1:11434
  ⚠ Bedrock credentials — No AWS credential source detected.
  ✓ Codex CLI — codex-cli 0.125.0
  ✓ Claude CLI — 2.1.119 (Claude Code)
  ✓ ACP / external runtime — kiro-cli 2.0.1

  Chat readiness: ready
  Runtime readiness: ready
  Effective provider: ollama (detected)
  Configured providers: none
  Detected providers: ollama
  Effective runtime: codex-cli
  Configured runtimes: none
  Detected runtimes: codex-cli, claude-cli, kiro-cli

  Next: Ollama is reachable, but no saved model connection exists yet. Add an Ollama connection in Connections.

  Fix commands:
  - Save detected Ollama as a model connection: stallion connections create --data '{"id":"ollama-local","type":"ollama","enabled":true,"capabilities":["llm"],"config":{"baseUrl":"http://127.0.0.1:11434"}}'
    Ollama is reachable, but no enabled chat-capable connection is saved.

  All good!
```

Result: the clean-home doctor path did not require AWS credentials. It reported configured, detected, and effective provider/runtime state, and it emitted a concrete action for the missing saved model connection.

## Scripted UI first-run path

The browser proof uses deterministic route interception so the path is reusable in CI and does not depend on mutating a real home directory:

1. Start from no saved chat-capable connection and reachable Ollama detection.
2. Open `/` and show the first-run setup launcher.
3. Follow the primary quick-start action to `/connections/providers`.
4. Simulate saving the detected Ollama connection by changing the intercepted system status to `configured-chat-ready`.
5. Re-open `/?dock=open` and verify the setup launcher is gone and the New Chat entry point is visible.

Verification command:

```bash
PW_BASE_URL=http://127.0.0.1:4572 PLAYWRIGHT_BROWSERS_PATH=0 \
  npx playwright test tests/onboarding-setup-banner.spec.ts --project=chromium
```

Observed result:

```text
5 passed (22.2s)
```

## Friction / follow-ups

- The CLI doctor currently treats a detected local Ollama server as chat-ready even before a model connection is saved. This is acceptable for Phase 1 proof because the doctor also reports `Configured providers: none` and emits the explicit `Save detected Ollama as a model connection` command, but future UX wording may want to distinguish `detected-capable` from `saved-chat-ready`.
- The route-intercepted UI proof proves the onboarding path and chat-capable UI transition without writing to a user's real `~/.stallion-ai` directory.
