# Agent Workflow Lab

[简体中文](README.zh-CN.md) · [Offline download](https://github.com/hzh6767/agent-workflow-lab/releases/tag/v0.4.0) · [Example cases](examples/citations.json)

Build a small AI workflow, inspect each step, then change the graph and measure which answers improved or regressed. The editor simulates the workflow locally with deterministic text operations. You can run it from a static file without a provider account.

## What it demonstrates

- Visual node graph with position-derived execution order
- Draft, validate, run, duplicate, and reset workflows
- Deterministic local execution with step-by-step trace logs
- Prompt templates with `{{input}}` and `{{context}}` variables
- JSON import/export for workflow portability
- Independent in-memory drafts with their own nodes, notes, traces and statistics
- Run history with editable snapshots, latency, pass rate and status badges
- Per-step checks with substring, whole-phrase and full-text matching
- Reusable final-answer cases, difference reports and a command-line runner for CI
- Keyboard-operable node selection and removal, and a responsive layout

## Run

Open `index.html` in a modern browser, with the three JavaScript files beside it. Or download the single HTML file from the release page. The editor requires no network access or API key.

## Compare a set of cases

Open **Cases** and select **Run cases**. The sample produces two passes and one review. Expand **Missing context**. Its final answer avoids the unsupported phrase, but the evaluator at step 5 still requires the word fragment `citation`. You can inspect the trace or use **Open tested case as draft** to replay that exact input, graph and set of notes. A timestamp tool will read the new clock time.

1. Select **Duplicate workflow** after a case run. The copy inherits the checks and a comparison with the last completed results. Single-run history stays separate.
2. Change the notes to a sentence with no citations. Run cases in the copy. **Source in the answer** should regress. Cases with separate notes keep their own context.
3. Restore the notes and rerun. The previous failure should appear as fixed. Editing a test input, expected text, notes override, match mode or negation starts a new comparison for that case. Renaming a case keeps its identity.
4. Select **Add case** to create your own, or select a successful or review run in **Run history** and use **Use selected run**. This captures its input, notes and full output as an editable full-text check. Inspect the output before accepting it as a reference.

Cases require exactly one Input node. A case passes when its final answer meets the case rule and all configured graph evaluators pass. Without graph evaluators the final rule still applies. **Must not match** reverses the final rule only. A stopped graph cannot pass a case. Empty expectations must be filled before running.

Runs share a fixed clock and reuse retrieved context for identical notes within one batch. A draft holds up to 20 cases. The UI keeps the last completed batch, its graph and a preview of up to 1,200 characters per answer. Stopping a batch, switching drafts or editing in progress leaves prior results intact. Changes mark them as earlier results. The regular pass rate and run count exclude case batches.

### Save and rerun from a terminal

After a batch completes, **Download summary** saves a JSON report of the case names, IDs, verdicts, failed steps and changes. Keep sensitive text out of the names and IDs. A report omits inputs, notes and answers. Use its `at` timestamp to repeat a run with the same clock.

**JSON → Download current graph** saves the cases together with the graph and notes. It excludes prior outputs and comparison history. Save the file somewhere you trust, since cases can contain copies of your inputs, notes and expected answers. Use **Open JSON file** to reopen it, or paste the contents and select **Import as draft**. Older graphs without `cases` open with an empty test set.

With Node.js 18+ and a copy of this repository, run the [included example](examples/citations.json) or substitute a downloaded workflow file.

~~~sh
node run-cases.js examples/citations.json
node run-cases.js examples/citations.json --json --at 2025-07-03T00:00:00.000Z
~~~

The example passes three checks. The optional `--at` value uses a UTC timestamp with milliseconds and freezes the timestamp tool. Exit code `0` means all cases passed, `1` means at least one needs review or stopped, and `2` means the file or command is invalid. JSON output includes case names, IDs, verdicts and failed step numbers. Keep sensitive details out of names and IDs.

Each item in `cases` supplies a unique string `id`, `input` and `expected`. Optional fields are `name`, `match` (`contains`, `whole` or `equals`), `negate` (boolean) and `notes`. Omit `notes` to use the current draft's notes. Set it to an empty string to test a missing source. Each ID and name has a 100-character limit.

### Build a portable editor

Run `npm run build` to create `dist/Agent-Workflow-Lab.html` and `dist/SHA256SUMS.txt`. The build embeds the editor scripts into one HTML file, normalizes line endings and limits script execution to the shipped sources. It needs no dependencies. Where local HTML is restricted, use your permitted local static server.

## Tests

The deterministic engine lives in `workflow-core.js`, which the page loads as a classic script and the tests `require` directly. No bundler or dependencies are involved.

```bash
node tests/index.test.js
# or
npm test
```

Set `CHROME_BIN` to a Chrome or Chromium executable and run `npm test` to include the browser checks. The Linux GitHub Actions job runs them with Chrome automatically. The test opens a temporary copy of the static page and exercises the editor, run history and error recovery.

## Architecture

The graph is represented as JSON: nodes contain a type, configuration, and canvas position. The runtime evaluates nodes from left to right by their `x` position and renders matching visual connectors. This keeps the execution model deterministic and easy to inspect. The pure engine lives in `workflow-core.js`. `app.js` handles rendering and events.

- **Input** provides the initial text or the current case's input.
- **Prompt** interpolates `{{input}}` and `{{context}}` into the rendered prompt.
- **Transform** applies operations such as uppercase, summarize, or JSON shaping.
- **Retriever** selects context from the local notes panel using token overlap, and that selection becomes the `{{context}}` used by Prompt nodes. A retriever still feeds the prompt when it sits to the right of it on the canvas; a graph with no retriever falls back to the raw notes.
- **Tool** performs a safe built-in operation such as word counting or timestamping.
- **Evaluator** checks the current text and records the verdict in the trace. Later steps receive the original text, so one evaluator cannot pass by reading another evaluator’s status.
- **Output** publishes the final result.

A run passes only when it has at least one evaluator node and every evaluator passed. Runs with no evaluator report `NO CHECKS` and are excluded from the pass rate.

### Checking the right text

The Inspector offers three match modes. Each check applies to the text at the numbered step shown in **Evaluate**. A later prompt or output prefix can change the final text.

| Mode | Behavior |
| --- | --- |
| Contains | Matches a substring. Existing graphs keep this default, so `API` matches `capital`. |
| Whole word or phrase | Requires boundaries on both sides. `API` matches `an API.` and skips `capital`. A check for `1935.3` skips `1935.32`. |
| Full text | Requires the entire result to match after trimming the ends. |

All modes ignore case and trim the expected phrase. An empty expected phrase always fails. Whole and full-text modes also normalize canonically equivalent Unicode. Whole matching treats adjacent letters, marks, digits or underscores as part of the same word. For text without word separators, use **Contains** to check a fragment. In JSON, set `config.match` to `contains`, `whole` or `equals`.

**Validate graph** identifies unused retrieval, missing settings, multiple inputs and other ordering problems. An unsupported operation or match mode stops execution at that step. The trace keeps the last completed value, and a run stopped before its first check is excluded from the pass rate.

### How notes are selected

Retrievers match any query term in the notes, ignoring case and width variants. English words match complete tokens and simple plurals. A Chinese phrase can also match within a longer sentence. Dates such as `2026-12-27` and decimals such as `1935.3` stay intact. A four-digit year also finds dates in that year.

A newline or a sentence ending separates notes. If several retrievers match the same sentence, only the first adds it to `{{context}}`. Each trace reports how many sentences it matched and how many it added. The run stops with an error if the notes, combined context, expanded prompt or a step's result exceeds the local text limit. The last completed step remains available for inspection.

### Working with drafts

**Duplicate workflow** opens an independent copy. Switch versions to compare graphs, notes, run histories and evaluation results. Choose a past run to inspect its trace. The inspector's **Earlier** and **Later** buttons update both the numbered layout and the execution order. Nodes in a shared column run in array order.

Each draft keeps its 12 latest runs in memory. **Earlier edit** means the selected run predates changes to the graph or notes. **Open run as draft** copies the exact settings and notes used by that run into a new draft with empty history. Rerunning a timestamp tool uses the new clock time. Counts and pass rate include older runs in the draft, and median latency uses up to 500 recent runs.

Under **JSON**, select **Open JSON file** or paste a graph and select **Import as draft**. A graph without a notes field inherits the current draft's notes. Invalid imports leave the previous graph intact. Use **Refresh JSON** to discard edits in the text box and **Download current graph** to save the active graph and notes. Drafts and history stay in this tab until a reload or **Reset sample**.

Imports accept up to 50 nodes with unique IDs and up to 1,000,000 characters of JSON. Prompt expansion and node results also have a 1,000,000-character limit.

### Keyboard use

Use the left and right arrow keys to switch result tabs. Each node is focusable. `Enter` or `Space` selects a node for the Inspector, and `Delete` removes the focused node. The selected run, trace, output, evaluation log and run history announce their updates to assistive technology.

## Security and privacy

The static demo does not make network requests or use provider credentials. Workflow downloads include any text you put into fields and tests. Imported notes are rendered with text nodes. Workflow JSON is size-limited during import, node execution is allow-listed by type, and imported config values are coerced to strings so a malformed graph cannot throw mid-run.

## License

MIT © 2026 无聊玩玩 (hzh6767).
