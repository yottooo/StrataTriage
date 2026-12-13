import '@testing-library/jest-dom/vitest';

// jsdom has no ResizeObserver; Radix primitives (ScrollArea) need one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
