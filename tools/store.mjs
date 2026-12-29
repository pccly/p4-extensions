import fs from "node:fs";
import path from "node:path";
import { isListingId, projectFromFiles, readAuthor, readRemoved } from "./rules.mjs";

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

function readTree(folder, inside = "") {
  return fs
    .readdirSync(path.join(folder, inside), { withFileTypes: true })
    .toSorted((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const name = path.posix.join(inside, entry.name);
      if (entry.isDirectory()) return readTree(folder, name);
      if (!entry.isFile()) throw new Error(`${name} isn't a plain file.`);
      return [{ path: name, text: fs.readFileSync(path.join(folder, name), "utf8") }];
    });
}

export const extensionFolder = (id) => {
  if (!isListingId(id)) throw new Error(`"${id}" isn't an extension here.`);
  return path.posix.join("extensions", id);
};
export const authorFile = (login) => path.posix.join("authors", `${login}.json`);

export function readExtension(root, id) {
  const folder = path.join(root, extensionFolder(id));
  if (!fs.existsSync(path.join(folder, "listing.json"))) return undefined;
  const { about, changes, reviewed } = readJson(path.join(folder, "listing.json"));
  return {
    id,
    about,
    changes,
    reviewed,
    fields: projectFromFiles(readTree(path.join(folder, "files"))),
    before: fs.readFileSync(path.join(folder, "before.jpg")),
    after: fs.readFileSync(path.join(folder, "after.jpg")),
  };
}

export function readStore(root) {
  const base = path.join(root, "extensions");
  const folders = (folder) =>
    fs.existsSync(folder)
      ? fs
          .readdirSync(folder, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map(({ name }) => name)
          .toSorted()
      : [];
  const ids = folders(base).flatMap((login) =>
    folders(path.join(base, login)).map((slug) => `${login}/${slug}`),
  );
  return {
    extensions: ids.map((id) => readExtension(root, id)),
    authors: [...new Set(ids.map((id) => id.split("/")[0]))].map((login) =>
      readAuthor(readJson(path.join(root, authorFile(login)))),
    ),
    removed: readRemovedFile(root),
  };
}

export const readAuthorFile = (root, login) => {
  const file = path.join(root, authorFile(login));
  return fs.existsSync(file) ? readAuthor(readJson(file)) : undefined;
};
export const readRemovedFile = (root) => {
  const file = path.join(root, "removed.json");
  return fs.existsSync(file) ? readRemoved(readJson(file)) : {};
};
export const writeRemovedFile = (root, removed) =>
  writeJson(path.join(root, "removed.json"), removed);

export function writeExtension(root, id, { about, changes, reviewed, files, before, after }) {
  const folder = path.join(root, extensionFolder(id));
  fs.rmSync(folder, { recursive: true, force: true });
  writeJson(path.join(folder, "listing.json"), { about, changes, reviewed });
  for (const file of files) {
    const target = path.join(folder, "files", file.path);
    if (!target.startsWith(path.join(folder, "files") + path.sep))
      throw new Error(`"${file.path}" is outside its folder.`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.text);
  }
  fs.writeFileSync(path.join(folder, "before.jpg"), before);
  fs.writeFileSync(path.join(folder, "after.jpg"), after);
}
export const writeAuthor = (root, author) =>
  writeJson(path.join(root, authorFile(author.login)), author);
export const setReviewed = (root, id, reviewed) => {
  const file = path.join(root, extensionFolder(id), "listing.json");
  writeJson(file, { ...readJson(file), reviewed });
};
