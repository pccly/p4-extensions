const WORDS_PER_MINUTE = 230;
const article = document.querySelector("#mw-content-text");

if (article) {
  const bar = document.createElement("div");
  bar.className = "reading-progress";
  bar.setAttribute("aria-hidden", "true");
  bar.hidden = await P4.storage.get("hidden", false);
  document.body.append(bar);

  const paint = () => {
    const { scrollHeight, clientHeight } = document.documentElement;
    const progress = scrollHeight > clientHeight ? scrollY / (scrollHeight - clientHeight) : 0;
    bar.style.transform = `scaleX(${Math.min(1, progress)})`;
  };
  addEventListener("scroll", paint, { passive: true });
  paint();

  const words = [...article.querySelectorAll("p")]
    .map((paragraph) => paragraph.textContent.trim().split(/\s+/).length)
    .reduce((sum, count) => sum + count, 0);
  const time = document.createElement("p");
  time.className = "reading-time";
  time.textContent = `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min read. J and K move between sections.`;
  document.querySelector("#firstHeading")?.after(time);

  addEventListener("keydown", (event) => {
    const isTyping = event.target.closest?.("input, textarea, select, [contenteditable]");
    if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { j: 1, k: -1 }[event.key];
    if (!step) return;
    const tops = [...article.querySelectorAll("h2, h3")].map(
      (heading) => heading.getBoundingClientRect().top,
    );
    const target = step > 0 ? tops.find((top) => top > 80) : tops.findLast((top) => top < 40);
    if (target !== undefined) scrollBy({ top: target - 60 });
  });

  P4.command("Show or hide the progress bar", () => {
    bar.hidden = !bar.hidden;
    void P4.storage.set("hidden", bar.hidden);
  });
}
