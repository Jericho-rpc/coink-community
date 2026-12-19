import { createContext } from 'react';

// The workspace renders the composer in a portal. Context keeps the selection tied to this app instance.
export const CitationContext = createContext('');
