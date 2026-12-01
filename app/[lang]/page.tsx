import { HomePage, homeMetadata } from '@/components/HomeView';
import type { Locale } from '@/config/site';

export async function generateMetadata({ params }: { params: { lang: string } }) {
  return homeMetadata(params.lang === 'en' ? 'en' : 'zh');
}

export function generateStaticParams() {
  return [{ lang: 'zh' }, { lang: 'en' }];
}

// 只认 zh / en：其它单段路径（例如 /rss.xml、/anything）一律 404
export const dynamicParams = false;

export default function Home({ params }: { params: { lang: string } }) {
  return <HomePage locale={params.lang === 'en' ? 'en' : 'zh'} />;
}