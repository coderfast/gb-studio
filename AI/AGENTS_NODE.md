# Node.js Instructions

## Scope

Apply these instructions to code that runs on the Node.js runtime: server applications, command-line scripts, build tooling, and their tests. Follow the project’s root `AGENTS.md` as well. For frontend framework code, also apply `AGENTS_ANGULAR.md` or `AGENTS_REACT.md` when the project uses them and the task concerns that code. If instructions conflict, follow the most specific instruction for the task.

## Before Making Changes

- Check the Node.js version the project requires (for example, in `package.json` `engines`, `.nvmrc`, or CI configuration) before editing.
- Inspect `package.json` and the lockfile to identify the package manager (npm, yarn, or pnpm), module system, scripts, and dependencies.
- Review the project’s existing structure, entry points, formatting, linting, and type-checking configuration.
- Do not upgrade Node.js or dependencies, and do not switch package managers or lockfiles, unless the task requires it.

## Node.js Code

- Follow the project’s existing JavaScript or TypeScript style and module system (CommonJS or ES modules); do not mix module styles in a way the project does not already.
- Handle promise rejections and callback errors explicitly; do not leave failures unhandled or concealed.
- Avoid long-running synchronous work on the event loop; keep handlers responsive.
- Reuse the project’s existing utilities and Node.js built-in modules before adding dependencies.
- Keep secrets and environment-specific values out of source control; use the project’s existing configuration and environment-variable conventions.
- Preserve existing public APIs (exported functions, routes, or CLI contracts) unless the task requires changing them.

## Tests and Validation

- Add or update tests only when the project has a test setup, using its existing test framework (for example, Jest, Mocha, or `node:test`).
- Run the affected scripts, build, and tests with the project’s existing package scripts and tooling when the environment allows it.
- Report which checks were run and any that could not be run. Do not claim a check passed unless it was run.
