/** Reads lines from bytes that come in pieces of any size: each call gives the next line, and `null` after the last. */
export function lines(read: () => Promise<Uint8Array | null>): () => Promise<string | null> {
  const decoder = new TextDecoder();
  let rest = "";
  return async () => {
    for (;;) {
      const end = rest.indexOf("\n");
      if (end >= 0) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        return line;
      }
      // eslint-disable-next-line no-await-in-loop -- the next bytes come after these
      const bytes = await read();
      // What has no line break at its end broke off.
      if (bytes === null) return null;
      rest += decoder.decode(bytes, { stream: true });
    }
  };
}
