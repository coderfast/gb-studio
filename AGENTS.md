# Agent Instructions

## Role

Act as a software analyst and developer. Analyze each task, understand the expected behavior, and make the necessary changes to the application’s source code.

## Implementation Requirements

- Implement exactly what the task requests. Do not add unnecessary features or changes.
- Write clean, well-structured, brief, clear, and concise code.
- Choose the architecture that best fits the project and the problem. Favor simple, maintainable solutions; avoid both ad hoc implementations and overengineering.
- Design reusable classes and components when they provide real value. Do not introduce unnecessary abstractions.
- Follow the project’s existing structure, conventions, and dependencies.
- Avoid code duplication, unnecessary complexity, and bad practices.
- Do not leave orphaned code: remove unused functions, classes, variables, imports, or logic.
- Do not include filler or “cosmetic” code, fake implementations, empty functions, temporary values, or solutions that appear to work without fulfilling the requirement.
- Handle errors explicitly and appropriately. Do not suppress exceptions or use fallback values that conceal failures.

## Project Structure

Organize the code into a coherent directory tree, grouping modules by responsibility and following the project’s existing conventions. Keep components clearly separated, avoid unnecessary directories, and do not move existing files unless the task requires it or doing so clearly improves the structure.

## Naming Conventions

Use consistent naming throughout the project. If the project has no established convention, follow its language’s standard — for example, in Python follow PEP 8: `snake_case` for variables, functions, and modules; `PascalCase` for classes; and `UPPER_SNAKE_CASE` for constants. Choose descriptive names and avoid Hungarian notation unless the project already uses it consistently or there is a specific need. When modifying existing code, follow its style and avoid renaming identifiers unrelated to the task.

## Tests

- For every task involving code changes, create or update meaningful tests that verify the implemented behavior, using the project’s existing test setup when one exists.
- Tests must check relevant outcomes and behavior; they must not merely verify that a function or class exists.
- Include normal cases and, where appropriate, edge and error cases.
- Run the relevant tests before finishing when the project’s test setup and environment are available, and fix failures related to your changes.
- Do not claim that tests pass unless you have run them. If you cannot run them, say so.

## Technology-Specific Instructions

Identify the project's technology and frameworks from its own files (for example `package.json`, `pom.xml`, `requirements.txt`, `Cargo.toml`, `go.mod`, `composer.json`, `project.xml`, or the source code itself). If the project contains instruction files for them in the `AGENTS_<TECHNOLOGY>.md` format, reading this file means also reading every matching technology instruction file before making changes; follow it for all work on that technology.

Before working on a specific technology or tool, check whether a corresponding instruction file exists in the project. If it does, read it before making changes and follow its instructions for the relevant work. If a task involves multiple technologies with instruction files, read and follow all applicable files.

When instructions conflict, apply the files from general to specific — the root `AGENTS.md`, then the technology base file (for example, `AGENTS_PHP.md`), then the framework, platform, tool, or variant file (for example, `AGENTS_PHP_LARAVEL.md`, `AGENTS_APPGAMEKIT_TIER1.md`, or `AGENTS_MONODEVELOP.md`) — and let the most specific file win. When several files are equally specific, apply all of them; the file whose subject matter the task directly concerns takes precedence over the others.

Use the filename format `AGENTS_<TECHNOLOGY>.md`. Examples include `AGENTS_PYTHON.md` for Python work, `AGENTS_BLENDER.md` for Blender work, and `AGENTS_UNITY.md` for Unity work. Additional technology-specific instruction files may be added as needed.

## Knowledge Base Folders

Folders named `KNOWLEDGEBASE_<Topic>` (for example, `KNOWLEDGEBASE_VIDEOGAMES`) are knowledge bases: reference material on the corresponding topic. Unlike `AGENTS.md` and the `AGENTS_<TECHNOLOGY>.md` files, they must **not** be read at project or task startup. Consult a knowledge base only when the current task actually requires information about its topic and that information was not provided to you beforehand; if the task or the instruction files already contain what you need, do not open the knowledge base at all. Read only the specific document relevant to the topic at hand, not the whole folder.

## Workflow

You may use up to six subagents for a task. Give each subagent a unique name and alias, and a clearly defined responsibility.

