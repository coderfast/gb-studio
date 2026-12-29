# Python Instructions

## Scope

Apply these instructions to Python code and Python-related tests. Follow the project’s root `AGENTS.md` as well. If instructions conflict, follow the most specific instruction for the task.

## Before Making Changes

- Check the project’s Python version and conventions in files such as `pyproject.toml`, `setup.cfg`, `tox.ini`, and existing source code.
- Follow the project’s existing structure, dependencies, formatting, linting, and type-checking configuration.
- Use the project’s existing virtual environment and dependency manager when available. Do not introduce a new tool or dependency without a clear need.

## Python Code

- Follow PEP 8 unless the project uses a different established style.
- Use descriptive `snake_case` names for functions, variables, and modules; use `PascalCase` for classes.
- Prefer small, focused functions and clear control flow. Avoid unnecessary abstractions and mutable global state.
- Add type annotations when they improve clarity and match the project’s conventions. Keep annotations accurate and compatible with the project’s supported Python version.
- Use context managers for resources that need cleanup, such as files and connections.
- Raise specific exceptions and handle them only where the code can respond appropriately. Do not silently ignore errors.
- Use standard-library functionality when it meets the requirement; add dependencies only when justified.
- Preserve existing public APIs and backwards compatibility unless the task explicitly requires a change.

## Tests and Quality Checks

- Follow the project’s existing test framework, test layout, and naming conventions.
- Write tests that verify behavior, including relevant edge cases and error conditions, when the project has a test setup.
- Prefer isolated, deterministic tests. Avoid relying on external services or network access unless the project’s test setup requires it.
- Run the relevant tests and configured Python quality checks after making changes when the project’s test setup and environment are available. Report any checks that could not be run and why. Do not claim a check passed unless it was run.