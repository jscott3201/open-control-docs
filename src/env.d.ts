declare namespace App {
  interface Locals {
    /** The section of the page, from src/section.ts. The start page and the page for a wrong address have none. */
    section?: import('./columns.mjs').Section;
  }
}
