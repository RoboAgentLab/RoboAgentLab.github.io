(() => {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const params = new URLSearchParams(location.search);
  const zh = (params.get("lang") || navigator.language).toLowerCase().startsWith("zh");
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
    for (const option of all("option[data-zh]")) option.textContent = option.dataset.zh;
    for (const group of all("optgroup[data-zh]")) group.label = group.dataset.zh;
    for (const input of all('input[name="lang"]')) input.value = "zh";
  }
  for (const link of all("a[data-local]")) link.href = local(link.href);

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

  const previews = all("[data-scene]");
  for (const button of previews) {
    if (zh) button.setAttribute("aria-label", button.dataset.zh);
    button.addEventListener("click", () => {
      const image = $(".preview img");
      const task = button.dataset.scene;
      for (const other of previews) other.setAttribute("aria-pressed", other === button);
      image.src = "roboui/" + task + ".png";
      image.alt = button.getAttribute("aria-label");
      $(".shot-title").textContent = image.alt;
      $(".preview").href = local("roboui/play/?task=" + task + "&ui=rp-xyz");
    });
  }

  const tabs = all("[data-view]");
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const ui = tab.dataset.view;
      for (const other of tabs) other.setAttribute("aria-pressed", other === tab);
      for (const label of all("[data-caption]")) label.hidden = label.dataset.caption !== ui;
      const image = $(".view-image img");
      image.alt = tab.textContent;
      image.src = ui + ".png";
      for (const link of all(".view-image,.view-open")) link.href = local("play/?task=lift&ui=" + ui);
      $('select[name="ui"]').value = ui;
    });
  }
})();
