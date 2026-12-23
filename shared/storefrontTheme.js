// Preserve the currently active Christmas design until an admin changes it.
export const DEFAULT_STOREFRONT_THEME = Object.freeze({ christmasEnabled: true });

export function isStorefrontTheme(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.christmasEnabled === 'boolean';
}

export function resolveStorefrontTheme(value) {
    return { christmasEnabled: isStorefrontTheme(value) ? value.christmasEnabled : DEFAULT_STOREFRONT_THEME.christmasEnabled };
}

export function validateStorefrontTheme(value) {
    if (!isStorefrontTheme(value) || Object.keys(value).some(key => key !== 'christmasEnabled')) {
        throw new Error('Christmas theme must be on or off.');
    }
    return resolveStorefrontTheme(value);
}
