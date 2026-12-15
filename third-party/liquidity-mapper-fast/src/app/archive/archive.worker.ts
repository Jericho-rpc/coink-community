/** The long history's files, fetched, read and merged beside the page (`archive-client.ts`). */
import { ArchiveColumns } from './archive-source.ts';
import { buffersOf, type ArchiveIn, type ArchiveOut } from './archive-protocol.ts';

const scope = self as unknown as { onmessage: ((event: MessageEvent<ArchiveIn>) => void) | null; postMessage(message: ArchiveOut, transfer?: Transferable[]): void };
let archive: ArchiveColumns | null = null;

scope.onmessage = event => {
  const message = event.data;
  if (message.type === 'init') {
    archive = new ArchiveColumns(message.base);
    archive.onChange = change => scope.postMessage({ type: 'change', change });
    archive.setInfo(message.info);
  } else if (message.type === 'info') archive?.setInfo(message.info);
  else if (message.type === 'view') archive?.view(message.stepMs, message.windows);
  else {
    try {
      const frame = archive ? archive.extend(message.frame, message.from, message.to, message.stepMs, message.grids) : message.frame;
      scope.postMessage({ type: 'extended', id: message.id, frame }, buffersOf(frame));
    } catch (error) { scope.postMessage({ type: 'failed', id: message.id, error: error instanceof Error ? error.message : String(error) }); }
  }
};
