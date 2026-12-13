/// <reference types="@testing-library/jest-dom/vitest" />
import * as matchers from '@testing-library/jest-dom/matchers';
import { expect } from 'vitest';

// Register the DOM matchers explicitly on this worker's `expect`. The side-effect import
// ('@testing-library/jest-dom/vitest') intermittently left them missing when test files
// ran in parallel workers ("Invalid Chai property: toBeInTheDocument").
expect.extend(matchers);

// Radix Select uses pointer capture and scrollIntoView, which jsdom does not implement.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};
