(() => {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const params = new URLSearchParams(location.search);
  const zh = /^zh(?:-|$)/i.test(params.get("lang") || "");
  document.documentElement.lang = zh ? "zh-CN" : "en";
  const local = href => {
    const url = new URL(href, location.href);
    url.searchParams.set("lang", zh ? "zh" : "en");
    return url;
  };
  const lang = $(".language");
  lang.href = "?lang=" + (zh ? "en" : "zh") + location.hash;
  if (zh) {
    lang.textContent = "English";
    lang.lang = lang.hreflang = "en";
  }
  for (const link of all("a[data-local]")) link.href = local(link.href);

  if ($(".index")) {
    if (["#hands", "#arms", "#choose", "#recordings", "#results"].includes(location.hash)) {
      location.replace(local("roboui/" + location.hash));
    }
    return;
  }

  const clip = $(".clip video");
  const play = $(".clip button");
  if (clip && play) {
    play.hidden = false;
    play.addEventListener("click", () => clip.play().catch(() => { play.hidden = true; }));
    clip.addEventListener("play", () => {
      if (document.activeElement === play) clip.focus({preventScroll:true});
      play.hidden = true;
    }, {once:true});
  }

  const tabs = all("[data-view]");
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const ui = tab.dataset.view;
      for (const other of tabs) other.setAttribute("aria-pressed", other === tab);
      for (const label of all("[data-caption]")) label.hidden = label.dataset.caption !== ui;
      const image = $(".view-image img");
      image.alt = tab.textContent;
      image.src = ui + ".png?v=3";
      $(".view-image").href = local("play/?task=lift&ui=" + ui);
    });
  }
})();
