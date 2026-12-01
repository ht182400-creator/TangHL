/** 临时探针：切到深色主题后单独打开个股详情页，核对画布到底用了哪套配色 */
const out = await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const theme = document.documentElement.dataset.theme;
  const shell = window.__thl.shell;
  shell.go('stock', { secid: '1.600519' });
  await sleep(4000);
  const cv = document.querySelector('.shl__page canvas');
  let colors = [];
  if (cv) {
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const counts = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const k = `${d[i]},${d[i + 1]},${d[i + 2]}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    colors = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }
  return {
    themeBefore: theme,
    themeNow: document.documentElement.dataset.theme,
    canvasColors: colors,
    canvasSize: cv ? `${cv.width}x${cv.height}` : 'none',
    legend: [...document.querySelectorAll('.shl__page .legend i, .shl__page .legend span')].slice(0, 6).map((e) => getComputedStyle(e).backgroundColor),
  };
});
return JSON.stringify(out, null, 1);
