import { json } from "@codemirror/lang-json";
import { foldService } from "@codemirror/language";
import type { Text } from "@codemirror/state";

type Fold = { from: number; to: number };

/** Start of each line that opens a map or list closed on a later line → the text inside it. */
function scanFolds(text: string): Map<number, Fold> {
  const folds = new Map<number, Fold>();
  const open: { close: string; from: number; line: number }[] = [];
  let line = 0;
  for (const { 0: token, index } of text.matchAll(/"(?:[^"\\\n]|\\.)*"?|[[\]{}\n]/g)) {
    if (token === "\n") line = index + 1;
    else if (token === "{" || token === "[") open.push({ close: token === "{" ? "}" : "]", from: index + 1, line });
    else if (token === "}" || token === "]") {
      // While the text is broken, an unmatched bracket must not shift the rest.
      const at = open.map((o) => o.close).lastIndexOf(token);
      if (at === -1) continue;
      const start = open[at];
      open.length = at;
      // The outermost one closes last, so it wins when a line opens several.
      if (start.line !== line) folds.set(start.line, { from: start.from, to: index });
    }
  }
  return folds;
}

const cache = new WeakMap<Text, Map<number, Fold>>();

/**
 * CodeMirror only parses the text near the viewport, so in a long document the outer levels, which close
 * far below, had no fold arrow. Their ends are found here instead.
 */
const jsonFolding = foldService.of((state, lineStart) => {
  let folds = cache.get(state.doc);
  if (!folds) cache.set(state.doc, (folds = scanFolds(state.doc.toString())));
  return folds.get(lineStart) ?? null;
});

/** JSON for every editor of the app. */
export const jsonEditor = () => [json(), jsonFolding];
