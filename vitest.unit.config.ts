import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        name: 'unit',
        environment: 'node',
        include: ['src/shared/**/*.test.ts', 'src/client/**/*.test.ts'],
    },
});
