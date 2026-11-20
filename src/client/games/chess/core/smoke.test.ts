import { describe, expect, it } from 'vitest';

// The C# SmokeTests guard that Core never references Godot. Here: core never imports three.js, React, the DOM
// or the rest of the app, so it runs in Node and in a Web Worker.

const files = import.meta.glob<string>(['./**/*.ts', '!./**/*.test.ts', '!./testData.ts'], { eager: true, query: '?raw', import: 'default' });

/** Joins a relative import onto the importing file's folder, both relative to core/ ('./a/b.ts'). */
function resolve(from: string, spec: string): string {
    const parts = from.split('/').slice(1, -1); // folders below core/
    for (const p of spec.replace(/\?.*$/, '').split('/')) {
        if (p === '..') {
            if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
            else parts.push('..');
        } else if (p !== '.') parts.push(p);
    }
    return (parts[0] === '..' ? '' : './') + parts.join('/');
}

describe('SmokeTests', () => {
    it('CoreImportsOnlyItself', () => {
        const paths = Object.keys(files);
        expect(paths.length).toBeGreaterThan(20);
        for (const path of paths) {
            const text = files[path]!;
            for (const m of text.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm)) {
                const spec = m[1]!;
                // relative imports only (no packages), and only into core/ itself or the game data next to it
                expect(spec.startsWith('./') || spec.startsWith('../'), `${path} imports ${spec}`).toBe(true);
                const target = resolve(path, spec);
                expect(target.startsWith('./') || target.startsWith('../data/'), `${path} imports ${spec} (${target})`).toBe(true);
            }
            expect(/\bdocument\.|\bwindow\./.test(text), `${path} touches the DOM`).toBe(false);
        }
    });
});
