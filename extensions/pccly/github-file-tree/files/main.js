const repository = document.querySelector(
  'meta[name="octolytics-dimension-repository_nwo"]',
)?.content;

if (repository) {
  const sidebar = P4.mount("sidebar.html", { styles: ["sidebar.css"] });
  const find = (selector) => sidebar.querySelector(selector);
  let paths = [];

  const setOpen = (open) => {
    document.documentElement.classList.toggle("has-file-tree", open);
    find("aside").inert = !open;
    find("[data-show]").inert = open;
  };

  const link = (label, path) => {
    const anchor = document.createElement("a");
    anchor.textContent = label;
    anchor.dataset.path = path;
    anchor.href = `https://github.com/${repository}/blob/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`;
    return anchor;
  };

  const markCurrent = () => {
    const address = decodeURIComponent(P4.url.pathname);
    const current = address.startsWith(`/${repository}/blob/`)
      ? paths.filter((path) => address.endsWith(`/${path}`)).sort((a, b) => b.length - a.length)[0]
      : undefined;
    for (const anchor of sidebar.querySelectorAll("a"))
      if (anchor.dataset.path === current) anchor.setAttribute("aria-current", "page");
      else anchor.removeAttribute("aria-current");
  };

  const show = (query) => {
    const shown = paths.filter((path) => path.toLowerCase().includes(query));
    find("nav").replaceChildren(...drawTree(buildTree(shown), link));
    find("[data-status]").textContent = shown.length ? "" : "No files match.";
    if (query) for (const folder of sidebar.querySelectorAll("details")) folder.open = true;
    markCurrent();
  };

  find("[data-repository]").textContent = repository;
  setOpen(await P4.storage.get("open", true));
  for (const [button, open] of [
    ["[data-hide]", false],
    ["[data-show]", true],
  ])
    find(button).addEventListener("click", () => {
      setOpen(open);
      void P4.storage.set("open", open);
    });
  find("input").addEventListener("input", (event) => {
    if (paths.length) show(event.target.value.trim().toLowerCase());
  });
  P4.onNavigate(markCurrent);

  const reply = await P4.fetch(
    `https://api.github.com/repos/${repository}/git/trees/HEAD?recursive=1`,
  ).catch(() => undefined);
  if (reply?.status === 200) {
    paths = reply.json.tree.filter(({ type }) => type === "blob").map(({ path }) => path);
    show(find("input").value.trim().toLowerCase());
  } else {
    find("[data-status]").textContent = reply
      ? `GitHub didn't share the file list (error ${reply.status}).`
      : "Couldn't reach GitHub.";
  }
}
