/* global __FEBEUL_HTML_TEMPLATE__ */
import { createSeoHandler as createHandler, createBootstrapLoader, createDiscoveryLoader } from './handler.js';

// Vite replaces this constant with the built HTML. No runtime files are needed.
const htmlTemplate = __FEBEUL_HTML_TEMPLATE__;
export function createSeoHandler(options = {}) {
    return createHandler({ loadTemplate: async () => htmlTemplate, ...options });
}
export default createSeoHandler({ loadBootstrap: createBootstrapLoader(), loadDiscovery: createDiscoveryLoader() });
