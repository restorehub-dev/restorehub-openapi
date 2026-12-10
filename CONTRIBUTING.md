# Contributing to restorehub-openapi

Thanks for helping out. Issues and pull requests are welcome.

## Development

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

CI runs the same commands on Node 20 and 22. Please keep them green.

## Pull requests

- Keep each PR focused on one change and add a test when you change behavior.
- Add a line to `CHANGELOG.md` under **Unreleased**.
- Never commit API keys, webhook secrets or other credentials. Tests use fake values only.

## API questions

The API contract lives in [restorehub-openapi](https://github.com/restorehub-dev/restorehub-openapi).
If the API itself behaves wrongly, email support@restorehub.net instead of opening an issue here.

## Releasing (maintainers)

1. Bump `version` in `package.json` and move the **Unreleased** changelog entries under the new version.
2. Commit, then tag: `git tag vX.Y.Z && git push --tags`.
3. The `release` workflow publishes to npm with provenance and creates the GitHub Release.
