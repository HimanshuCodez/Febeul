export const STOREFRONT_THEMES = Object.freeze([
    {
        id: 'christmas',
        label: 'Christmas',
        description: 'Evergreen, glowing fairy lights and a Santa hat, with snowfall on the homepage.',
        effect: 'Snowfall',
        main: 'radial-gradient(ellipse at 50% 0,#2a5942 0,#163f32 45%,#0f3028 100%)',
        top: 'linear-gradient(100deg,#451c2b,#6d2936 52%,#451c2b)',
        nav: '#102f27',
        ink: '#fff3dc',
        accent: '#edcb88',
        page: 'linear-gradient(180deg,#fcf9f1,#fffaf6 75%,#fcf8f0)',
        heading: '#214a3b',
        dark: true,
        colors: ['#f5ce87', '#ee7d87', '#a8ded0'],
    },
    {
        id: 'new-year',
        label: 'New Year',
        description: 'Midnight blue, champagne gold and star garlands, with celebratory confetti on the homepage.',
        effect: 'Gold confetti',
        main: 'radial-gradient(ellipse at 50% 0,#3b355d,#171c36 60%,#10172e)',
        top: 'linear-gradient(100deg,#13192b,#322742,#13192b)',
        nav: '#11172c',
        ink: '#fff3d5',
        accent: '#eac77d',
        page: 'linear-gradient(180deg,#faf7ef,#f7f6fc 70%,#faf6ed)',
        heading: '#383152',
        dark: true,
        colors: ['#e9c578', '#fff0c5', '#b8b8ed'],
    },
    {
        id: 'halloween',
        label: 'Halloween',
        description: 'Velvet purple, pumpkin orange and playful bats, with a gently drifting Halloween atmosphere.',
        effect: 'Bats & stars',
        main: 'radial-gradient(ellipse at 50% 0,#59365d,#312039 60%,#201728)',
        top: 'linear-gradient(100deg,#24162b,#48243a,#24162b)',
        nav: '#211529',
        ink: '#ffedda',
        accent: '#f4af64',
        page: 'linear-gradient(180deg,#fcf5ed,#f8f3fb 70%,#fff7ec)',
        heading: '#57304f',
        dark: true,
        colors: ['#f7ac58', '#be8acb', '#ffe2a2'],
    },
    {
        id: 'holi',
        label: 'Holi',
        description: 'Pink, mango and turquoise colour splashes, with a playful shower of colour on the homepage.',
        effect: 'Colour shower',
        main: 'linear-gradient(115deg,#fce3ed 0%,#ffe9bf 42%,#ddf3e9 72%,#f1def8)',
        top: 'linear-gradient(100deg,#742553,#a52e62,#742553)',
        nav: '#702148',
        ink: '#60203e',
        accent: '#b1306c',
        page: 'linear-gradient(135deg,#fff3f7,#fff9e9 45%,#f0fbf7 75%,#fcf2ff)',
        heading: '#913961',
        dark: false,
        colors: ['#ea5398', '#f5b64b', '#37b8b0', '#ac74dc'],
    },
    {
        id: 'diwali',
        label: 'Diwali',
        description: 'Rich plum, marigold garlands and glowing diyas, with golden sparks across the homepage.',
        effect: 'Golden sparks',
        main: 'radial-gradient(ellipse at 50% 0,#753a42,#4b2035 60%,#32182b)',
        top: 'linear-gradient(100deg,#32182b,#612d35,#32182b)',
        nav: '#30182a',
        ink: '#fff0cf',
        accent: '#f1c16e',
        page: 'linear-gradient(180deg,#fff8e9,#fff4ee 65%,#fcf4e9)',
        heading: '#6d3248',
        dark: true,
        colors: ['#ffbd58', '#f6dc9c', '#ed8c49'],
    },
].map(theme => Object.freeze({ ...theme, colors: Object.freeze(theme.colors) })));

const ids = new Set(['none', ...STOREFRONT_THEMES.map(theme => theme.id)]);
// Preserve the active design and migrate existing Christmas-only settings on read.
export const DEFAULT_STOREFRONT_THEME = Object.freeze({ activeTheme: 'christmas', christmasEnabled: true });

export function isStorefrontTheme(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (Object.hasOwn(value, 'activeTheme')) {
        return typeof value.activeTheme === 'string' && ids.has(value.activeTheme) &&
            (!Object.hasOwn(value, 'christmasEnabled') || value.christmasEnabled === (value.activeTheme === 'christmas'));
    }
    return typeof value.christmasEnabled === 'boolean';
}

export function resolveStorefrontTheme(value) {
    const activeTheme = isStorefrontTheme(value)
        ? value.activeTheme ?? (value.christmasEnabled ? 'christmas' : 'none')
        : DEFAULT_STOREFRONT_THEME.activeTheme;
    return { activeTheme, christmasEnabled: activeTheme === 'christmas' };
}

export function validateStorefrontTheme(value) {
    if (!isStorefrontTheme(value) || Object.keys(value).some(key => !['activeTheme', 'christmasEnabled'].includes(key))) {
        throw new Error('Choose a supported storefront theme or turn event themes off.');
    }
    return resolveStorefrontTheme(value);
}

export function getStorefrontTheme(id) {
    return STOREFRONT_THEMES.find(theme => theme.id === id) || null;
}

export function storefrontThemeStyle(id) {
    const theme = getStorefrontTheme(id);
    if (!theme) return undefined;
    return {
        '--seasonal-main': theme.main, '--seasonal-top': theme.top, '--seasonal-nav': theme.nav,
        '--seasonal-ink': theme.ink, '--seasonal-accent': theme.accent, '--seasonal-page': theme.page,
        '--seasonal-heading': theme.heading, '--seasonal-logo-filter': theme.dark ? 'brightness(0) invert(1)' : 'brightness(0)',
    };
}
