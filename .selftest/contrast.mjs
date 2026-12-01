// 临时：计算候选前景色在各主题背景上的 WCAG 对比度
const lum = (hex) => {
  const n = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a, b) => {
  const L1 = lum(a), L2 = lum(b);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
};
const DARK_BGS = ['#010512', '#0e1218', '#151a22', '#1b2027', '#202730'];
const LIGHT_BGS = ['#f2f4f8', '#ffffff', '#f6f8fb', '#eceff5', '#e4e8f0'];
const candidates = process.argv.slice(2);
for (const c of candidates) {
  const d = DARK_BGS.map((b) => ratio(c, b).toFixed(2)).join(' ');
  const l = LIGHT_BGS.map((b) => ratio(c, b).toFixed(2)).join(' ');
  console.log(`${c}  dark[${d}]  light[${l}]`);
}
console.log('背景顺序 dark:', DARK_BGS.join(' '), ' light:', LIGHT_BGS.join(' '));
