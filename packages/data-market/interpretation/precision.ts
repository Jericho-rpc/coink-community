// Preserve the literal tokens even on browsers without JSON.parse reviver context.
// Quoted strings (including escaped quotes) are consumed before numeric tokens.
export function exactNumbers(text: string): unknown {
  const lexical = text.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    token => token[0] === '"' ? token : '"' + token + '"');
  return JSON.parse(lexical);
}
