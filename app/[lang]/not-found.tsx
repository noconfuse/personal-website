import Link from 'next/link';
import { getSiteConfig } from '@/config/site';
const config = getSiteConfig('zh');
export const metadata = { title: `页面不存在 — ${config.person.name}` };
export default function NotFound() {
  return <main><div className="wrap"><div className="page-hero"><div className="eyebrow mono"><span className="eyebrow-dot" /> 404 / LOST</div><h1>这扇门<br /><em>不存在。</em></h1><p>门牌号记错了，或者这一页早被水泡没了。</p><div className="hero-links"><Link className="button primary" href="/">回到那间屋子 ↗</Link></div></div></div></main>;
}
