/** 临时探针：比对新浪 / 腾讯 / 东财三条通道的昨收与涨跌额口径 */
import { sinaUniverse } from '../server/fallback.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

// 腾讯快照
try {
  const res = await fetch('https://qt.gtimg.cn/q=sh600519', {
    headers: { 'User-Agent': UA, Referer: 'https://gu.qq.com/' },
  });
  const text = new TextDecoder('gbk').decode(Buffer.from(await res.arrayBuffer()));
  const f = text.slice(text.indexOf('="') + 2, text.lastIndexOf('"')).split('~');
  console.log('腾讯快照:', {
    name: f[1],
    price: f[3],
    prevClose: f[4],
    open: f[5],
    change: f[31],
    pct: f[32],
    ts: f[30],
  });
  console.log('  腾讯自洽性 price-prevClose =', (Number(f[3]) - Number(f[4])).toFixed(4));
} catch (e) {
  console.log('腾讯快照失败:', e.message);
}

// 东财主通道（可能被封）
try {
  const url =
    'https://push2.eastmoney.com/api/qt/stock/get?secid=1.600519&fields=f43,f44,f45,f46,f60,f169,f170,f58';
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  const j = await res.json();
  console.log('东财主通道:', j?.data);
} catch (e) {
  console.log('东财主通道失败:', e.message);
}

// 新浪清单原始行（未归一化）：直接读原始字段的字符串形态
const raw = await fetch(
  'http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=1&num=80&sort=symbol&asc=1&node=hs_a&symbol=sh600519',
  { headers: { 'User-Agent': UA } },
);
const text = await raw.text();
console.log('新浪清单原始片段:', text.slice(0, 400));

const uni = await sinaUniverse();
const row = uni.find((r) => r.code === '600519');
console.log('清单归一化:', {
  price: row?.price,
  prevClose: row?.prevClose,
  change: row?.change,
  pct: row?.pct,
});
