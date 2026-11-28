/**
 * Splits the concatenated, pretty-printed JSON documents that
 * `backlog task list --json --watch` writes (one document per emission, with only a
 * newline after the closing brace) into document strings. Tracks brace depth outside
 * of strings, so chunk boundaries can fall anywhere.
 */
export class JsonDocumentSplitter {
  private buffer = "";
  private depth = 0;
  private inString = false;
  private escaped = false;
  private start = -1;

  push(chunk: string): string[] {
    const documents: string[] = [];
    for (const c of chunk) {
      if (this.depth === 0 && c !== "{") continue;
      this.buffer += c;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (c === "\\") this.escaped = true;
        else if (c === '"') this.inString = false;
        continue;
      }
      if (c === '"') this.inString = true;
      else if (c === "{") this.depth++;
      else if (c === "}") {
        this.depth--;
        if (this.depth === 0) {
          documents.push(this.buffer);
          this.buffer = "";
        }
      }
    }
    return documents;
  }
}
