import Link from 'next/link';
import { getItems } from '@/lib/content';
import { buildMetadata } from '@/lib/metadata';
import type { Locale } from '@/config/site';

type Params = { lang: string };

function toLocale(lang: string): Locale {
  return lang === 'en' ? 'en' : 'zh';
}

function href(locale: Locale, path: string): string {
  return locale === 'en' ? `/en${path}` : path;
}

export function generateMetadata({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  return buildMetadata(locale, '/posts', {
    title: locale === 'en' ? 'Notes — LuMaRen' : '杂记 — 鹿码人',
    description: locale === 'en'
      ? 'Notes on building things: indie development, AI agents, and the room in Sector 07.'
      : '记录一些还没有答案的问题：独立开发、AI Agent，以及 3088 那间屋子里的事。',
  });
}

export default function PostsIndexPage({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const posts = getItems('post', locale);

  return (
    <main>
      <div className="wrap">
        <section className="article-page">
          <div className="article-head">
            <div className="eyebrow mono"><span className="eyebrow-dot" />{locale === 'en' ? 'NOTES' : '杂记'}</div>
            <h1>{locale === 'en' ? 'Notes from the room' : '房间里的杂记'}</h1>
            <p className="article-lead">
              {locale === 'en'
                ? 'Questions without answers yet — written down before they are solved.'
                : '记录一些还没有答案的问题，和路上遇见的风景。'}
            </p>
          </div>

          <ul className="entry-list">
            {posts.map((post) => (
              <li key={post.slug}>
                <Link href={href(locale, `/posts/${post.slug}`)}>
                  <span className="entry-date">{post.date}</span>
                  <strong>{String(post.title)}</strong>
                  {post.description ? <span className="entry-desc">{String(post.description)}</span> : null}
                  {post.tags && post.tags.length > 0 ? <span className="entry-tags">{post.tags.join(' / ')}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
          {posts.length === 0 ? <p className="entry-empty">{locale === 'en' ? 'Nothing here yet.' : '这里还空着。'}</p> : null}

          <div className="hero-links">
            <Link className="button" href={href(locale, '/')}>{locale === 'en' ? '← Back to the room' : '← 回到那间屋子'}</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
