/**
 * RSS 订阅解析与 URL 校验回归：服务端抓取前的安全边界 + 常见 feed 格式。
 * 跑法：npx tsx scripts/check-rss.mts
 */
import {
  assertPublicFeedUrl,
  isPublicIp,
  MAX_FEED_ITEMS,
  parseMusicFeed,
  validateFeedUrl,
} from '../lib/rss-music';

let pass = 0;
const fails: string[] = [];
function ok(name: string, cond: boolean) {
  if (cond) pass += 1;
  else fails.push(name);
}

// 1 RSS 2.0：实体、CDATA、itunes:author、图片 enclosure 跳过、相对地址解析
{
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
<title>测试 &amp; 电台</title>
<item>
  <title><![CDATA[第一集 &amp; 特别篇]]></title>
  <itunes:author>鹿码人</itunes:author>
  <enclosure url="https://cdn.example.com/a%20b.mp3" type="audio/mpeg" length="123" />
</item>
<item>
  <title>第二集</title>
  <enclosure url="https://cdn.example.com/cover.jpg" type="image/jpeg" />
  <enclosure url="/audio/second.mp3" type="audio/mpeg" />
</item>
</channel></rss>`;
  const parsed = parseMusicFeed(rss, 'https://example.com/feed.xml');
  ok('feed 标题解实体', parsed.title === '测试 & 电台');
  ok('CDATA 不再解实体', parsed.tracks[0]?.title === '第一集 &amp; 特别篇');
  ok('itunes:author', parsed.tracks[0]?.artist === '鹿码人');
  ok('跳过图片 enclosure', parsed.tracks.length === 2);
  ok('相对地址按 feed 解析', parsed.tracks[1]?.src === 'https://example.com/audio/second.mp3');
}

// 2 Atom：link rel=enclosure 与嵌套 author
{
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<title>Atom 电台</title>
<entry><title>Entry 1</title><author><name>某人</name></author>
<link rel="enclosure" href="https://cdn.example.com/e1.mp3" type="audio/mpeg" /></entry>
</feed>`;
  const parsed = parseMusicFeed(atom, 'https://example.com/atom.xml');
  ok('atom 标题', parsed.title === 'Atom 电台');
  ok('atom enclosure', parsed.tracks[0]?.src === 'https://cdn.example.com/e1.mp3');
  ok('atom author', parsed.tracks[0]?.artist === '某人');
}

// 3 media:content
{
  const media = `<rss><channel><title>M</title><item><title>M1</title>
<media:content xmlns:media="http://search.yahoo.com/mrss/" url="https://cdn.example.com/m1.m4a" type="audio/mp4" />
</item></channel></rss>`;
  ok('media:content', parseMusicFeed(media, 'https://example.com/f').tracks[0]?.src === 'https://cdn.example.com/m1.m4a');
}

// 4 同一音频地址只留一条
{
  const dup = `<rss><channel><title>D</title>
<item><title>A</title><enclosure url="https://cdn.example.com/x.mp3" type="audio/mpeg"/></item>
<item><title>B</title><enclosure url="https://cdn.example.com/x.mp3" type="audio/mpeg"/></item>
</channel></rss>`;
  ok('按音频地址去重', parseMusicFeed(dup, 'https://example.com/f').tracks.length === 1);
}

// 5 条目上限
{
  const many = Array.from({ length: MAX_FEED_ITEMS + 5 }, (_unused, i) =>
    `<item><title>T${i}</title><enclosure url="https://cdn.example.com/${i}.mp3" type="audio/mpeg"/></item>`).join('');
  const parsed = parseMusicFeed(`<rss><channel><title>X</title>${many}</channel></rss>`, 'https://example.com/f');
  ok('条目上限', parsed.tracks.length === MAX_FEED_ITEMS);
}

// 6 URL 白名单与 SSRF 基本边界
{
  ok('合法地址', validateFeedUrl('https://example.com/feed.xml').hostname === 'example.com');
  const bad = [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://localhost/feed',
    'http://127.0.0.1/feed',
    'http://192.168.1.1/feed',
    'http://10.0.0.1/feed',
    'https://user:pass@example.com/feed',
    'x'.repeat(2100),
  ];
  bad.forEach((url, index) => {
    let rejected = false;
    try { validateFeedUrl(url); } catch { rejected = true; }
    ok(`拒绝地址 ${index + 1}`, rejected);
  });
}

// 7 IP 判定
{
  ok('公网 v4', isPublicIp('8.8.8.8'));
  ok('内网 v4', !isPublicIp('10.1.2.3'));
  ok('环回 v4', !isPublicIp('127.0.0.1'));
  ok('链路本地', !isPublicIp('169.254.1.1'));
  ok('运营商级 NAT', !isPublicIp('100.64.0.1'));
  ok('公网 v6', isPublicIp('2606:4700:4700::1111'));
  ok('环回 v6', !isPublicIp('::1'));
  ok('映射内网 v4', !isPublicIp('::ffff:192.168.1.1'));
}

// 8 异步校验：字面量公网 IP 可过，内网 IP 不可过
{
  ok('异步放行公网 IP', (await assertPublicFeedUrl('https://8.8.8.8/feed')).hostname === '8.8.8.8');
  let rejected = false;
  try { await assertPublicFeedUrl('http://127.0.0.1/feed'); } catch { rejected = true; }
  ok('异步拒绝内网 IP', rejected);
}

console.log(`RSS 检查：${pass}/${pass + fails.length} 通过`);
if (fails.length) {
  console.error('失败项：', fails.join('、'));
  process.exitCode = 1;
}