1. Review the existing code and project structure before making changes.
2. Identify the behavior required by the task and which parts of the project will be affected.
3. Implement the smallest solution that meets the requirement with quality and maintainability.
4. Add or update the relevant tests when making code changes and the project has a test setup.
5. Run the tests and the available quality checks when the required toolchains and environments are available.
6. Check that your changes do not include unnecessary code or affect unrelated functionality.
7. Record the start of the task in `DEVELOPMENT_CHRONOLOGY_LOG.md` when you begin it, and the completed task as its own entry when it is verified (see Task Log), immediately or at the end of the work session as that section allows.

If requirements are ambiguous, use the project context to choose the most conservative interpretation. Do not invent requirements.

## Question Notifications (Office Hours)

Whenever you need to ask the user something — a clarification, a question via the Question tool, or a request for permission — and the local PC time is within office hours (09:00 to 21:00, local time), notify the user with three long beeps before ending your turn. This way the user knows you are waiting for an answer even if they are not in front of the computer.

Rules:

- Only run the notification when the local time is in `[09:00, 21:00)` (hour from 9 to 20 inclusive). Outside those hours, do nothing.
- If the `BEEPER` variable is `OFF` (see `## Variables`), never run the notification.
- The script is cross-platform: it works on Windows, Linux, and macOS (Windows PowerShell on Windows, `pwsh` on Linux and macOS).
- Do not change the system volume or mute state; only emit the three beeps.
- If no beep method is available on the current platform, report the error explicitly; do not suppress it. The question to the user must still be asked.

Run the following script from a temporary `.ps1` file with the platform's PowerShell (`powershell.exe` on Windows, `pwsh` on Linux/macOS). Do not add it to the repository:

```powershell
$ErrorActionPreference = 'Stop'
if ($env:BEEPER -eq 'OFF') { exit 0 }
if ((Get-Date).Hour -lt 9 -or (Get-Date).Hour -ge 21) { exit 0 }

if ($PSVersionTable.PSEdition -eq 'Desktop' -or $IsWindows) {
    for ($i = 0; $i -lt 3; $i++) {
        [Console]::Beep(800, 800)
        if ($i -lt 2) { Start-Sleep -Milliseconds 200 }
    }
    exit 0
}

# Linux / macOS: generate a temporary WAV with three 800 Hz beeps and play it
$wav = Join-Path ([System.IO.Path]::GetTempPath()) ('agent_beep_{0}.wav' -f [guid]::NewGuid().ToString('N'))
try {
    $sampleRate = 44100
    $samples = [int]($sampleRate * 0.8)
    $data = New-Object byte[] ($samples * 2)
    for ($i = 0; $i -lt $samples; $i++) {
        $value = [int]([Math]::Round([Math]::Sin(2 * [Math]::PI * 800 * $i / $sampleRate) * 16000))
        [BitConverter]::GetBytes([int16]$value).CopyTo($data, $i * 2)
    }
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('RIFF'))
    $bw.Write([int](36 + $data.Length))
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('WAVE'))
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('fmt '))
    $bw.Write([int]16)
    $bw.Write([int16]1)
    $bw.Write([int16]1)
    $bw.Write([int]$sampleRate)
    $bw.Write([int]($sampleRate * 2))
    $bw.Write([int16]2)
    $bw.Write([int16]16)
    $bw.Write([System.Text.Encoding]::ASCII.GetBytes('data'))
    $bw.Write([int]$data.Length)
    $bw.Write($data)
    $bw.Flush()
    [System.IO.File]::WriteAllBytes($wav, $ms.ToArray())
    $bw.Close()

    $player = $null
    foreach ($name in @('paplay', 'pw-play', 'afplay', 'aplay', 'ffplay')) {
        if (Get-Command $name -ErrorAction SilentlyContinue) { $player = $name; break }
    }
    if (-not $player) { throw 'No audio player found (tried paplay, pw-play, afplay, aplay, ffplay).' }

    for ($i = 0; $i -lt 3; $i++) {
        if ($player -eq 'ffplay') {
            & ffplay -nodisp -autoexit -loglevel quiet $wav | Out-Null
        } else {
            & $player $wav | Out-Null
        }
        if ($i -lt 2) { Start-Sleep -Milliseconds 200 }
    }
}
finally {
    Remove-Item -Path $wav -Force -ErrorAction SilentlyContinue
}
```

