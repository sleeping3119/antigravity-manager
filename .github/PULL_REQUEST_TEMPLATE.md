## Summary

<!-- Briefly describe what this pull request changes and why. -->

Closes #

## Type of Change

- [ ] Bug fix
- [ ] New feature or `ToolAdapter`
- [ ] Documentation / `info.md` update
- [ ] Refactor / tests / tooling

## Verification Checklist

- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm test` passes (and new tests cover the changed behavior)
- [ ] `npm run build` succeeds cleanly
- [ ] Mutations go through `TransactionManager` with `lstat` symlink/junction guards (if touching filesystem operations)
- [ ] `src/core/` contains zero `electron` imports
- [ ] `info.md` updated if tool paths, precedence rules, schemas, or disable mechanisms changed
- [ ] Verified no secrets, API keys, build artifacts, or machine-specific paths are included
