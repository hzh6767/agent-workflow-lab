# Agent Workflow Lab

A serious-looking, local-first AI workflow playground for composing prompt, transform, retrieval, tool, and evaluator nodes. It is intentionally dependency-free so the workflow engine is inspectable and can run from a static file.

## What it demonstrates

- Visual node graph with position-derived execution order
- Draft, validate, run, duplicate, and reset workflows
- Deterministic local execution with step-by-step trace logs
- Prompt templates with `{{input}}` and `{{context}}` variables
- JSON import/export for workflow portability
- Independent in-memory drafts with their own nodes, notes, traces and statistics
- Run history, latency, pass rate, and status badges
- Per-evaluator pass/fail log for the most recent run
- Keyboard-operable node selection and removal, and a responsive layout

## Run

Open `index.html` in a modern browser. No build step, dependency, server, network request, API key, or account is needed.

## Tests

The deterministic engine lives in `workflow-core.js`, which the page loads as a classic script and the tests `require` directly. No bundler or dependencies are involved.

```bash
node tests/index.test.js
# or
npm test
```

## Architecture

The graph is represented as JSON: nodes contain a type, configuration, and canvas position. The runtime evaluates nodes from left to right by their `x` position and renders matching visual connectors. This keeps the execution model deterministic and easy to inspect. The pure engine lives in `workflow-core.js`. `app.js` handles rendering and events.

- **Input** normalizes the run payload.
- **Prompt** interpolates `{{input}}` and `{{context}}` into the rendered prompt.
- **Transform** applies operations such as uppercase, summarize, or JSON shaping.
- **Retriever** selects context from the local notes panel using token overlap, and that selection becomes the `{{context}}` used by Prompt nodes. A retriever still feeds the prompt when it sits to the right of it on the canvas; a graph with no retriever falls back to the raw notes.
- **Tool** performs a safe built-in operation such as word counting or timestamping.
- **Evaluator** checks the current text and records the verdict in the trace. Later steps receive the original text, so one evaluator cannot pass by reading another evaluator’s status.
- **Output** publishes the final result.

A run passes only when it has at least one evaluator node and every evaluator passed. Runs with no evaluator report `NO CHECKS` and are excluded from the pass rate.

### How notes are selected

Retrievers match any query term in the notes, ignoring case and width variants. English words match complete tokens and simple plurals. A Chinese phrase can also match within a longer sentence. Dates such as `2026-12-27` and decimals such as `1935.3` stay intact. A four-digit year also finds dates in that year.

A newline or a sentence ending separates notes. If several retrievers match the same sentence, only the first adds it to `{{context}}`. Each trace reports how many sentences it matched and how many it added. The run stops with an error if the notes, combined context, expanded prompt or a step's result exceeds the local text limit. The last completed step remains available for inspection.

### Working with drafts

**Duplicate workflow** opens an independent copy. Switch versions to compare graphs, notes, run histories and evaluation results. Choose a past run to inspect its trace. The inspector's **Earlier** and **Later** buttons update both the numbered layout and the execution order. Nodes in a shared column run in array order.

Under **JSON**, paste a graph and select **Import as draft**. Invalid imports leave the previous graph intact. Use **Refresh JSON** to discard edits in the text box and **Download current graph** to save the active graph and notes. Drafts and history stay in this tab until a reload or **Reset sample**.

Imports accept up to 50 nodes with unique IDs and up to 1,000,000 characters of JSON. Prompt expansion and node results also have a 1,000,000-character limit.

### Keyboard use

Use the left and right arrow keys to switch result tabs. Each node is focusable. `Enter` or `Space` selects a node for the Inspector, and `Delete` removes the focused node. The trace, output, evaluation log, and run history announce their updates to assistive technology.

## Security and privacy

The static demo does not make network requests and never submits provider keys. Imported notes are rendered with text nodes. Workflow JSON is size-limited during import, node execution is allow-listed by type, and imported config values are coerced to strings so a malformed graph cannot throw mid-run.

## License

MIT © 2026 无聊玩玩 (hzh6767).
