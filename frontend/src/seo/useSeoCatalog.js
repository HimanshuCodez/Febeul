import { createContext, useContext } from 'react';

export const SeoCatalogContext = createContext({ products: [], ready: false, error: false });
export const useSeoCatalog = () => useContext(SeoCatalogContext);
