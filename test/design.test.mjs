import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('src/index.css');
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
const [lightBlock, darkBlock] = css.split('@media (prefers-color-scheme: dark)');
const light = vars(lightBlock);
const dark = { ...light, ...vars(darkBlock.slice(0, darkBlock.indexOf('@layer'))) };

const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

const SURFACES = ['page', 'surface', 'sunken'];
const TEXT = [
    ...SURFACES.flatMap(bg => [['ink', bg], ['muted', bg], ['accent-ink', bg]]),
    ...['danger', 'warn', 'ok'].flatMap(t => [[t, `${t}-soft`], [t, 'surface'], [t, 'page'], ['accent-ink', `${t}-soft`]]),
    ['accent-on', 'accent'], ['accent-on', 'accent-hover'], ['ink', 'raised'],
];
const GRAPHICS = [
    ['control', 'surface'], ['control', 'page'], ['accent', 'surface'], ['accent', 'sunken'],
    ['bar', 'sunken'], ['ok', 'sunken'], ['danger', 'sunken'], ['viz-created', 'surface'], ['viz-resolved', 'surface'],
];

for (const [name, theme] of [['light', light], ['dark', dark]]) {
    test(`${name} theme meets WCAG AA contrast`, () => {
        const fails = [...TEXT.map(p => [...p, 4.5]), ...GRAPHICS.map(p => [...p, 3])]
            .map(([fg, bg, min]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(theme[fg], theme[bg]), min }))
            .filter(r => r.ratio < r.min).map(r => `${r.pair}: ${r.ratio.toFixed(2)} < ${r.min}`);
        assert.deepEqual(fails, []);
    });
}

const components = ['App.js', ...readdirSync(new URL('../src/components', import.meta.url), { recursive: true })
    .filter(f => f.endsWith('.js')).map(f => `src/components/${f}`)];

const BANNED = {
    'raw hex colour': /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?!\w)/i,
    'stock Tailwind colour': /\b(?:bg|text|border|ring|from|to|via|fill)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/,
    'one-off size': /\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|min-w|min-h|text|rounded)-\[/,
    'spacing or size off the scale': /\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-(?:0\.5|1\.5|2\.5|3\.5|7|9|14|20)\b|\btext-(?:base|3xl|4xl)\b|\bfont-(?:medium|bold|black)\b|\brounded-(?:md|xl|2xl)\b/,
    'gradient, blur or stock shadow': /\b(?:bg-gradient|backdrop-blur|blur-|shadow-(?:sm|md|lg|xl))/,
    emoji: /\p{Extended_Pictographic}/u,
    'blocking dialog': /\b(?:alert|confirm|prompt)\(/,
};

test('components use only design tokens', () => {
    const hits = components.flatMap(file => read(file).split('\n').flatMap((line, i) =>
        Object.entries(BANNED).filter(([, re]) => re.test(line)).map(([rule]) => `${file}:${i + 1} ${rule}: ${line.trim().slice(0, 80)}`)));
    assert.deepEqual(hits, []);
});

test('content.js and help.html repeat the same colours as index.css, with no gradients or blur', () => {
    const allowed = new Set(css.match(/#[0-9a-f]{6}/gi).map(h => h.toLowerCase()));
    for (const file of ['content.js', 'help.html']) {
        const text = read(file);
        assert.deepEqual((text.match(/#[0-9a-f]{6}\b/gi) || []).filter(h => !allowed.has(h.toLowerCase())), [], file);
        assert.doesNotMatch(text, /linear-gradient|backdrop-filter/, file);
    }
});

test('no component file is over 300 lines', () => {
    assert.deepEqual(components.filter(f => read(f).split('\n').length > 300), []);
});

test('manifest and package versions match', () => {
    const { version } = JSON.parse(read('package.json'));
    assert.equal(JSON.parse(read('manifest.json')).version, version);
    assert.match(read('help.html'), new RegExp(`Jira Compass ${version.replaceAll('.', '\\.')}`));
});
