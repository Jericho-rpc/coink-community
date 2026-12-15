// The Plus page's first script: its language first, as on the app (`../boot.ts`), then the page.
import { loadLanguage } from '../i18n-load.ts';
import { restoreLongReturn } from './patreon-return.ts';

// A way back from Patreon to the bare path an over-long address fell back to gets that address first, so its `?lang=` counts (patreon-return.ts).
restoreLongReturn();
await loadLanguage();
await import('./page.ts');
