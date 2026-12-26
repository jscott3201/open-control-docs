// domutils 4 plus `isTag`, which it dropped and cheerio 1.2.0's selectors still call.
// README.md, "Held dependencies", says when to remove this package.
export * from 'domutils';
export { isTag } from 'domhandler';
