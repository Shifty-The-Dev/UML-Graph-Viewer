/// <reference types="vite/client" />

declare module "elkjs/lib/elk.bundled.js" {
  import type ELK from "elkjs";
  const ElkConstructor: typeof ELK;
  export default ElkConstructor;
}
