import dotenv from "dotenv";
import path from "path";

// Load environment variables from .env.local for Vitest
dotenv.config({ path: path.resolve(__dirname, "../../.env.local") });

// jsdom doesn't implement innerText (it requires layout, which jsdom doesn't
// do), so it's left undefined. Code under test relies on real innerText
// semantics in the browser; this textContent-based approximation is only
// good enough to tell tests which element got selected, not to verify exact
// whitespace/line-break formatting.
Object.defineProperty(HTMLElement.prototype, "innerText", {
  configurable: true,
  get() {
    return this.textContent;
  },
});
