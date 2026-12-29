import fs from "node:fs";
import path from "node:path";
import { accessOf, CATALOG_FORMAT, listingFor, packageSource } from "./rules.mjs";
import { readStore } from "./store.mjs";

const BREAK = "&#8203;";
const plain = (text) =>
  text
    .replace(/[\\`*_{}[\]()#+!|<>~&]/g, (mark) => `&#${mark.codePointAt(0)};`)
    .replace(/:(?=\/)|@/g, (mark) => `${mark}${BREAK}`)
    .replace(/www(?=\.)/gi, (mark) => `${mark}${BREAK}`);
const lines = (text) => plain(text).replace(/\r?\n/g, "\n\n");

export const page = (listing, author) => `# ${plain(listing.name)}

${lines(listing.description)}

![Before and with ${plain(listing.name)}](./${listing.version}-after.jpg)

**To install it:** open this page in Chrome, then open the P4 Code side panel and choose **View**. You can also paste this page's address into P4 Code.

${listing.about ? `## About\n\n${lines(listing.about)}\n\n` : ""}## What it can do

${accessOf(listing)
  .map((line) => `- ${plain(line)}`)
  .join("\n")}

Made by [${plain(author.name)}](https://github.com/${author.login}). Version ${listing.version}, reviewed ${listing.reviewed}. [Read the code](../../../../tree/main/extensions/${listing.id}/files). MIT license.
`;

export async function build(root, out) {
  const { extensions, authors, removed } = readStore(root);
  const listings = [];
  fs.mkdirSync(out, { recursive: true });
  for (const { id, fields, before, after, ...details } of extensions) {
    if (Object.hasOwn(removed, id)) throw new Error(`${id} is listed and removed.`);
    const listing = await listingFor(fields, { id, ...details });
    const folder = path.join(out, id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${listing.version}.json`), packageSource(fields));
    fs.writeFileSync(path.join(folder, `${listing.version}-before.jpg`), before);
    fs.writeFileSync(path.join(folder, `${listing.version}-after.jpg`), after);
    const author = authors.find(({ login }) => login === listing.author);
    fs.writeFileSync(path.join(folder, "README.md"), page(listing, author));
    listings.push(listing);
  }
  for (const id of Object.keys(removed))
    fs.rmSync(path.join(out, id), { recursive: true, force: true });
  listings.sort((a, b) =>
    a.reviewed === b.reviewed ? (a.id < b.id ? -1 : 1) : a.reviewed < b.reviewed ? 1 : -1,
  );
  fs.writeFileSync(
    path.join(out, "index.json"),
    `${JSON.stringify({ format: CATALOG_FORMAT, extensions: listings, authors, removed })}\n`,
  );
  fs.writeFileSync(
    path.join(out, "README.md"),
    `# P4 Code extensions\n\nMade from the \`main\` branch. P4 Code reads this branch, so don't edit it by hand.\n\n${listings
      .map(
        (listing) => `- [${plain(listing.name)}](./${listing.id}): ${plain(listing.description)}`,
      )
      .join("\n")}\n`,
  );
  return listings;
}

if (import.meta.main) {
  const listings = await build(process.cwd(), path.resolve(process.argv[2] ?? "dist"));
  console.log(`${listings.length} extensions`);
}
