import fs from "node:fs";
import path from "node:path";
import { createGit } from "./github.mjs";
import { extensionFolder, readRemovedFile, writeRemovedFile } from "./store.mjs";

export function remove(root, id, reason) {
  const folder = extensionFolder(id);
  if (!reason?.trim())
    throw new Error("Say why, because everyone who installed it sees the reason.");
  if (!fs.existsSync(path.join(root, folder))) throw new Error(`${id} isn't listed.`);
  fs.rmSync(path.join(root, folder), { recursive: true });
  writeRemovedFile(root, { ...readRemovedFile(root), [id]: reason.trim().slice(0, 300) });
  const git = createGit(root);
  git.identify();
  git.run("add", "--all", "--", folder, "removed.json");
  git.run("commit", "-m", `fix: remove ${id}`);
  git.run("push", "origin", "HEAD:refs/heads/main");
}

if (import.meta.main) remove(process.cwd(), process.env.EXTENSION ?? "", process.env.REASON);
