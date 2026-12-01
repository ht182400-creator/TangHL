/** 临时探针：核对主题切换是否真正生效，以及外壳徽标的真实背景 */
const out = await page.evaluate(() => {
  const o = {};
  o.dataTheme = document.documentElement.dataset.theme;
  o.hasToggle = !!(window.__thl && window.__thl.shell && window.__thl.shell.toggleTheme);

  const badge = document.querySelector('.shl__tier');
  if (badge) {
    const cs = getComputedStyle(badge);
    o.badge = {
      cls: badge.className,
      color: cs.color,
      bgColor: cs.backgroundColor,
      bgImage: cs.backgroundImage.slice(0, 140),
    };
  }
  const btn = document.querySelector('.btn--primary');
  if (btn) {
    const cs = getComputedStyle(btn);
    o.btnPrimary = { color: cs.color, bgColor: cs.backgroundColor, bgImage: cs.backgroundImage.slice(0, 140) };
  }
  const body = getComputedStyle(document.body);
  o.bodyBg = body.backgroundColor;
  o.bodyBgImage = body.backgroundImage.slice(0, 140);

  const cvs = [...document.querySelectorAll('canvas')].slice(0, 4).map((c) => {
    const ctx = c.getContext('2d');
    let d = null;
    try { d = ctx.getImageData(0, 0, c.width, c.height).data; } catch (e) { return { err: 'tainted' }; }
    const counts = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const k = `${d[i]},${d[i + 1]},${d[i + 2]}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    return { w: c.width, h: c.height, top };
  });
  o.canvases = cvs;
  o.pageTitle = document.title;
  o.pageHost = (document.querySelector('.shl__page') || {}).innerText ? document.querySelector('.shl__page').innerText.slice(0, 60) : '';
  return o;
});
return JSON.stringify(out);
