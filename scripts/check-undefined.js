// Fails when a source file references an identifier that is neither declared, imported, nor a browser global.
// Webpack/Babel do not catch a missing import; this does. Usage: node scripts/check-undefined.js <files...>
const fs = require('fs');
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const GLOBALS = new Set([
    'window', 'document', 'console', 'chrome', 'navigator', 'localStorage', 'sessionStorage', 'location',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
    'fetch', 'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader', 'FormData', 'AbortController', 'Event',
    'alert', 'confirm', 'prompt', 'btoa', 'atob', 'JSON', 'Math', 'Date', 'Number', 'String', 'Boolean', 'Array',
    'Object', 'Promise', 'Map', 'Set', 'WeakMap', 'Error', 'TypeError', 'SyntaxError', 'RegExp', 'Symbol', 'Intl', 'Infinity',
    'NaN', 'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent',
    'structuredClone', 'queueMicrotask', 'performance', 'HTMLElement', 'Node', 'MutationObserver', 'ResizeObserver',
    'getComputedStyle', 'process', 'require', 'module', '__dirname', 'globalThis', 'arguments',
]);

let failed = false;
for (const file of process.argv.slice(2)) {
    const code = fs.readFileSync(file, 'utf8');
    const ast = parse(code, { sourceType: 'module', plugins: ['jsx'] });
    const missing = new Map();
    const note = (name, line) => {
        if (!GLOBALS.has(name) && !missing.has(name)) missing.set(name, line);
    };
    let hasJsx = false;
    traverse(ast, {
        JSXElement() { hasJsx = true; },
        JSXFragment() { hasJsx = true; },
        ReferencedIdentifier(path) {
            const { name } = path.node;
            if (path.isJSXIdentifier() && /^[a-z]/.test(name)) return; // intrinsic tags like <div>
            if (path.parentPath.isJSXMemberExpression() && path.parentPath.node.property === path.node) return;
            if (!path.scope.hasBinding(name, true)) note(name, path.node.loc.start.line);
        },
    });
    // Classic JSX transform compiles <X/> to React.createElement, so React must be in scope.
    if (hasJsx && !ast.program.body.some(n => n.type === 'ImportDeclaration' && n.specifiers.some(sp => sp.local.name === 'React'))) {
        note('React (needed for JSX)', 1);
    }
    for (const [name, line] of missing) {
        failed = true;
        console.error(`${file}:${line} '${name}' is not defined`);
    }
}
process.exit(failed ? 1 : 0);
