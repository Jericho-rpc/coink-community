import { useContext, type ComponentProps } from 'react';
import RequestPurpose from '../../../src/components/RequestPurpose';
import { useText } from '../../../src/language';
import { CitationContext } from './Citation';

export default function ResearchPurpose(props: ComponentProps<typeof RequestPurpose>) {
  const citation = useContext(CitationContext);
  const t = useText();
  const start = citation ? props.message.lastIndexOf(citation) : -1;
  const lines = citation.split('\n');
  return (
    <>
      <RequestPurpose {...props} />
      {start >= 0 && props.onPrepare && (
        <details className="citation2">
          <summary>{lines[0]}</summary>
          <p>{lines.slice(1).join('\n')}</p>
          <button
            type="button"
            disabled={props.disabled}
            onClick={(event) => {
              const area = event.currentTarget
                .closest('.composer-area')
                ?.querySelector<HTMLTextAreaElement>('.composer textarea');
              area?.focus();
              area?.setSelectionRange(start, start + citation.length);
            }}
          >
            {t('编辑引用', 'Edit reference')}
          </button>
          <button
            type="button"
            disabled={props.disabled}
            onClick={() => {
              props.onPrepare?.(
                (props.message.slice(0, start) + props.message.slice(start + citation.length)).trimEnd(),
              );
            }}
          >
            {t('移除引用', 'Remove reference')}
          </button>
        </details>
      )}
    </>
  );
}
