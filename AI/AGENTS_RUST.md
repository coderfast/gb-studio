# Rust Instructions

## Scope

Apply these instructions to Rust code, crates, and tests (`.rs`, `Cargo.toml`, `Cargo.lock`). Follow the project’s root `AGENTS.md` as well. If instructions conflict, follow the most specific instruction for the task.

## Before Making Changes

- Check the Rust edition, toolchain, and minimum supported Rust version in files such as `Cargo.toml` (`edition`, `rust-version`), `rust-toolchain.toml`, and the lockfile before editing.
- Inspect the project’s workspace layout, crate structure, and existing Rust conventions before changing code.
- Do not change the edition, toolchain, or minimum supported Rust version unless the task requires it.
- Use the project’s existing cargo commands, features, and tooling instead of introducing a new one. Do not add a dependency without a clear need, and keep `Cargo.lock` consistent with the project’s practice.

## Rust Code

- Follow the project’s `rustfmt` configuration and Clippy lints (`clippy.toml`, `[lints]` in `Cargo.toml`) when present; otherwise follow standard Rust style.
- Use `snake_case` for functions, variables, modules, and crates; `PascalCase` for types and traits; `SCREAMING_SNAKE_CASE` for constants.
- Prefer the standard library and the project’s existing dependencies; add crates only when justified.
- Handle errors explicitly with `Result` and `Option` following the project’s error-handling approach (for example `thiserror` or `anyhow` when already in use). Do not suppress failures silently; avoid `unwrap`/`expect` outside tests and examples unless the project already does so.
- Keep functions and modules focused; split reusable logic following the project’s existing crate and module structure.
- Respect the borrow checker: avoid unnecessary `clone`s and allocations, and prefer iterators over manual index loops when they read more clearly.
- Preserve existing public APIs (`pub` items and exported signatures) unless the task requires changing them.

## Tests and Validation

- Add or update tests only when the project has a test setup, using its existing test layout (unit tests in `#[cfg(test)]` modules, integration tests under `tests/`, and the project’s configured framework if any).
- Run the cargo checks the project configures (for example `cargo fmt --check`, `cargo clippy`, `cargo test`) when the toolchain and environment are available. Report any checks that could not be run and why. Do not claim a check passed unless it was run.
