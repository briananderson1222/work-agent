# Example Registry Manifest

This directory contains the checked-in registry manifest used for local Phase 2
registry proof:

- `manifest.json` lists the curated example plugins shipped in `examples/`.
- Relative `source` values resolve from this directory, so the fixture is
  reproducible from any checkout.
- `npm run proof:registry-manifest` validates the manifest through both the
  server registry provider and the CLI registry resolver.

## Scope

This is a local fixture proof, not hosted registry completion. As of
2026-05-01, Phase 2 cannot claim the hosted registry-manifest gate unless one of
these is true:

- the manifest is published at a stable URL and verified through the same
  provider/CLI paths, or
- Phase 2 is explicitly rescoped to a local-only registry fixture in the
  roadmap and closeout evidence.

## Local Use

```bash
./stallion registry ./examples/registry/manifest.json
./stallion registry install demo-layout
```

Read `plugins[].id` in `manifest.json` for the current fixture entries.
