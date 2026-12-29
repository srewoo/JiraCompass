/** @type {import('tailwindcss').Config} */
// The theme is replaced, not extended: only the tokens in DESIGN.md generate classes,
// so a stray `bg-purple-50` or `p-3.5` has no effect. test/design.test.mjs fails on them too.
const v = (name) => `var(--${name})`;

module.exports = {
    content: ['./src/**/*.js', './App.js'],
    theme: {
        colors: {
            transparent: 'transparent',
            current: 'currentColor',
            page: v('page'), surface: v('surface'), raised: v('raised'), sunken: v('sunken'),
            ink: v('ink'), muted: v('muted'), line: v('line'), control: v('control'),
            accent: { DEFAULT: v('accent'), hover: v('accent-hover'), ink: v('accent-ink'), soft: v('accent-soft'), on: v('accent-on') },
            danger: { DEFAULT: v('danger'), soft: v('danger-soft') },
            warn: { DEFAULT: v('warn'), soft: v('warn-soft') },
            ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
            bar: v('bar'),
        },
        spacing: {
            0: '0', px: '1px', 1: '4px', 2: '8px', 3: '12px', 4: '16px', 5: '20px', 6: '24px',
            8: '32px', 10: '40px', 11: '44px', 12: '48px', 16: '64px', 24: '96px',
        },
        fontFamily: {
            sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
            mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
        },
        // 1.2 ratio from 14px, rounded to whole pixels.
        fontSize: {
            xs: ['12px', '1.5'], sm: ['14px', '1.5'], md: ['17px', '1.4'],
            lg: ['20px', '1.3'], xl: ['24px', '1.2'], '2xl': ['29px', '1.1'],
        },
        fontWeight: { normal: '400', semibold: '600' },
        borderRadius: { none: '0', sm: '4px', DEFAULT: '8px', lg: '12px', full: '9999px' },
        boxShadow: { overlay: v('shadow-overlay'), none: 'none' },
        extend: {
            borderColor: { DEFAULT: v('line') },
            minWidth: { cell: '192px' },
            maxWidth: { prose: '65ch', page: '1120px', drawer: '480px' },
        },
    },
    plugins: [],
};