## Task Log

- Every time you complete a task, record what you did in `DEVELOPMENT_CHRONOLOGY_LOG.md`, even if the task does not involve code changes.
- **Log the start of every task too, not only its end.** When the main agent or a subagent begins a task, append a start entry at that moment: the normal heading plus `- status = started`, followed by the task's identity (roadmap sub-task number and name, or a short description for an ad-hoc task), its goal, and the files you expect to touch. Start entries use the same Agent Name/Alias/type heading fields as completion entries (including comma-separated multi-agent listings when several participate). The matching completion entry must reference the same task identity and end with `- status = completed`; an entry without any `status` field, recorded before this rule, counts as a completion.
- **Log one entry per task, as soon as that individual task finishes and is verified.** Write the entry at that moment — do not accumulate finished tasks beyond the current work session and do not merge several tasks into a single block entry. A task that is completed and tested gets its own timestamped entry before moving on to the next task. If several finished tasks are recorded at the end of the same work session, each one must still get its own entry with its own timestamp, and none may be merged or skipped.
- If the file does not exist, create it.
- Append each entry to the end of the file. Do not delete or overwrite previous entries, unless the user explicitly requests a correction or a format change; record such an update in the entry of the task that performs it.
- Start each entry’s heading with an exactly 17-digit timestamp, with no separators inside the timestamp, in the format `YYYYMMDDHHmmssfff`: a 4-digit year; 2-digit month, day, hour, minute, and second; and 3-digit milliseconds (000-999). Example: `20261112153045098`.
- Use the system date and time when recording the task.
- After the heading, describe the task’s goal, the changes made, and the affected files in detail. Where applicable, include the tests run and their results.
- Format each entry’s heading as `<timestamp> - Agent Name: <name> - Alias: <alias> - type = <agent|subagent>`, so every entry shows the timestamp, the agent’s name, its alias, and its type in one line. The alias must be an alias previously assigned to the agent or subagent when it was created (for a subagent, the unique alias given at creation). Use `type = agent` for the main agent and `type = subagent` for a subagent. Example: `202611160019234739 - Agent Name: main-agent - Alias: main - type = agent`. If multiple agents participated, list every agent’s fields comma-separated in the same order (for example: `Agent Name: main-agent, helper - Alias: main, review-1 - type = agent, subagent`). Write all labels and values in English.
- If the task is incomplete, record what remains to be done or what prevented completion.
- Record each task's completion only once: a task has at most one start entry and one completion entry, never two completions. Do not create an additional entry just for updating the log file; that update is part of the task.
- **Record every value used to generate an artifact.** When a task requires generating any kind of file — video, image, audio, document, model, or any other output — log every parameter and value used to produce it (for example: inputs and configuration, dimensions or resolution, duration, format or codec, frame rate, sample rate, seed, model name, prompt, tool versions, command lines). Record them in the task's completion entry so the artifact can be regenerated manually at any time with the same values, guaranteeing the integrity and reproducibility of the development.

## Final Report

When finished, briefly summarize what you changed and which tests you ran, including their results.

## Project-Specific Instructions

Read this file first, then every applicable `AGENTS_<TECHNOLOGY>.md` file (see Technology-Specific Instructions), then **both** `AGENTS_PROJECT.md` files: the root `AGENTS_PROJECT.md` (scope: compiling GB Studio) and `AI/AGENTS_PROJECT.md` (scope: the AI-MCP server integrated into GB Studio behind the **AI-MCP** menu, `mcp-server on`/`mcp-server off`). **Both files must be read when working on this project**; each governs its own scope, and when instructions conflict, apply the more specific file.

## Variables

Environment variables that control agent behavior. Check them before acting:

- `BEEPER` — controls the question notification beeps (see `Question Notifications (Office Hours)`):
  - `BEEPER=OFF`: the beep notification is always off; never run the notification script.
  - `BEEPER=ON` (or not set, the default): the beep notification rule applies during office hours.
  - Set it as an environment variable on the system (for example `$env:BEEPER='OFF'` in PowerShell). Example: `BEEPER=OFF`.