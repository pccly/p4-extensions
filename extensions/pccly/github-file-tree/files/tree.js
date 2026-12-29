function buildTree(paths) {
  const root = new Map();
  for (const path of paths) {
    let folder = root;
    const parts = path.split("/");
    const name = parts.pop();
    for (const part of parts) {
      if (!folder.has(part)) folder.set(part, new Map());
      folder = folder.get(part);
    }
    folder.set(name, path);
  }
  return root;
}

function drawTree(folder, link) {
  const entries = [...folder].sort(
    ([a, x], [b, y]) => (y instanceof Map) - (x instanceof Map) || a.localeCompare(b),
  );
  return entries.map(([name, value]) => {
    if (!(value instanceof Map)) return link(name, value);
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = name;
    details.append(summary, ...drawTree(value, link));
    return details;
  });
}
