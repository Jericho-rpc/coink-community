import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  MessagePrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { Streamdown } from 'streamdown';
import { useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
const tags = [
  'p',
  'strong',
  'em',
  'del',
  'ul',
  'ol',
  'li',
  'pre',
  'code',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'hr',
  'br',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'sup',
  'sub',
];
function Text({ text }: { text: string }) {
  const reduced = useReducedMotion();
  return (
    <Streamdown
      mode="streaming"
      animated={!reduced}
      isAnimating
      controls={false}
      skipHtml
      allowedElements={tags}
      unwrapDisallowed
    >
      {text}
    </Streamdown>
  );
}
function Answer() {
  return (
    <MessagePrimitive.Root className="markdown sd-prose">
      <MessagePrimitive.Parts components={{ Text }} />
    </MessagePrimitive.Root>
  );
}
const parts = { Message: Answer };
// Read-only stream adapter. The existing workspace remains the sole sender and owns cancellation.
export default function Streaming({ text }: { text: string }) {
  const messages = useMemo<ThreadMessageLike[]>(
    () => [{ id: 'preview', role: 'assistant', content: text, status: { type: 'running' } }],
    [text],
  );
  const runtime = useExternalStoreRuntime({
    isRunning: true,
    messages,
    convertMessage: (v: ThreadMessageLike) => v,
    onNew: async () => {
      throw Error('Read-only');
    },
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Messages components={parts} />
    </AssistantRuntimeProvider>
  );
}
