/** Pure lyric transformation. Match horizontal whitespace, never split off blank separator lines. */
export function addChorusBreaks(lyrics) {
  const blocks = lyrics.split(/(?=^[\t ]*\[[^\]\n]+\])/m);
  let count = 0;
  const text = blocks.map((block, i) => {
    if (/^\s*\[chorus(?:\]|[:\s])/i.test(block) && !/^\s*\[(?:interlude|instrumental)/i.test(blocks[i + 1] || "")) {
      count++;
      return block.trimEnd() + "\n\n[Interlude]\n\n";
    }
    return block;
  }).join("");
  return { text, count };
}
