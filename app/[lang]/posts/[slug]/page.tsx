import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getItem, getItems } from '@/lib/content';
import { buildMetadata } from '@/lib/metadata';
import { parseArticle } from '@/components/room/article';
import ArticleBlocks from '@/components/room/ArticleBlocks';
import type { Locale } from '@/config/site';

type Params = { lang: string; slug: string };

function toLocale(lang: string): Locale {
  return lang === 'en' ? 'en' : 'zh';
}

function href(locale: Locale, path: string): string {
  return locale === 'en' ? `/en${path}` : path;
}

export function generateStaticParams() {
  return (['zh', 'en'] as const).flatMap((lang) => getItems('post', lang).map((item) => ({ lang, slug: item.slug })));
}

export function generateMetadata({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const post = getItem('post', params.slug, locale);
  if (!post) return buildMetadata(locale, `/posts/${params.slug}`);
  return buildMetadata(
    locale,
    `/posts/${params.slug}`,
    {
      title: String(post.title),
      description: String(post.description ?? ''),
    },
    {
      zh: Boolean(getItem('post', params.slug, 'zh')),
      en: Boolean(getItem('post', params.slug, 'en')),
    },
  );
}

export default function PostPage({ params }: { params: Params }) {
  const locale = toLocale(params.lang);
  const post = getItem('post', params.slug, locale);
  if (!post) notFound();

  // 正文里可能自带与标题重复的一级标题，页面上标题由 h1 承担，这里把它去掉
  const blocks = parseArticle(post.content).filter((block, index) => {
    if (index !== 0) return true;
    return !(block.kind === 'h' && block.text.trim() === String(post.title).trim());
  });

  return (
    <main>
      <div className="wrap">
        <article className="article-page">
          <header className="article-head">
            <div className="eyebrow mono"><span className="eyebrow-dot" />{locale === 'en' ? 'NOTE' : '杂记'}</div>
            <h1>{String(post.title)}</h1>
            <p className="article-meta">
              {post.date}
              {post.readingTime ? ` · ${String(post.readingTime)}` : ''}
              {post.tags && post.tags.length > 0 ? ` · ${post.tags.join(' / ')}` : ''}
            </p>
          </header>

          <div className="article-body">
            <ArticleBlocks blocks={blocks} />
          </div>

          <div className="hero-links">
            <Link className="button primary" href={href(locale, '/posts')}>{locale === 'en' ? '← All notes' : '← 全部杂记'}</Link>
            <Link className="button" href={href(locale, '/')}>{locale === 'en' ? 'Back to the room' : '回到那间屋子'}</Link>
          </div>
        </article>
      </div>
    </main>
  );
}
